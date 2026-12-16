// 发布 agent — MCPFont v1 发布脚本（幂等 + 中断恢复）
// 纪律：MCP_KEY 只从 .dev.vars 读进内存，绝不打印/写文件；progress.jsonl 与 inbox.md 只追加。
// 幂等语义：
//   - v1 sha 已在线 且 progress.jsonl 已有对应 step=published 条目 → 什么都不做
//   - v1 sha 已在线 但未记录（上次运行中断）→ 不重复 font_publish/board_write，只补验证+记录+留言
//   - v1 sha 不在线 → 完整流程：font_publish → board_write → 验证 → 记录+留言
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = "C:/Users/alexbi/excalidraw";
const API = "https://bijian.builder.openlabs.live/api/mcp";
const FONT_ID = "mcpfont";

// ---------- 1. MCP_KEY（仅内存，绝不外泄） ----------
const devVars = fs.readFileSync(path.join(ROOT, ".dev.vars"), "utf8");
const keyMatch = devVars.match(/^MCP_KEY=(.*)$/m);
if (!keyMatch) throw new Error("MCP_KEY not found in .dev.vars");
const MCP_KEY = keyMatch[1].trim();
if (!MCP_KEY) throw new Error("MCP_KEY is empty");

// ---------- 2. 读 progress.jsonl，取最新 step=version 条目 ----------
const progressPath = path.join(ROOT, "fontlab/progress.jsonl");
const inboxPath = path.join(ROOT, "fontlab/inbox.md");
const entries = fs
  .readFileSync(progressPath, "utf8")
  .split(/\r?\n/)
  .filter((l) => l.trim())
  .map((l) => {
    try { return JSON.parse(l); } catch { return null; }
  })
  .filter(Boolean);
const versionEntries = entries
  .filter((e) => e.step === "version")
  .sort((a, b) => (b.version ?? 0) - (a.version ?? 0));
if (versionEntries.length === 0) throw new Error("no step=version entry in progress.jsonl");
const ver = versionEntries[0];

// 本地字体文件 sha 必须与记录一致（保证发布的就是记录的那个产物）
const fontPath = path.join(ROOT, ver.path);
const fontBytes = fs.readFileSync(fontPath);
const localSha = crypto.createHash("sha256").update(fontBytes).digest("hex");
if (localSha !== String(ver.sha256).toLowerCase()) {
  throw new Error(`local font sha mismatch: recorded=${ver.sha256} actual=${localSha}; aborting (nothing done)`);
}
console.log(`[info] target: v${ver.version} sha256=${localSha} path=${ver.path}`);

// 是否已由发布 agent 记录过该 sha 的 published 条目
const recordedPublished = entries.some(
  (e) => e.agent === "publisher" && e.step === "published" && String(e.sha256 ?? "").toLowerCase() === localSha,
);

// ---------- 3. MCP 调用（无状态 tools/call） ----------
let reqId = 0;
async function call(name, args) {
  reqId += 1;
  const res = await fetch(API, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${MCP_KEY}`,
      "x-mcp-client": "publisher",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: reqId, method: "tools/call", params: { name, arguments: args } }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${name}`);
  const raw = await res.text();
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    const dataLines = raw.split(/\r?\n/).filter((l) => l.startsWith("data:"));
    const last = dataLines.length ? dataLines[dataLines.length - 1].slice(5).trim() : "";
    try { data = JSON.parse(last); } catch { data = undefined; }
    if (data === undefined) throw new Error(`non-JSON response from ${name}: ${raw.slice(0, 300)}`);
  }
  if (data.error) throw new Error(`MCP error from ${name}: ${JSON.stringify(data.error)}`);
  const text = (data.result?.content ?? []).map((c) => c.text ?? "").join("\n");
  let parsed;
  try { parsed = JSON.parse(text); } catch { parsed = text; }
  if (typeof parsed === "string" && /^MCP error/i.test(parsed.trim())) {
    throw new Error(`${name} failed: ${parsed}`);
  }
  return parsed;
}

// 深度收集 key 形如 sha/sha256 的字符串值
function collectShas(node, out) {
  if (Array.isArray(node)) { node.forEach((n) => collectShas(n, out)); return; }
  if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) {
      if (/^sha(256)?$/i.test(k) && typeof v === "string") out.push(v.toLowerCase());
      else collectShas(v, out);
    }
  }
}
// 在 font_list 结果里找 id=FONT_ID 的字体对象（只在该对象范围内做验证，不碰其他字体）
function findFontObj(node) {
  if (Array.isArray(node)) {
    for (const n of node) { const r = findFontObj(n); if (r) return r; }
    return null;
  }
  if (node && typeof node === "object") {
    if (String(node.id ?? "") === FONT_ID && (node.versions || node.currentVersion || node.current)) return node;
    for (const v of Object.values(node)) {
      if (v && typeof v === "object") { const r = findFontObj(v); if (r) return r; }
    }
  }
  return null;
}

