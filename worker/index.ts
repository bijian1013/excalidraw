/**
 * AI Builder Lesson 1 — stage 4 backend (Cloudflare Worker).
 *
 * GET /api/sandbox  →  { phase, url?, expiresAt?, detail? }
 *
 * The whiteboard frontend polls this endpoint. Every call advances the
 * OpenLabs sandbox one step toward a ready code-server preview URL:
 *
 *   starting → installing → starting-server → ready
 *
 * The OpenLabs token lives ONLY in the Workers secret OPENLABS_TOKEN
 * (local dev: .dev.vars, which is git-ignored). It must never appear in
 * the frontend bundle or in Git.
 */

const OPENLABS_API = "https://openlabs.live/api/builder-sandbox/v1";
const CS_VERSION = "4.146.0";
const CS_DIR = `~/.local/lib/code-server-${CS_VERSION}-linux-amd64`;
// touched only after a fully successful download+untar, so an
// interrupted install retries cleanly on the next poll
const CS_READY_MARKER = `~/.local/lib/.code-server-${CS_VERSION}-installed`;
const PORT = 8080;

interface Env {
  OPENLABS_TOKEN: string;
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const INSTALL_CMD =
  `curl -fsSL -o /tmp/cs.tgz https://github.com/coder/code-server/releases/download/v${CS_VERSION}/code-server-${CS_VERSION}-linux-amd64.tar.gz` +
  ` && mkdir -p ~/.local/lib && tar -xzf /tmp/cs.tgz -C ~/.local/lib && touch ${CS_READY_MARKER}`;

const START_CMD = `${CS_DIR}/bin/code-server --bind-addr 0.0.0.0:${PORT} --auth none ~`;

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

/** Call the OpenLabs sandbox API with the secret token. Throws an Error carrying .status. */
async function olFetch(env: Env, path: string, init: RequestInit = {}): Promise<any> {
  const res = await fetch(OPENLABS_API + path, {
    ...init,
    headers: {
      authorization: `Bearer ${env.OPENLABS_TOKEN}`,
      "content-type": "application/json",
      ...(init.headers as Record<string, string> | undefined),
    },
    signal: AbortSignal.timeout(25_000),
  });
  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    /* non-JSON error body */
  }
  if (!res.ok) {
    const err = new Error(
      `openlabs ${res.status}: ${data?.error ?? ""} ${data?.message ?? text.slice(0, 200)}`,
    ) as Error & { status: number };
    err.status = res.status;
    throw err;
  }
  return data;
}

/** Run a command inside the sandbox machine. */
function exec(
  env: Env,
  command: string,
  opts: { timeout?: number; background?: boolean } = {},
): Promise<any> {
  return olFetch(env, "/sandbox/exec", {
    method: "POST",
    body: JSON.stringify({
      command,
      timeout: opts.timeout ?? 15,
      background: opts.background ?? false,
    }),
  });
}

/** POST /sandbox — create or resume the machine; 409 (still creating) is not an error. */
async function safeStart(env: Env): Promise<void> {
  try {
    await olFetch(env, "/sandbox", { method: "POST" });
  } catch (e: any) {
    if (e?.status !== 409) throw e;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);

    // Only /api/sandbox belongs to us; serve everything else from static assets.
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
