/**
 * AI Builder Lesson 1 + 2 backend (Cloudflare Worker).
 *
 * Lesson 1:
 *   GET /api/sandbox  →  { phase, url?, expiresAt?, detail? }
 *   The whiteboard frontend polls this endpoint. Every call advances the
 *   OpenLabs sandbox one step toward a ready code-server preview URL:
 *   starting → installing → starting-server → ready
 *
 * Lesson 2:
 *   /api/mcp   →  the board MCP endpoint (Bearer MCP_KEY, 401 otherwise)
 *   /api/board →  public read-only board data for the browser to poll
 *   BoardStore →  Durable Object holding the semantic-layer board items
 *
 * The OpenLabs token and the MCP key live ONLY in Workers secrets (local
 * dev: .dev.vars, which is git-ignored). They must never appear in the
 * frontend bundle or in Git.
 */

export { BoardStore } from "./board-store";
export { RunStore } from "./run-store";
export { FontStore } from "./font-store";

import { handleChat } from "./chat";
import { handleBoardGet, handleMcp } from "./mcp";
import { fontStub } from "./font-store";
import {
  CS_DIR,
  CS_READY_MARKER,
  INSTALL_CMD,
  PORT,
  START_CMD,
  exec,
  olFetch,
  safeStart,
} from "./sandbox";
import type { Env } from "./env";

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);

    // Lesson 2 — board MCP endpoint (authed), the on-board chat box, and
    // the public board read API
    if (pathname === "/api/mcp") {
      return handleMcp(request, env);
    }
    if (pathname === "/api/chat") {
      return handleChat(request, env);
    }
    if (pathname === "/api/board") {
      return handleBoardGet(request, env);
    }

    // Lesson 2 Item 7 — agent-built font versions (public like /api/board:
    // the bytes are not secret, the board must render them for everyone)
    if (pathname === "/api/font/list" && request.method === "GET") {
      return fontStub(env).fetch("https://font-store/list", request);
    }
    const fontRoute = pathname.match(
      /^\/api\/font\/([A-Za-z0-9][A-Za-z0-9_-]{0,63})(?:\/(info|v(\d+)\.ttf|current\.ttf))?$/,
    );
    if (fontRoute) {
      const [, id, tail] = fontRoute;
      if (!tail) return json({ error: "not found" }, 404);
      if (request.method !== "GET" && request.method !== "HEAD") {
        return json({ error: "method not allowed" }, 405);
      }
      if (tail === "info") {
        return fontStub(env).fetch(`https://font-store/info?id=${id}`, request);
      }
      if (tail === "current.ttf") {
        return fontStub(env).fetch(`https://font-store/font?id=${id}`, request);
      }
      const ver = fontRoute[3];
      return fontStub(env).fetch(
        `https://font-store/font?id=${id}&ver=${ver}`,
        request,
      );
    }

    // Lesson 1 — sandbox state machine; everything else is static assets.
    if (pathname !== "/api/sandbox") {
      return env.ASSETS.fetch(request);
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return json({ phase: "error", detail: "method not allowed" }, 405);
    }

    try {
      // Step 1 — make sure the machine exists and is started.
      let status: any;
      try {
        status = await olFetch(env, "/sandbox");
      } catch (e: any) {
        if (e.status === 404) {
          await safeStart(env);
          return json({ phase: "starting", detail: "machine created" });
        }
        throw e;
      }
      const state: string | undefined = status?.sandbox?.state;
      if (!state) {
        await safeStart(env);
        return json({ phase: "starting", detail: "no machine yet, creating" });
      }
      if (state === "error" || state === "build_failed" || state === "deleted") {
        return json({ phase: "error", detail: `machine state: ${state}` });
      }
      if (state !== "started") {
        if (state === "stopped") {
          await safeStart(env); // resume; files are kept
        }
        return json({ phase: "starting", detail: `machine state: ${state}` });
      }

      // Step 2 — code-server installed?
      const installed = await exec(env, `test -f ${CS_READY_MARKER} && echo yes || echo no`);
      if (String(installed.result ?? "").trim() !== "yes") {
        // background exec returns immediately; later polls see the marker
        await exec(env, INSTALL_CMD, { background: true });
        return json({ phase: "installing", detail: "code-server download started" });
      }

      // Step 3 — code-server running on :8080?
      // (a poll arriving while the server is still booting may kick off a
      //  second start; the duplicate exits on EADDRINUSE — harmless)
      const health = await exec(
        env,
        `curl -s -o /dev/null -w '%{http_code}' --max-time 8 http://127.0.0.1:${PORT}`,
      );
      const code = String(health.result ?? "").trim();
      if (code !== "200" && code !== "301" && code !== "302") {
        await exec(env, START_CMD, { background: true });
        return json({ phase: "starting-server", detail: `health code: ${code || "none"}` });
      }

      // Step 4 — issue a fresh preview link (valid ~1h, iframe-embeddable).
      const preview = await olFetch(env, "/sandbox/preview", {
        method: "POST",
        body: JSON.stringify({ port: PORT }),
      });
      return json({
        phase: "ready",
        url: preview.url,
        port: preview.port,
        expiresAt: preview.expiresAt,
      });
    } catch (e: any) {
      if (e?.status === 409) {
        return json({ phase: "starting", detail: "machine not ready yet, retry" });
      }
      return json({ phase: "error", detail: String(e?.message ?? e).slice(0, 300) });
    }
  },
};
