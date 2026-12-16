// 发布 agent — 查询线上 mcpfont 当前版本（只读，GET /api/font/mcpfont/info）
// 纪律：MCP_KEY 只从 .dev.vars 读进内存，绝不打印/写文件。
import fs from "node:fs";

const devVars = fs.readFileSync("C:/Users/alexbi/excalidraw/.dev.vars", "utf8");
const keyMatch = devVars.match(/^MCP_KEY=(.*)$/m);
if (!keyMatch) throw new Error("MCP_KEY not found in .dev.vars");
const MCP_KEY = keyMatch[1].trim();

const res = await fetch("https://bijian.builder.openlabs.live/api/font/mcpfont/info", {
  headers: {
    accept: "application/json",
    authorization: `Bearer ${MCP_KEY}`,
    "x-mcp-client": "publisher",
  },
});
console.log("HTTP " + res.status);
console.log(await res.text());
