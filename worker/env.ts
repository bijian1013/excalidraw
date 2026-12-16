/**
 * AI Builder Lesson 2 — shared Worker environment bindings.
 */

export interface Env {
  /** OpenLabs sandbox API token (Lesson 1) — secret, never in frontend/Git */
  OPENLABS_TOKEN: string;
  /** Bearer key for /api/mcp — secret; without it every MCP request is 401 */
  MCP_KEY: string;
  /** gate for /api/chat (the on-board chat box) — unset = chat refuses to work */
  CHAT_PASSWORD: string;
  /** DeepSeek API key (OpenAI-compatible chat model) — server-side only */
  DEEPSEEK_API_KEY: string;
  /** static assets binding (the whiteboard build) */
  ASSETS: { fetch(request: Request): Promise<Response> };
  /** one BoardStore Durable Object per board id */
  BOARD_STORE: DurableObjectNamespace;
  /** the MCP call log (Item 6 after-hook) — single "global" object */
  RUN_STORE: DurableObjectNamespace;
  /** the agent-built font versions (Item 7) — single "global" object */
  FONT_STORE: DurableObjectNamespace;
}