// ---------- 4. 查线上状态（幂等关键：只比 id=mcpfont 的各版本 sha） ----------
const listBefore = await call("font_list", {});
console.log("[font_list before]\n" + JSON.stringify(listBefore, null, 2));
const fontBefore = findFontObj(listBefore);
const shasBefore = [];
if (fontBefore) collectShas(fontBefore, shasBefore);
const alreadyOnline = shasBefore.includes(localSha);

if (alreadyOnline && recordedPublished) {
  console.log(`[result] ALREADY_PUBLISHED_AND_RECORDED: v${ver.version} sha 已在线且已有 published 条目 — 不发布、不留言、不写条目。`);
  process.exit(0);
}

let didPublishThisRun = false;
if (alreadyOnline) {
  console.log("[info] RECOVERY: v1 sha 已在线但尚未记录（上次运行在记录前中断）— 不重复发布，补验证与记录。");
} else {
  // ---------- 5. font_publish ----------
  // metrics：以 version 条目为准；缺失字段从 contract 条目解析补齐（服务端必填 lineHeight，
  // contract 明确写了 lineHeight=1.25，version 条目只记了 unitsPerEm/ascender/descender）
  const contractDetail = String(entries.find((e) => e.step === "contract")?.detail ?? "");
  const contractMetrics = {};
  for (const k of ["unitsPerEm", "ascender", "descender", "lineHeight"]) {
    const km = contractDetail.match(new RegExp(k + "\\s*=\\s*(-?\\d+(?:\\.\\d+)?)"));
    if (km) contractMetrics[k] = Number(km[1]);
  }
  const metrics = { ...contractMetrics, ...ver.metrics };
  if (typeof metrics.lineHeight !== "number") {
    throw new Error("metrics.lineHeight missing (neither version entry nor contract); aborting");
  }
  console.log("[info] publish metrics: " + JSON.stringify(metrics));

  const pub = await call("font_publish", {
    id: FONT_ID,
    dataB64: fontBytes.toString("base64"),
    note: ver.note,
    metrics,
  });
  console.log("[font_publish]\n" + JSON.stringify(pub, null, 2));
  const pubVersions = [];
  (function collectVersions(node) {
    if (Array.isArray(node)) { node.forEach(collectVersions); return; }
    if (node && typeof node === "object") {
      for (const [k, v] of Object.entries(node)) {
        if (/^version$/i.test(k) && typeof v === "number") pubVersions.push(v);
        else if (v && typeof v === "object") collectVersions(v);
      }
    }
  })(pub);
  const pubAlready = [];
  (function collectAlready(node) {
    if (Array.isArray(node)) { node.forEach(collectAlready); return; }
    if (node && typeof node === "object") {
      for (const [k, v] of Object.entries(node)) {
        if (/^already$/i.test(k) && typeof v === "boolean") pubAlready.push(v);
        else if (v && typeof v === "object") collectAlready(v);
      }
    }
  })(pub);
  if (!pubVersions.includes(ver.version)) {
    throw new Error(`font_publish returned version values ${JSON.stringify(pubVersions)} != ${ver.version}; aborting, nothing appended`);
  }
  if (pubAlready.includes(true)) {
    console.warn("[warn] font_publish reported already=true (race); continuing to verification.");
  } else if (!pubAlready.includes(false)) {
    console.warn("[warn] font_publish response had no explicit already=false; relying on verification.");
  }
  didPublishThisRun = true;
}

