/**
 * AI Builder Lesson 2, Item 5 — the shared screenshot harness.
 *
 * For every strategy × board: runs the strategy with width=375, renders the
 * result in a 375px page (canvas items as positioned elements + SVG arrows,
 * or a reading view of cards/steps), and saves a full-page PNG.
 *
 * Usage:
 *   node phone-lab/shoot.mjs            # all strategies × all boards
 *   node phone-lab/shoot.mjs --only S1  # one strategy, all boards
 *   node phone-lab/shoot.mjs --board article
 */
import { readdirSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { chromium } from "playwright";

import { boards } from "./boards.mjs";

const LAB = dirname(fileURLToPath(import.meta.url));
const SHOTS = join(LAB, "shots");
const PREVIEW_DIR = join(LAB, ".preview");
mkdirSync(SHOTS, { recursive: true });
mkdirSync(PREVIEW_DIR, { recursive: true });

const args = process.argv.slice(2);
const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : null;
const boardOnly = args.includes("--board") ? args[args.indexOf("--board") + 1] : null;

const strategyFiles = readdirSync(join(LAB, "strategies"))
  .filter((f) => /^s\d-.*\.mjs$/.test(f))
  .sort();

const ESC = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function renderCanvas(items) {
  const solids = items.filter((i) => i.type !== "arrow" && i.x != null);
  const arrows = items.filter((i) => i.type === "arrow" && i.x != null);
  const W = Math.max(375, ...solids.map((i) => (i.x ?? 0) + (i.w ?? 0)) || 0) + 8;
  const H =
    Math.max(
      ...solids.map((i) => (i.y ?? 0) + (i.h ?? 0)),
      ...arrows.map((a) => (a.y ?? 0) + Math.abs((a.points ?? [[0, 0], [0, 0]])[1]?.[1] ?? 0)),
      400,
    ) + 16;
  const divs = solids
    .map((i) => {
      const cls = i.type === "box" ? "box" : i.type === "note" ? "note" : i.type === "code" ? "code" : "";
      const text = ESC(i.wrapped || i.text || "");
      const fs = i.fontSize || 20;
      const style = `left:${i.x}px;top:${i.y}px;width:${i.w}px;min-height:${i.h}px;font-size:${fs}px;${
        i.type === "heading" ? `font-weight:${i.props?.level === 1 ? 700 : 600};` : ""
      }`;
      return `<div class="el ${cls}" style="${style}">${text}</div>`;
    })
    .join("\n");
  const lines = arrows
    .map((a) => {
      const pts = a.points ?? [[0, 0], [60, 0]];
      const [x1, y1] = pts[0];
      const [x2, y2] = pts[pts.length - 1];
      const label = a.props?.label || "";
      const mx = (a.x + x1 + a.x + x2) / 2;
      const my = (a.y + y1 + a.y + y2) / 2;
      return `<line x1="${a.x + x1}" y1="${a.y + y1}" x2="${a.x + x2}" y2="${a.y + y2}" stroke="#495057" stroke-width="1.5" marker-end="url(#head)"/>${
        label
          ? `<text x="${mx}" y="${my - 4}" font-size="11" fill="#1864ab" text-anchor="middle">${ESC(label)}</text>`
          : ""
      }`;
    })
    .join("\n");
  return { html: `<div class="stage" style="height:${H}px">${divs}<svg class="arrows" width="${W}" height="${H}"><defs><marker id="head" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6 Z" fill="#495057"/></marker></defs>${lines}</svg></div>` };
}

function renderReading(blocks) {
  const html = blocks
    .map((b) => {
      if (b.type === "title") {
        return `<div class="r-title">${ESC(b.text)}</div>`;
      }
      if (b.type === "step") {
        return `<div class="r-step"><div class="r-num">${b.num ?? "•"}</div><div>${ESC(b.text)}</div></div>`;
      }
      if (b.type === "note") {
        return `<div class="r-note">${ESC(b.text)}</div>`;
      }
      return `<div class="r-card">${ESC(b.text)}</div>`;
    })
    .join("\n");
  return { html: `<div class="reading">${html}</div>` };
}

function buildPage(result, meta) {
  let body;
  if (result && result.kind === "reading") {
    body = renderReading(result.blocks || []);
  } else {
    const items = Array.isArray(result) ? result : (result && result.items) || [];
    body = renderCanvas(items);
  }
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body { margin:0; font-family:-apple-system,"Segoe UI","Microsoft YaHei",sans-serif; background:#fff; width:375px; }
    .meta { font:11px monospace; color:#868e96; padding:5px 10px; border-bottom:1px solid #e9ecef; }
    .stage { position:relative; width:375px; }
    .el { position:absolute; white-space:pre-wrap; word-break:break-word; color:#212529; }
    .el.box { border:2px solid #1e1e1e; border-radius:8px; box-sizing:border-box; display:flex; align-items:center; justify-content:center; text-align:center; padding:4px; }
    .el.note { border:1.5px solid #e8590c; background:#ffec99; border-radius:8px; box-sizing:border-box; padding:6px; }
    .el.code { font-family:Consolas,monospace; background:#1e1e1e; color:#d4d4d4; border-radius:6px; box-sizing:border-box; padding:8px; }
    svg.arrows { position:absolute; left:0; top:0; pointer-events:none; }
    .reading { padding:14px; display:flex; flex-direction:column; gap:10px; }
    .r-title { font-size:24px; font-weight:700; }
    .r-card { border:1.5px solid #adb5bd; border-radius:10px; padding:10px; font-size:15px; white-space:pre-wrap; }
    .r-step { display:flex; gap:10px; align-items:flex-start; }
    .r-num { flex:0 0 24px; height:24px; border-radius:50%; background:#1971c2; color:#fff; font-size:13px; display:flex; align-items:center; justify-content:center; }
    .r-step > div:last-child { font-size:15px; }
    .r-note { background:#ffec99; border-radius:8px; padding:8px; font-size:13px; }
  </style></head><body>
  <div class="meta">${ESC(meta)}</div>
  ${body.html}
  </body></html>`;
}

async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  const failures = [];

  for (const file of strategyFiles) {
    const sid = file.split("-")[0]; // S1..
    if (only && sid !== only) continue;
    let mod;
    try {
      mod = await import(`./strategies/${file}`);
    } catch (e) {
      failures.push(`${sid}: import failed — ${String(e).slice(0, 120)}`);
      continue;
    }
    for (const [bkey, board] of Object.entries(boards)) {
      if (boardOnly && bkey !== boardOnly) continue;
      let result;
      const t0 = Date.now();
      try {
        result = await mod.run(
          board.items.map((i) => ({ ...i, props: i.props ? { ...i.props } : undefined })),
          { width: 375, boardId: bkey, boardTitle: board.title },
        );
      } catch (e) {
        failures.push(`${sid}/${bkey}: run failed — ${String(e).slice(0, 200)}`);
        continue;
      }
      const meta = `${sid} · ${bkey} · ${board.title} · 375px`;
      const html = buildPage(result, meta);
      const previewPath = join(PREVIEW_DIR, `${sid}-${bkey}.html`);
      writeFileSync(previewPath, html, "utf-8");
      await page.goto(`file://${previewPath.replace(/\\/g, "/")}`, { waitUntil: "networkidle" });
      await page.waitForTimeout(250);
      const out = join(SHOTS, `${sid}-${bkey}.png`);
      await page.screenshot({ path: out, fullPage: true });
      console.log(`shot: ${sid}-${bkey}.png (${Date.now() - t0}ms)`);
    }
  }
  await browser.close();
  if (failures.length) {
    console.log("\nFAILURES:");
    for (const f of failures) console.log(" -", f);
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
