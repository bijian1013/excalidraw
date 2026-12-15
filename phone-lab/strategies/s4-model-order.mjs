/**
 * S4 — DeepSeek 决定阅读顺序 → 线性排版 + 缩进层级
 *
 * 接口约定（与 S1 相同，见 s1 文件头）：
 *   export async function run(items, ctx) → { kind: "canvas", items }
 *   ctx = { width: 375, boardId, boardTitle }
 *   非箭头条目必须带 x/y/w/h/wrapped/fontSize；箭头必须带 x/y/points，
 *   label 放 props.label。wrapped 用 shared.mjs 的 wrapText 预先换行。
 *
 * 本策略（在朴素基线上重写）：
 * 1) modelAsk（DeepSeek，plan-cache.json 按 board 版本缓存）给全部非箭头
 *    条目排“手机阅读顺序”+ 层级 0/1/2（0=主干/标题/主流程步骤/代码，
 *    1=次级要点/列表，2=备注脚注）。给模型的输入里带上箭头关系，
 *    要求流程链按箭头方向连续排列。无 key / 解析失败 → 原始顺序 +
 *    按类型猜层级（heading/text/code/box=0，list=1，note=2）。
 * 2) 顺序后处理：层级 2（支线/脚注）稳定分区沉到最末——脚注不夹在
 *    正文中间（v1 里 article 板的 note 被模型放在末段前面，肉眼可见
 *    打断阅读；codewalk/brainstorm 的 note 本来就在末尾，不受影响）。
 * 3) 并列组检测（borrowed S2#1/S5#2/S1#1）：连续、层级≥1、相邻箭头
 *    label 全相同的 box 序列 = 并列而非流程 → 两列网格（奇数个最后
 *    一个跨全宽），组内箭头不画线，合并成一行
 *    “⇄ {label}：{A} ↔ {B} ↔ {C}” 放在网格之后。真流程（article/
 *    codewalk 的 box 是层级 0）不触发，仍是全宽步骤链。
 * 4) 按顺序单列线性排版：层级 0 顶格全宽，每深一级右移 22px、字号缩小
 *    （harness 不读颜色属性，层级差异靠缩进 + 字号 + note 自带黄底表达）。
 * 5) 箭头按顺序关系转译，不画任何穿越线：
 *    - to 紧跟 from（前向相邻）：两块之间画一条短竖线（SVG 自带箭头），
 *      原来的 label 改成 13px 小字放在线右侧，不压线不压框；
 *    - 回环（to 排在 from 之前）或跳跃（中间隔了别的条目）：不画线，
 *      改成紧跟 from 的一行小字：
 *      “↩ {label}：回到「{目标首行摘要}」” / “→ {label}：见下方「{…}”。
 */
import { wrapText } from "../shared.mjs";
import { modelAsk, parseJsonLoose } from "../model.mjs";

const MARGIN = 8;
const INDENT = 22; // 每深一级右移的像素
const GAP = 14; // 普通块间距
const ARROW_GAP = 30; // 相邻箭头连接符占的间隙
const HEADING_GAP = 20;
const LINE_H = 1.45; // 高度估算用的行高（略大于浏览器实际，防重叠）
const PROMPT_VERSION = "v1"; // 提示词变化时递增（缓存 key 的一部分）

const FALLBACK_LEVEL = { heading: 0, text: 0, code: 0, box: 0, list: 1, note: 2 };

function hashItems(items) {
  let h = 5381;
  for (const it of items) {
    const s = `${it.id}|${it.type}|${it.text ?? ""}|${it.props?.from ?? ""}|${it.props?.to ?? ""}|${it.props?.label ?? ""}`;
    for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) >>> 0;
  }
  return h.toString(36);
}

function summarize(item) {
  const l = (item.text ?? "")
    .split("\n")
    .map((x) => x.trim())
    .find(Boolean);
  if (!l) return item.id;
  return l.length > 12 ? `${l.slice(0, 12)}…` : l;
}