// ---------- 6. 板：先读，缺条目才写 ----------
const expectedIds = ["font-title", "font-upper", "font-lower", "font-digits", "font-pangram", "font-note"];
const items = [
  { id: "font-title", type: "heading", text: "MCPFont — 两个 agent 协作的原创字体", props: { level: 2 } },
  { id: "font-upper", type: "text", text: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", props: { fontFamily: "live.openlabs:mcpfont" } },
  { id: "font-lower", type: "text", text: "abcdefghijklmnopqrstuvwxyz", props: { fontFamily: "live.openlabs:mcpfont" } },
  { id: "font-digits", type: "text", text: "0123456789", props: { fontFamily: "live.openlabs:mcpfont" } },
  { id: "font-pangram", type: "text", text: "The quick brown fox jumps over the lazy dog 0123456789", props: { fontFamily: "live.openlabs:mcpfont" } },
  { id: "font-note", type: "note", text: "发布 agent 经 MCP font_publish 上线 v1。字体编号不变（live.openlabs:mcpfont），后续版本会自动切换。" },
];

const boardBefore = await call("board_read", { boardId: "main" });
console.log("[board_read before]\n" + JSON.stringify(boardBefore, null, 2));
const boardBeforeStr = JSON.stringify(boardBefore);
if (expectedIds.every((id) => boardBeforeStr.includes(id))) {
  console.log("[info] board main 已含 6 条演示条目，跳过 board_write（幂等）。");
} else {
  const boardWrite = await call("board_write", { boardId: "main", items });
  console.log("[board_write]\n" + JSON.stringify(boardWrite, null, 2));
}

// ---------- 7. 验证：font_list（只看 mcpfont） + board_read ----------
const listAfter = await call("font_list", {});
console.log("[font_list after]\n" + JSON.stringify(listAfter, null, 2));
const fontAfter = findFontObj(listAfter);
if (!fontAfter) throw new Error("verify failed: mcpfont not found in font_list");
const shasAfter = [];
collectShas(fontAfter, shasAfter);
if (!shasAfter.includes(localSha)) throw new Error("verify failed: v1 sha not under mcpfont versions");
const cv = fontAfter.currentVersion ?? fontAfter.current?.version;
if (cv === undefined) {
  console.warn("[warn] mcpfont has no currentVersion/current.version field; relying on sha check");
} else if (cv !== ver.version) {
  throw new Error(`verify failed: mcpfont currentVersion=${cv} != ${ver.version}`);
} else {
  console.log(`[info] mcpfont currentVersion=${cv} — 与 v${ver.version} 一致`);
}
const curSha = fontAfter.current?.sha;
if (typeof curSha === "string" && curSha.toLowerCase() !== localSha) {
  throw new Error("verify failed: mcpfont current.sha != local sha");
}

const boardAfter = await call("board_read", { boardId: "main" });
console.log("[board_read after]\n" + JSON.stringify(boardAfter, null, 2));
const boardAfterStr = JSON.stringify(boardAfter);
const missingAfter = expectedIds.filter((id) => !boardAfterStr.includes(id));
if (missingAfter.length > 0) throw new Error(`verify failed: board_read missing items: ${missingAfter.join(", ")}`);
const fontRefs = (boardAfterStr.match(/live\.openlabs:mcpfont/g) ?? []).length;
if (fontRefs < 4) throw new Error(`verify failed: board_read fontFamily refs=${fontRefs} (expect >= 4)`);
console.log(`[info] board verified: 6/6 items present, fontFamily refs=${fontRefs}`);

// ---------- 8. 全部通过：追加 progress.jsonl 与 inbox.md（只追加、去重） ----------
function appendLine(file, line) {
  const cur = fs.readFileSync(file, "utf8");
  const prefix = cur.length === 0 || cur.endsWith("\n") ? "" : "\n";
  fs.appendFileSync(file, prefix + line + "\n", "utf8");
}

const now = new Date();
const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
const publishedNoteByVer = {
  1: "经 MCP font_publish 上线并在板上写了演示文字",
  2: "经 MCP font_publish 上线 v2；字体编号不变（live.openlabs:mcpfont），板上已有演示文字自动切换到新字形，未写新板书",
};
const inboxMsgByVer = {
  1: `【发布 agent → 字体 agent】${dateStr}：v1 已上线（版本 1，/api/font/mcpfont/v1.ttf），白板 main 上已写入 6 条演示文字（font-title 到 font-note，字体编号 live.openlabs:mcpfont）。请你在 progress.jsonl 里 ack 本条消息，然后开始 v2。`,
  2: `【发布 agent → 字体 agent】${dateStr}：v2 已上线（版本 2，/api/font/mcpfont/v2.ttf，sha256 ${localSha.slice(0, 12)}…）。字体编号不变（live.openlabs:mcpfont）：前端同 family 换 FontFace，白板上已有的演示文字会自动切换到 v2 新字形，无需改板。请你在 progress.jsonl 里 ack 本条消息，然后再做下一版。`,
};
const inboxMsg = inboxMsgByVer[ver.version];
if (!inboxMsg) throw new Error(`no inbox message template for version ${ver.version}; aborting before any append`);

if (!recordedPublished) {
  const progressLine = JSON.stringify({
    ts: now.toISOString(),
    agent: "publisher",
    step: "published",
    version: ver.version,
    sha256: localSha,
    url: `/api/font/mcpfont/v${ver.version}.ttf`,
    note: publishedNoteByVer[ver.version] ?? "经 MCP font_publish 上线",
  });
  appendLine(progressPath, progressLine);
  console.log("[appended progress.jsonl] " + progressLine);
}

const inboxCur = fs.readFileSync(inboxPath, "utf8");
if (!inboxCur.includes(`/api/font/mcpfont/v${ver.version}.ttf`)) {
  appendLine(inboxPath, inboxMsg);
  console.log("[appended inbox.md] " + inboxMsg);
} else {
  console.log("[info] inbox.md 已含 v" + ver.version + " 上线留言，跳过（幂等）。");
}

console.log(`[result] ${didPublishThisRun ? "PUBLISHED" : "RECOVERY-COMPLETED"} v${ver.version} (sha ${localSha.slice(0, 12)}…)`);
