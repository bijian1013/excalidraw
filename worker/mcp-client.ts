/**
 * AI Builder Lesson 2 — a minimal MCP client for server-side use.
 *
 * Used by /api/chat (the on-board chat box) and later by the nightly
 * routine: both connect to our own /api/mcp through the same door as
 * Claude Code / Codex / Kimi, so hooks and call logging apply to them too.
 *
 * Our endpoint is stateless (one JSON-RPC POST per call, plain JSON
 * responses), so no session handshake is needed.
 */

export interface McpToolInfo {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}

interface JsonRpcError {
  code: number;
  message: string;
}

/**
 * How requests reach the MCP endpoint. Default: real HTTP (used from outside
 * the Worker, e.g. GitHub Actions). Inside the same Worker, pass a dispatcher
 * that calls the /api/mcp handler directly — a Worker cannot fetch its own
 * forwarded public URL (workers.dev self-fetch returns 404), and an in-process
 * call through the same handler keeps auth, tools and (future) hooks applied
 * while skipping the network detour.
 */
export type McpDispatcher = (request: Request) => Promise<Response>;

export class McpClient {
  constructor(
    private readonly endpoint: string,
    private readonly apiKey: string,
    private readonly dispatcher: McpDispatcher = (request) =>
      fetch(request, { signal: AbortSignal.timeout(30_000) }),
    /** tag recorded in the call log (x-mcp-client header), e.g. "chat" */
    private readonly clientTag?: string,
  ) {}

  private async rpc(method: string, params?: unknown): Promise<Record<string, unknown>> {
    const request = new Request(this.endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${this.apiKey}`,
        ...(this.clientTag ? { "x-mcp-client": this.clientTag } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const res = await this.dispatcher(request);
    let data: { result?: Record<string, unknown>; error?: JsonRpcError } = {};
    try {
      data = (await res.json()) as typeof data;
    } catch {
      throw new Error(`mcp ${method}: non-JSON response (${res.status})`);
    }
    if (data.error) {
      throw new Error(`mcp ${method}: ${data.error.message}`);
    }
    if (!data.result) {
      throw new Error(`mcp ${method}: empty result`);
    }
    return data.result;
  }

  async listTools(): Promise<McpToolInfo[]> {
    const result = await this.rpc("tools/list");
    const tools = (result.tools as McpToolInfo[] | undefined) ?? [];
    return tools.map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: (t.inputSchema as Record<string, unknown>) ?? {
        type: "object",
        properties: {},
      },
    }));
  }

  /** Call a tool and return its text content. */
  async callTool(
    name: string,
    args: Record<string, unknown>,
  ): Promise<string> {
    const result = await this.rpc("tools/call", { name, arguments: args });
    const content = (result.content as Array<{ type: string; text?: string }> | undefined) ?? [];
    const text = content
      .filter((c) => c.type === "text" && typeof c.text === "string")
      .map((c) => c.text as string)
      .join("\n");
    if (result.isError) {
      throw new Error(text || `tool ${name} failed`);
    }
    return text;
  }
}