async function askOrder(items, ctx) {
  const solids = items.filter((i) => i.type !== "arrow");
  const arrows = items.filter((i) => i.type === "arrow" && i.props?.from && i.props?.to);
  const list = solids.map(
    (i) => `${i.id} | ${i.type} | ${(i.text ?? "").replace(/\s+/g, " ").slice(0, 70)}`,
  );
  const rel = arrows.map(
    (a) => `${a.props.from} → ${a.props.to}${a.props.label ? `（${a.props.label}）` : ""}`,
  );
  const prompt = [
    "这是一块 375px 宽手机白板的全部条目（id | 类型 | 文本）：",
    ...list,
    ...(rel.length ? ["条目之间还存在这些箭头（from → to）：", ...rel] : []),
    "",
    "任务：为手机竖屏阅读排出最佳顺序。输出一个 JSON 数组，数组顺序即阅读顺序，",
    '每个元素形如 {"id":"h1","level":0}。',
    "level：0=主干（标题、导语、主流程步骤、代码、输出说明），1=次级（并列要点、列表、细节），",
    "2=支线（备注、脚注、提示）。箭头链上的条目要按箭头方向连续排列。",
    "必须且只需覆盖上面所有条目 id，不要新增 id，不要解释。",
  ].join("\n");
  const cacheKey = `s4-${PROMPT_VERSION}-${ctx.boardId ?? "board"}-${hashItems(items)}`;
  let arr = null;
  try {
    arr = parseJsonLoose(await modelAsk(prompt, cacheKey));
  } catch {
    arr = null;
  }
  if (!Array.isArray(arr)) return null;
  const byId = new Map(solids.map((s) => [s.id, s]));
  const order = [];
  const seen = new Set();
  for (const e of arr) {
    const id =
      typeof e === "string" ? e.trim() : e && typeof e.id === "string" ? e.id.trim() : null;
    if (!id || seen.has(id) || !byId.has(id)) continue;
    seen.add(id);
    const rawLv = Number(e?.level);
    const level = Number.isFinite(rawLv)
      ? Math.min(Math.max(Math.round(rawLv), 0), 2)
      : FALLBACK_LEVEL[byId.get(id).type] ?? 1;
    order.push({ item: byId.get(id), level });
  }
  if (!order.length) return null;
  for (const s of solids) {
    if (!seen.has(s.id)) order.push({ item: s, level: FALLBACK_LEVEL[s.type] ?? 1 });
  }
  return order;
}

function fontFor(item, level) {
  const shrink = level === 0 ? 1 : level === 1 ? 0.93 : 0.85;
  let base;
  switch (item.type) {
    case "heading":
      base = (item.props?.level ?? 1) === 1 ? 25 : 20;
      break;
    case "code":
      base = 12.5;
      break;
    case "note":
      base = 15;
      break;
    case "box":
      base = 15.5;
      break;
    case "list":
      base = 15;
      break;
    default:
      base = 16;
  }
  const fs = item.type === "code" || item.type === "heading" ? base : base * shrink;
  return Math.max(12, Math.round(fs * 2) / 2);
}

function blockMetrics(item, w, level) {
  const fs = fontFor(item, level);
  let lines;
  let h;
  switch (item.type) {
    case "box": {
      // 渲染器：border 2×2 + padding 4×2 = 12px 吃掉
      lines = wrapText(item.text ?? "", w - 16, fs);
      h = Math.max(lines.length * fs * LINE_H + 14, 46);
      break;
    }
    case "note": {
      // border 1.5×2 + padding 6×2 = 15px
      lines = wrapText(item.text ?? "", w - 18, fs);
      h = lines.length * fs * LINE_H + 16;
      break;
    }
    case "code": {
      lines = wrapText(item.text ?? "", w - 18, fs, true);
      h = lines.length * fs * 1.42 + 18;
      break;
    }
    case "list": {
      const out = [];
      for (const raw of (item.text ?? "").split("\n")) {
        const wl = wrapText(raw, Math.max(w - 24, 60), fs);
        wl.forEach((l, i) => out.push(i === 0 ? `• ${l}` : `  ${l}`));
      }
      lines = out.length ? out : [""];
      h = lines.length * fs * LINE_H + 4;
      break;
    }
    default: {
      lines = wrapText(item.text ?? "", w - 6, fs);
      h = lines.length * fs * LINE_H + 4;
    }
  }
  return { fs, lines, h };
}

