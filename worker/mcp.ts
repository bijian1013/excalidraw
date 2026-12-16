/**
 * AI Builder Lesson 2 — the board MCP endpoint (/api/mcp).
 *
 * Every AI client (the on-board chat box, Claude Code, Codex, Kimi, the
 * nightly routine) goes through this one door with the same Bearer key.
 *
 * On Workers we cannot use vercel/mcp-handler; we use the MCP TypeScript
 * SDK's web-standard StreamableHTTPServerTransport in stateless mode (one
 * JSON-RPC request per POST, no session state — Workers instances don't
 * share memory).
 *
 * Auth fails closed: no MCP_KEY configured, missing header, or wrong key
 * all return 401. Comparison is constant-time via crypto.subtle.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
// the web-standard (fetch) transport — NOT the Express one (streamableHttp.js);
// see assignment §13: on Workers use the SDK's web-standard transport
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";

import { layoutBoard, type BoardItem, type LayoutMode } from "./layout";
import { registerCodeTools } from "./code-tools";
import { makeHooked } from "./hooks";
import { registerFontTools } from "./font-tools";
import { timingSafeEqualStr } from "./auth";
import type { Env } from "./env";

// ---------------------------------------------------------------------------
// auth
// ---------------------------------------------------------------------------

function authOk(request: Request, env: Env): boolean {
  const expected = env.MCP_KEY;
  if (!expected) return false; // fail closed
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return false;
  return timingSafeEqualStr(token, expected);
}

// ---------------------------------------------------------------------------
// BoardStore helpers
// ---------------------------------------------------------------------------

const BOARD_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

interface BoardState {
  version: number;
  mode: LayoutMode;
  items: BoardItem[];
}

function stub(env: Env, boardId: string): DurableObjectStub {
  return env.BOARD_STORE.get(env.BOARD_STORE.idFromName(boardId));
}

async function readBoard(env: Env, boardId: string): Promise<BoardState> {
  const res = await stub(env, boardId).fetch("https://board-store/read");
  if (!res.ok) {
    throw new Error(`board store read failed (${res.status})`);
  }
  return (await res.json()) as BoardState;
}

async function writeBoard(
  env: Env,
  boardId: string,
  items: BoardItem[],
  mode?: LayoutMode,
): Promise<number> {
  const res = await stub(env, boardId).fetch("https://board-store/write", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ items, mode }),
  });
  if (!res.ok) {
    throw new Error(`board store write failed (${res.status})`);
  }
  const data = (await res.json()) as { version: number };
  return data.version;
}

// ---------------------------------------------------------------------------
// tool input schemas (the semantic layer — typed items, never coordinates)
// ---------------------------------------------------------------------------

const boardIdSchema = z
  .string()
  .regex(BOARD_ID_RE)
  .default("main")
  .describe('board id — "main" for the default board, "fonts" for the fonts board');

const itemSchema = z.object({
  id: z
    .string()
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/)
    .describe("stable item id; reusing an id updates that item"),
  type: z
    .enum(["heading", "text", "list", "note", "box", "code", "arrow"])
    .describe("item type (arrows connect other items via props.from/props.to)"),
  text: z
    .string()
    .max(6000)
    .optional()
    .describe(
      "item text. list: one entry per line (\\n separated). code: the source code. arrow: ignored, use props.label",
    ),
  props: z
    .object({
      level: z.number().int().min(1).max(3).optional().describe("heading size (1 big … 3 small)"),
      from: z.string().optional().describe("arrow: id of the source item"),
      to: z.string().optional().describe("arrow: id of the target item"),
      label: z.string().max(80).optional().describe("arrow: short label on the arrow"),
      fontFamily: z
        .string()
        .max(80)
        .optional()
        .describe(
          "text: provider-qualified custom font family, e.g. \"live.openlabs:mcpfont\" — the agent-built font published through font_publish",
        ),
    })
    .optional(),
});

const text = (t: string) => ({
  content: [{ type: "text" as const, text: t }],
});

// ---------------------------------------------------------------------------
// tool registration (every handler wrapped with the Item 6 hooks:
// before-hook CPU gate on code_run, after-hook call logging)
// ---------------------------------------------------------------------------

function sniffClient(ua: string | null): string | null {
  if (!ua) return null;
  if (/claude/i.test(ua)) return "claude-code";
  if (/codex/i.test(ua)) return "codex";
  if (/kimi/i.test(ua)) return "kimi";
  return null;
}

function registerTools(server: McpServer, env: Env, client: string): void {
  const hooked = makeHooked(env, client);

  server.registerTool(
    "board_read",
    {
      title: "Read board",
      description:
        "Read all items of a board: ids, types, text, layout mode, positions and sizes.",
      inputSchema: { boardId: boardIdSchema },
    },
    hooked(
      "board_read",
      async ({ boardId }) => {
        const { version, mode, items } = await readBoard(env, boardId);
        return text(
          JSON.stringify({ boardId, version, mode, itemCount: items.length, items }, null, 2),
        );
      },
    ),
  );

  server.registerTool(
    "board_write",
    {
      title: "Write items",
      description:
        "Add or update items on a board (several at once). Give each item a stable id; " +
        "reusing an id updates it. The board is re-laid-out automatically after writing " +
        "(call board_layout to switch layout modes). Arrows need props.from/props.to " +
        "referencing other item ids. NEVER invent coordinates — layout is computed.",
      inputSchema: {
        boardId: boardIdSchema,
        items: z.array(itemSchema).min(1).max(60),
      },
    },
    hooked(
      "board_write",
      async ({ boardId, items }) => {
        const { items: current, mode } = await readBoard(env, boardId);
        const byId = new Map(current.map((i) => [i.id, i]));
        for (const it of items as Array<z.infer<typeof itemSchema>>) {
          byId.set(it.id, {
            id: it.id,
            type: it.type,
            text: it.text ?? "",
            props: it.props,
            x: null,
            y: null,
            w: null,
            h: null,
          });
        }
        const all = [...byId.values()];
        const { items: laid, problems } = layoutBoard(all, mode);
        const version = await writeBoard(env, boardId, laid, mode);
        return text(
          JSON.stringify(
            {
              boardId,
              version,
              written: items.length,
              totalItems: laid.length,
              layoutMode: mode,
              warnings: problems,
            },
            null,
            2,
          ),
        );
      },
    ),
  );

  server.registerTool(
    "board_layout",
    {
      title: "Layout board",
      description:
        "Re-layout a board. document: article-style, top to bottom. grid: boxes in a " +
        "grid. flow: boxes left to right, for flow charts.",
      inputSchema: {
        boardId: boardIdSchema,
        mode: z.enum(["document", "grid", "flow"]).describe("layout mode"),
      },
    },
    hooked(
      "board_layout",
      async ({ boardId, mode }) => {
        const { items } = await readBoard(env, boardId);
        const { items: laid, problems } = layoutBoard(items, mode);
        const version = await writeBoard(env, boardId, laid, mode);
        return text(
          JSON.stringify(
            { boardId, version, itemCount: laid.length, mode, warnings: problems },
            null,
            2,
          ),
        );
      },
    ),
  );

  server.registerTool(
    "board_delete",
    {
      title: "Delete items",
      description: "Remove items from a board by id.",
      inputSchema: {
        boardId: boardIdSchema,
        ids: z.array(z.string()).min(1).max(60),
      },
    },
    hooked(
      "board_delete",
      async ({ boardId, ids }) => {
        const res = await stub(env, boardId).fetch("https://board-store/delete", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ids }),
        });
        if (!res.ok) throw new Error(`board store delete failed (${res.status})`);
        const data = (await res.json()) as { version: number };
        return text(JSON.stringify({ boardId, deleted: ids.length, version: data.version }));
      },
    ),
  );

  server.registerTool(
    "board_clear",
    {
      title: "Clear board",
      description: "Remove ALL items from a board (human-drawn elements are not affected).",
      inputSchema: { boardId: boardIdSchema },
    },
    hooked(
      "board_clear",
      async ({ boardId }) => {
        const res = await stub(env, boardId).fetch("https://board-store/clear", {
          method: "POST",
        });
        if (!res.ok) throw new Error(`board store clear failed (${res.status})`);
        const data = (await res.json()) as { version: number };
        return text(JSON.stringify({ boardId, cleared: true, version: data.version }));
      },
    ),
  );

  // Lesson 2 Items 3–4: write / open / run code in the cloud VS Code
  // (+ machine_status and runs_recent from Item 6)
  registerCodeTools(server, env, client);

  // Lesson 2 Item 7: publish / list the agent-built font versions
  registerFontTools(server, env, client);
}

// ---------------------------------------------------------------------------
// entry points: /api/mcp (authed, MCP) and /api/board (public read)
// ---------------------------------------------------------------------------

export async function handleMcp(request: Request, env: Env): Promise<Response> {
  if (!authOk(request, env)) {
    return new Response(JSON.stringify({ error: "unauthorized" }), {
      status: 401,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
        "www-authenticate": 'Bearer realm="mcp"',
      },
    });
  }

  // stateless: a fresh server + transport per request (Workers instances
  // don't share memory); enableJsonResponse: POST answers with plain JSON
  // instead of an SSE stream. Each request's tool set captures the client
  // identity for the call log (assignment Item 6).
  const client =
    request.headers.get("x-mcp-client") ??
    sniffClient(request.headers.get("user-agent")) ??
    "external";
  const server = new McpServer({ name: "my-board", version: "1.0.0" });
  registerTools(server, env, client);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } catch (e) {
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        error: { code: -32603, message: String(e) },
        id: null,
      }),
      { status: 500, headers: { "content-type": "application/json" } },
    );
  }
}

/** Public, read-only board data for the browser (the whiteboard itself is public). */
export async function handleBoardGet(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(JSON.stringify({ error: "method not allowed" }), {
      status: 405,
      headers: { "content-type": "application/json" },
    });
  }
  const boardId =
    new URL(request.url).searchParams.get("board") ?? "main";
  if (!BOARD_ID_RE.test(boardId)) {
    return new Response(JSON.stringify({ error: "bad board id" }), {
      status: 400,
      headers: { "content-type": "application/json" },
    });
  }
  try {
    const { version, mode, items } = await readBoard(env, boardId);
    return new Response(JSON.stringify({ boardId, version, mode, items }), {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
      },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500,
      headers: { "content-type": "application/json" },
    });
  }
}
