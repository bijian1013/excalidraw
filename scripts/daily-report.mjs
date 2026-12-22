/**
 * AI Builder Lesson 2 (Item 6) — the nightly routine's report generator.
 * Runs inside GitHub Actions (Node 22).
 *
 * Flow (assignment §8.2): connect to our own MCP endpoint as a client, call
 * runs_recent, compute the numbers IN CODE (the model writes only the prose),
 * and write reports/YYYY-MM-DD.md (Beijing date). The workflow commits it.
 *
 * Env: MCP_URL, MCP_KEY, DEEPSEEK_API_KEY (repository secrets).
 */
import { mkdirSync, writeFileSync } from "node:fs";

const MCP_URL = process.env.MCP_URL;
const MCP_KEY = process.env.MCP_KEY;
const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY;

if (!MCP_URL || !MCP_KEY) {
  console.error("MCP_URL / MCP_KEY secrets are not set");
  process.exit(1);
}

// ---------------------------------------------------------------------------
// 1. pull the call log through the same door every client uses
// ---------------------------------------------------------------------------

async function mcpCall(name, args) {
  const res = await fetch(MCP_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${MCP_KEY}`,
      "x-mcp-client": "nightly",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const data = await res.json();
  if (data.error) throw new Error(`mcp ${name}: ${data.error.message}`);
  const text = (data.result?.content ?? []).map((c) => c.text ?? "").join("\n");
  return JSON.parse(text);
}

// ---------------------------------------------------------------------------
// 2. the Beijing day window and the numbers (computed in code)
// ---------------------------------------------------------------------------

const beijingOffsetMs = 8 * 3600 * 1000;
// Target the Beijing day of (now - 23h), NOT "today": GitHub delays scheduled
// runs by hours, so a 23:00-Beijing job often fires at 03:00-06:00 the NEXT
// day. Using run-day would count only the first hours of the new day (always
// ~0 calls) and skip the real traffic entirely. With now-23h:
//   on-time 23:00 run -> reports that day 00:00 -> now (full day minus 1h)
//   delayed 03:00 run -> reports the PREVIOUS day 00:00-24:00 (full, heals
//   whatever the previous run wrote)
const beijingRef = new Date(Date.now() + beijingOffsetMs - 23 * 3600 * 1000);
const dayStr = beijingRef.toISOString().slice(0, 10); // YYYY-MM-DD (Beijing)
const dayStartUtc = Date.parse(`${dayStr}T00:00:00Z`) - beijingOffsetMs;
const dayEndUtc = dayStartUtc + 24 * 3600 * 1000;

const { runs } = await mcpCall("runs_recent", { limit: 2000 });
const today = runs.filter((r) => r.ts >= dayStartUtc && r.ts < dayEndUtc);

const byTool = {};
const byClient = {};
let failures = 0;
let refusals = 0;
let totalDuration = 0;
for (const r of today) {
  byTool[r.tool] = (byTool[r.tool] ?? 0) + 1;
  byClient[r.client] = (byClient[r.client] ?? 0) + 1;
  if (!r.ok) failures += 1;
  if (r.refused) refusals += 1;
  totalDuration += r.durationMs ?? 0;
}
const avgMs = today.length ? Math.round(totalDuration / today.length) : 0;

const pad = (n) => String(n).padStart(2, "0");
const hhmmss = (ts) => {
  const d = new Date(ts + beijingOffsetMs);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
};

const stats = {
  date: dayStr,
  window: "00:00–24:00 Beijing time",
  totalCalls: today.length,
  failures,
  refusals,
  avgDurationMs: avgMs,
  byTool,
  byClient,
  recent: today.slice(0, 30).map((r) => ({
    time: hhmmss(r.ts),
    tool: r.tool,
    client: r.client,
    ok: r.ok,
    refused: r.refused,
    ms: r.durationMs,
  })),
};

// ---------------------------------------------------------------------------
// 3. the model writes only the prose
// ---------------------------------------------------------------------------

let prose = "";
if (DEEPSEEK_API_KEY) {
  try {
    const res = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: {
        authorization: `Bearer ${DEEPSEEK_API_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: "deepseek-chat",
        temperature: 0.5,
        max_tokens: 800,
        messages: [
          {
            role: "system",
            content:
              "你是服务器运维日报写手。根据给定的调用统计数据，用中文写 2-4 段简短的日报文字。" +
              "规则：不要发明数据；数字一律引用原文；不要使用 Markdown 粗体或标题符号；" +
              "如果失败或拒绝次数为 0，明确说明一切正常；如果有拒绝（CPU 门禁）或失败，分析一下可能的原因。",
          },
          { role: "user", content: JSON.stringify(stats, null, 2) },
        ],
      }),
    });
    const data = await res.json();
    prose = (data.choices?.[0]?.message?.content ?? "").trim();
  } catch (e) {
    prose = `（模型总结生成失败：${String(e)} — 数字部分仍然完整）`;
  }
} else {
  prose = "（未配置 DEEPSEEK_API_KEY — 仅数字统计）";
}

// ---------------------------------------------------------------------------
// 4. write the report
// ---------------------------------------------------------------------------

const toolTable = Object.entries(byTool)
  .sort((a, b) => b[1] - a[1])
  .map(([t, n]) => `| ${t} | ${n} |`)
  .join("\n");
const clientTable = Object.entries(byClient)
  .sort((a, b) => b[1] - a[1])
  .map(([c, n]) => `| ${c} | ${n} |`)
  .join("\n");
const recentTable = stats.recent
  .map(
    (r) =>
      `| ${r.time} | ${r.tool} | ${r.client} | ${r.ok ? "ok" : "fail"}${r.refused ? " (refused)" : ""} | ${r.ms} |`,
  )
  .join("\n");

const report = `# MCP 调用日报 ${dayStr}

> 自动生成于 GitHub Actions（北京时间 23:00 定时；也可手动触发。若 GitHub 延迟数小时才跑，自动覆盖前一整天，日期以统计窗口为准）。
> 数据来源：MCP 服务端调用日志（runs_recent），数字由代码统计，模型只负责文字。

## 概览

- 总调用：**${stats.totalCalls}** 次
- 失败：${stats.failures} 次；被 CPU 门禁拒绝：${stats.refusals} 次
- 平均耗时：${avgMs} ms

## 按工具

| 工具 | 次数 |
|---|---|
${toolTable || "| （今日无调用） | 0 |"}

## 按客户端

| 客户端 | 次数 |
|---|---|
${clientTable || "| （今日无调用） | 0 |"}

## 当日总结

${prose}

## 最近调用（最多 30 条）

| 时间 | 工具 | 客户端 | 结果 | 耗时 |
|---|---|---|---|---|
${recentTable || "| - | - | - | - | - |"}
`;

mkdirSync("reports", { recursive: true });
writeFileSync(`reports/${dayStr}.md`, report, "utf8");
console.log(`report written: reports/${dayStr}.md (${stats.totalCalls} calls)`);
