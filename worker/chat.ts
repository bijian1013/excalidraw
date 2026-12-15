/**
 * AI Builder Lesson 2 — /api/chat: the on-board agent chat box.
 *
 * This endpoint is an MCP CLIENT of our own /api/mcp (the same door Claude
 * Code goes through, so hooks and call logging will apply to it too). It
 * lists the tools, hands them to the chat model (DeepSeek, OpenAI
 * compatible), and loops "model → tool calls → results → model" (capped at
 * 12 steps), then returns the reply plus the list of tools that were called.
 *
 * SECURITY (fail closed — through the tools this endpoint can eventually
 * reach code_run):
 * - no CHAT_PASSWORD configured → refuses to work (503)
 * - missing or wrong password → 401
 * - the browser may only send user/assistant text; the system prompt and the
 *   tool messages are assembled on the server
 * - DEEPSEEK_API_KEY lives only in the Workers secret, never in the frontend
 */
import { timingSafeEqualStr } from "./auth";
import { handleMcp } from "./mcp";
import { McpClient, type McpToolInfo } from "./mcp-client";
import type { Env } from "./env";

const MAX_STEPS = 12;
const MAX_HISTORY_MESSAGES = 24;
const MAX_MESSAGE_CHARS = 4000;
const MAX_TOTAL_CHARS = 60_000;
const MODEL = "deepseek-chat";
const DEEPSEEK_URL = "https://api.deepseek.com/chat/completions";

const SYSTEM_PROMPT = [
  "你是 Excalidraw 白板上的 agent 助手，通过 MCP 工具读写白板，并能在云端 VS Code 里写代码、跑代码。",
  "规则：",
  "1. 改白板之前先调用 board_read 了解当前内容。",
  "2. 写入用 board_write，一次尽量把需要的条目都写上（标题、文字、方框、便签、箭头）。条目 id 用简短稳定的英文（h1、b1、a1…），复用 id 即更新。",
  "3. 写完调用 board_layout：流程图选 flow、文章或说明选 document、并列概念选 grid。",
  "4. 箭头是独立条目：type=arrow，props.from / props.to 填其他条目的 id，可加 props.label。",
  "5. 你不需要也不许提供坐标或宽高——排版由系统计算。",
  "6. text 用纯文本；大标题用 type=heading + props.level（1-3）；列表用 type=list（每行一项）；代码用 type=code。",
  "7. 涉及写代码/运行代码的任务：先调 editor_setup（若返回的 phase 不是 ready 就再调，直到 ready），然后 code_write 写文件（path 相对路径、内容 base64 编码——用你内置的 base64 能力编码文件内容，不要手写）、code_open 在编辑器打开、code_run 运行并把退出码和输出告诉用户。",
  "8. 完成后用简短中文回复，说明做了什么、结果如何。",
].join("\n");

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

interface ToolCallRecord {
  name: string;
  args: unknown;
  ok: boolean;
  result: string;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

export async function handleChat(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") {
    return json({ error: "method not allowed" }, 405);
  }

  // fail closed: without a configured password this endpoint never works
  if (!env.CHAT_PASSWORD) {
    return json({ error: "chat is disabled (CHAT_PASSWORD not set)" }, 503);
  }
  if (!env.DEEPSEEK_API_KEY) {
    return json({ error: "chat is disabled (model key not set)" }, 503);
  }
  const supplied = request.headers.get("x-chat-password") ?? "";
  if (!supplied || !timingSafeEqualStr(supplied, env.CHAT_PASSWORD)) {
    return json({ error: "unauthorized" }, 401);
  }

  // validate the history: the browser may only send user/assistant text
  let body: { messages?: unknown };
  try {
    body = (await request.json()) as { messages?: unknown };
  } catch {
    return json({ error: "bad json body" }, 400);
  }
  const raw = Array.isArray(body.messages) ? body.messages : [];
  const history: ChatMessage[] = [];
  let totalChars = 0;
  for (const m of raw.slice(-MAX_HISTORY_MESSAGES)) {
    const msg = m as { role?: unknown; content?: unknown };
    if (
      (msg.role === "user" || msg.role === "assistant") &&
      typeof msg.content === "string" &&
      msg.content.trim()
    ) {
      const content = msg.content.slice(0, MAX_MESSAGE_CHARS);
      totalChars += content.length;
      if (totalChars > MAX_TOTAL_CHARS) break;
      history.push({ role: msg.role, content });
    }
  }
  if (!history.length || history[history.length - 1].role !== "user") {
    return json({ error: "the last message must come from the user" }, 400);
  }

  // the MCP client — same door as every other client (auth + tools + hooks),
  // reached in-process: a Worker cannot fetch its own forwarded public URL
  const mcp = new McpClient(
    "https://board.internal/api/mcp",
    env.MCP_KEY,
    (req) => handleMcp(req, env),
    "chat",
  );
  let tools: McpToolInfo[] = [];
  try {
    tools = await mcp.listTools();
  } catch (e) {
    return json({ error: `mcp tools/list failed: ${String(e)}` }, 500);
  }

  const openaiTools = tools.map((t) => ({
    type: "function" as const,
    function: {
      name: t.name,
      description: t.description ?? "",
      parameters: t.inputSchema,
    },
  }));

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const messages: any[] = [{ role: "system", content: SYSTEM_PROMPT }, ...history];
  const toolsCalled: ToolCallRecord[] = [];

  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      const res = await fetch(DEEPSEEK_URL, {
        method: "POST",
        headers: {
          authorization: `Bearer ${env.DEEPSEEK_API_KEY}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: MODEL,
          messages,
          tools: openaiTools,
          temperature: 0.7,
          max_tokens: 2000,
        }),
        signal: AbortSignal.timeout(45_000),
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = (await res.json()) as any;
      if (!res.ok) {
        return json(
          { error: `model error ${res.status}: ${data?.error?.message ?? "unknown"}` },
          502,
        );
      }
      const msg = data.choices?.[0]?.message;
      if (!msg) {
        return json({ error: "model returned no message" }, 502);
      }

      const toolCalls = msg.tool_calls;
      if (Array.isArray(toolCalls) && toolCalls.length > 0) {
        messages.push({ role: "assistant", content: msg.content ?? "", tool_calls: toolCalls });
        for (const tc of toolCalls) {
          const name = tc?.function?.name ?? "";
          let args: Record<string, unknown> = {};
          try {
            args = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {};
          } catch {
            args = {};
          }
          const known = tools.find((t) => t.name === name);
          if (!known) {
            toolsCalled.push({ name, args, ok: false, result: "unknown tool" });
            messages.push({
              role: "tool",
              tool_call_id: tc.id,
              content: `error: unknown tool "${name}"`,
            });
            continue;
          }
          let resultText: string;
          let ok = true;
          try {
            resultText = await mcp.callTool(name, args);
          } catch (e) {
            ok = false;
            resultText = `error: ${String(e)}`;
          }
          toolsCalled.push({ name, args, ok, result: resultText.slice(0, 2000) });
          messages.push({
            role: "tool",
            tool_call_id: tc.id,
            content: resultText.slice(0, 4000),
          });
        }
        continue; // feed results back to the model
      }

      // final answer — no more tool calls
      const reply = typeof msg.content === "string" ? msg.content : "";
      return json({ reply, toolsCalled, steps: step + 1 });
    }
    return json({
      reply: "（已达到工具调用步数上限，请把请求拆小一点再试。）",
      toolsCalled,
      steps: MAX_STEPS,
    });
  } catch (e) {
    return json({ error: `chat loop failed: ${String(e)}` }, 500);
  }
}