export async function run(items, ctx) {
  const W = ctx.width - MARGIN * 2;
  const order0 =
    (await askOrder(items, ctx)) ??
    items
      .filter((i) => i.type !== "arrow")
      .map((item) => ({ item, level: FALLBACK_LEVEL[item.type] ?? 1 }));

  // 层级 2 稳定分区沉底：脚注不夹在正文中间
  const order = [
    ...order0.filter((o) => o.level !== 2),
    ...order0.filter((o) => o.level === 2),
  ];

  const pos = new Map(order.map((o, i) => [o.item.id, i]));

  // —— 并列组检测：连续 + 层级≥1 + 相邻箭头 label 全相同的 box → 两列网格 ——
  // （borrowed S2#1/S5#2/S1#1：同标签对称关系=并列；层级门槛来自模型，
  //   比"无数字前缀"更稳——article/codewalk 的真流程框是层级 0，不会误伤）
  const pairKey = (f, t) => `${f}>${t}`;
  const arrowByPair = new Map();
  for (const a of items) {
    if (a.type !== "arrow" || !a.props?.from || !a.props?.to) continue;
    const k = pairKey(a.props.from, a.props.to);
    if (!arrowByPair.has(k)) arrowByPair.set(k, []);
    arrowByPair.get(k).push(a);
  }
  const parallelRuns = []; // { start, count, label, arrows }
  const parallelArrowIds = new Set();
  {
    let i = 0;
    while (i < order.length) {
      const o = order[i];
      if (o.item.type !== "box" || o.level < 1) {
        i++;
        continue;
      }
      let j = i;
      let label = null;
      while (j + 1 < order.length) {
        const cur = order[j];
        const nxt = order[j + 1];
        if (cur.item.type !== "box" || cur.level < 1 || nxt.item.type !== "box" || nxt.level < 1) break;
        const arrows = arrowByPair.get(pairKey(cur.item.id, nxt.item.id));
        if (!arrows || !arrows.length) break;
        const lab = (arrows[0].props?.label ?? "").trim();
        if (label === null) label = lab;
        if (lab !== label) break;
        j++;
      }
      if (j > i && label) {
        const ids = new Set(order.slice(i, j + 1).map((e) => e.item.id));
        const arrows = [];
        for (const a of items) {
          if (a.type === "arrow" && ids.has(a.props?.from) && ids.has(a.props?.to)) {
            arrows.push(a);
            parallelArrowIds.add(a.id);
          }
        }
        parallelRuns.push({ start: i, count: j - i + 1, label, arrows });
        i = j + 1;
      } else {
        i++;
      }
    }
  }
  const parallelRunAt = new Map(parallelRuns.map((r) => [r.start, r]));

  // —— 箭头分类：相邻→短竖线；回环/跳跃→文字行（并列组内箭头已吸收） ——
  const connectorInto = new Map(); // 目标条目下标 → arrow
  const afterTexts = new Map(); // fromId → [{ id, text }]
  for (const a of items) {
    if (a.type !== "arrow" || parallelArrowIds.has(a.id)) continue;
    const f = a.props?.from;
    const t = a.props?.to;
    if (!f || !t || f === t) continue;
    const pF = pos.get(f);
    const pT = pos.get(t);
    if (pF === undefined || pT === undefined) continue;
    const label = (a.props?.label ?? "").trim();
    const sum = summarize(order[pT].item);
    if (pT === pF + 1 && !connectorInto.has(pT)) {
      connectorInto.set(pT, a);
    } else if (pT <= pF) {
      if (!afterTexts.has(f)) afterTexts.set(f, []);
      afterTexts.get(f).push({
        id: a.id,
        text: `↩ ${label ? `${label}：` : ""}回到「${sum}」`,
      });
    } else {
      if (!afterTexts.has(f)) afterTexts.set(f, []);
      afterTexts.get(f).push({
        id: a.id,
        text: `→ ${label ? `${label}：` : ""}见下方「${sum}」`,
      });
    }
  }

  // —— 线性排版 ——
  const out = [];
  let y = MARGIN;
  let prevCursorY = MARGIN; // 上一个条目（含其回环文字行）之后的 y

  for (let i = 0; i < order.length; i++) {
    // —— 并列组：两列网格 + ⇄ 合并行 ——
    const run = parallelRunAt.get(i);
    if (run) {
      const entries = order.slice(i, i + run.count);
      const gapX = 14;
      const colW = Math.floor((W - gapX) / 2);
      let gy = y + (i > 0 ? GAP : 0);
      for (let r = 0; r < entries.length; r += 2) {
        const rowEntries = entries.slice(r, r + 2);
        const single = rowEntries.length === 1 && entries.length > 1; // 奇数个最后一个跨全宽
        const metrics = rowEntries.map((e) => {
          const w = single ? W : colW;
          return { e, w, m: blockMetrics(e.item, w, e.level) };
        });
        const rowH = Math.max(...metrics.map((mm) => mm.m.h));
        metrics.forEach(({ e, w, m }, c) => {
          const x = single ? MARGIN : MARGIN + c * (colW + gapX);
          const node = {
            ...e.item,
            x,
            y: gy,
            w,
            h: m.h,
            wrapped: m.lines.join("\n"),
            fontSize: m.fs,
          };
          out.push(node);
        });
        gy += rowH + GAP;
      }
      y = gy - GAP;
      const names = entries.map((e) => {
        const l = (e.item.text ?? "").split("\n").map((s) => s.trim()).find(Boolean) ?? e.item.id;
        return l.length > 8 ? `${l.slice(0, 8)}…` : l;
      });
      const text = `⇄ ${run.label}：${names.join(" ↔ ")}`;
      const tfs = 12;
      const tx = MARGIN + 14;
      const tw = Math.max(ctx.width - tx - MARGIN, 120);
      const tl = wrapText(text, tw - 4, tfs);
      const th = tl.length * tfs * LINE_H + 4;
      const ty = y + 7;
      out.push({
        id: `s4par-${run.start}`,
        type: "text",
        text,
        x: tx,
        y: ty,
        w: tw,
        h: th,
        wrapped: tl.join("\n"),
        fontSize: tfs,
        props: {},
      });
      y = ty + th;
      prevCursorY = y;
      i += run.count - 1;
      continue;
    }

    const { item, level } = order[i];
    const x = MARGIN + level * INDENT;
    const w = W - level * INDENT;
    const m = blockMetrics(item, w, level);

    let gap = i === 0 ? 0 : GAP;
    if (i > 0 && item.type === "heading") gap = Math.max(gap, HEADING_GAP);
    const conn = connectorInto.get(i);
    if (i > 0 && conn) gap = Math.max(gap, ARROW_GAP);

    y += gap;
    const node = { ...item, x, y, w, h: m.h, wrapped: m.lines.join("\n"), fontSize: m.fs };
    out.push(node);
    y += m.h;

    // 相邻箭头：短竖线 + 线右侧小字 label
    if (i > 0 && conn) {
      const xLine = Math.round(x + w / 2);
      const yStart = prevCursorY + 3;
      const yEnd = node.y - 4;
      const dy = yEnd - yStart;
      if (dy >= 8) {
        out.push({
          ...conn,
          x: xLine,
          y: yStart,
          points: [[0, 0], [0, dy]],
          props: { ...conn.props, label: "" },
        });
        const label = (conn.props?.label ?? "").trim();
        if (label) {
          const lfs = 13;
          const lx = Math.min(xLine + 8, ctx.width - MARGIN - 150);
          const lw = Math.max(ctx.width - MARGIN - lx, 60);
          const ll = wrapText(label, lw - 4, lfs);
          out.push({
            id: `s4lbl-${conn.id}`,
            type: "text",
            text: label,
            x: lx,
            y: yStart + Math.max(2, Math.round(dy / 2 - 8)),
            w: lw,
            h: ll.length * lfs * LINE_H + 2,
            wrapped: ll.join("\n"),
            fontSize: lfs,
            props: {},
          });
        }
      }
    }

    // 回环 / 跳跃箭头：紧跟 from 的文字行
    const tails = afterTexts.get(item.id);
    if (tails) {
      for (const t of tails) {
        const tfs = 12;
        const tx = x + 14;
        const tw = Math.max(ctx.width - tx - MARGIN, 120);
        const tl = wrapText(t.text, tw - 4, tfs);
        const th = tl.length * tfs * LINE_H + 4;
        const ty = y + 7;
        out.push({
          id: `s4tail-${t.id}`,
          type: "text",
          text: t.text,
          x: tx,
          y: ty,
          w: tw,
          h: th,
          wrapped: tl.join("\n"),
          fontSize: tfs,
          props: {},
        });
        y = ty + th;
      }
    }
    prevCursorY = y;
  }

  return { kind: "canvas", items: out };
}
