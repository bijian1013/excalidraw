/**
 * S2 — DeepSeek 看整板形状 → 选整板模板（代替 Jev board shape 的方案）
 *
 * 只许修改这个文件。接口：run(items, ctx) → { kind: "canvas", items }，ctx.width=375。
 *
 * 思路：把整块白板的摘要发给 modelAsk（DeepSeek，结果按板内容缓存），
 * 让它从四个整板模板里挑一个，模板决定条目顺序、间距、缩进规则：
 *   process   编号步骤优先；方框按箭头链排序成步骤；前向箭头画在两步之间
 *             的空隙里（底边→顶边，绝不穿框）；回环/跳跃箭头降级成 ↩ 文字行。
 *   article   文章式阅读；原始顺序，正文全宽，方框内缩卡片，便签更深层缩进。
 *   brainstorm 并列分组卡片；方框排成两列蛇形网格（同一行的相邻卡用横向箭头
 *             连接——渲染器把 props.label 画在线中点上方，横线正好不压字；
 *             下一行同列的卡用缝隙竖箭头）；画不了的箭头降级 ↩ 文字行。
 *   codewalk  代码块紧跟标题；"运行输出"文本转成代码样式的输出框；
 *             方框链排成紧凑步骤。
 *
 * 所有模板共用一个纵向排版引擎：
 *   - 每个 item 先按内宽 wrapText（wrapped），高度按 行数×字号×1.45 加内边距
 *     （略大于浏览器实际行高，宁多勿截断）。
 *   - 箭头只允许出现在两个"纵向相邻"元素的间隙里：起点 = 上一元素底边中点，
 *     终点 = 下一元素顶边中点，中间没有任何别的元素 → 永不穿框。
 *   - 无法画成相邻箭头的（回环、跨级、指向非框体）→ 变成 ↩ 注释行。
 *   - modelAsk 失败/不可用时退回本地启发式选模板，排版质量不变。
 */
import { wrapText, measureWidth } from "../shared.mjs";
import { modelAsk } from "../model.mjs";

/* ---------- 页面几何 ---------- */
const MARGIN = 12;
const LINE = 1.45; // 行高系数 ≥ 浏览器 normal 行高，防截断

const FS = {
  h1: 24,
  h2: 20,
  body: 16,
  list: 15.5,
  note: 14,
  box: 15,
  code: 12.5,
  anno: 13,
};

const ARROW_GAP = 36; // 有箭头的两元素之间留出的缝隙（放箭头+标签）

/* ---------- 单元（待放置的元素） ---------- */
function bulletLines(text, w, fs) {
  const out = [];
  for (const raw of (text || "").split("\n")) {
    const ls = wrapText(raw, Math.max(w - 14, 40), fs, false);
    ls.forEach((l, i) => out.push(i === 0 ? `• ${l}` : `  ${l}`));
  }
  return out;
}

/**
 * 计算一个元素的换行与高度。
 * kind 决定内边距与高度附加：box/note 有 border+padding，code 有 padding。
 * mono=false 用于"看起来是代码但按普通字宽测量"的输出框（CJK 等宽字体会更宽，
 * 按普通宽度算保险）。
 */
function mkUnit(item, { x, w, fs, gap = 16, kind = "text", mono, restype }) {
  const innerPad =
    kind === "box" ? 16 : kind === "note" ? 19 : kind === "code" ? 20 : 6;
  const inner = Math.max(w - innerPad, 30);
  const monoFlag = kind === "code" ? mono !== false : false;
  let lines;
  if (kind === "list") {
    lines = bulletLines(item.text || "", inner, fs);
  } else {
    lines = wrapText(item.text || "", inner, fs, monoFlag);
  }
  const extra =
    kind === "box" || kind === "note" ? 16 : kind === "code" ? 14 : 4;
  return {
    item,
    restype,
    x,
    w,
    fs,
    gap,
    h: lines.length * fs * LINE + extra,
    wrapped: lines.join("\n"),
  };
}

/** 非方框元素在正文流里的默认样式（各模板复用） */
function flowUnit(it, pageW, opts = {}) {
  const W = pageW - MARGIN * 2;
  switch (it.type) {
    case "heading":
      return mkUnit(it, {
        x: MARGIN,
        w: W,
        fs: (it.props?.level ?? 1) === 1 ? FS.h1 : FS.h2,
        gap: opts.gap ?? 22,
        kind: "text",
      });
    case "note":
      return mkUnit(it, {
        x: MARGIN + 18,
        w: W - 18,
        fs: FS.note,
        gap: opts.gap ?? 16,
        kind: "note",
      });
    case "code":
      return mkUnit(it, {
        x: MARGIN,
        w: W,
        fs: FS.code,
        gap: opts.gap ?? 18,
        kind: "code",
        mono: true,
      });
    case "list":
      return mkUnit(it, { x: MARGIN, w: W, fs: FS.list, gap: opts.gap ?? 18, kind: "list" });
    default:
      return mkUnit(it, { x: MARGIN, w: W, fs: FS.body, gap: opts.gap ?? 16, kind: "text" });
  }
}

/** ↩ 注释行：替代画不出来的回环/跨级箭头 */
function annoUnit(a, byId, pageW) {
  const to = byId.get(a.props?.to);
  const target = to ? (to.text || "").split("\n")[0].trim() : a.props?.to || "";
  const s = `↩ ${a.props?.label || "回到"}${target ? ` → 回到「${target}」` : ""}`;
  const fs = FS.anno;
  const w = pageW - (MARGIN + 10) * 2;
  const lines = wrapText(s, Math.max(w - 6, 40), fs, false);
  return {
    item: { id: `anno-${a.id}`, type: "text", text: s },
    x: MARGIN + 10,
    w,
    fs,
    gap: 6,
    h: lines.length * fs * LINE + 2,
    wrapped: lines.join("\n"),
  };
}

/* ---------- 箭头链排序（process / codewalk 的步骤顺序） ---------- */
function chainOrder(boxes, arrows) {
  const ids = new Set(boxes.map((b) => b.id));
  const next = new Map();
  const hasIn = new Set();
  for (const a of arrows) {
    const f = a.props?.from;
    const t = a.props?.to;
    if (ids.has(f) && ids.has(t) && f !== t && !next.has(f)) {
      next.set(f, t);
      hasIn.add(t);
    }
  }
  const byId = new Map(boxes.map((b) => [b.id, b]));
  const ordered = [];
  const seen = new Set();
  const visit = (id) => {
    if (seen.has(id) || !byId.has(id)) return;
    seen.add(id);
    ordered.push(byId.get(id));
    if (next.has(id)) visit(next.get(id));
  };
  for (const b of boxes) if (!hasIn.has(b.id)) visit(b.id);
  for (const b of boxes) visit(b.id);
  return { ordered, next };
}

/**
 * 步骤链的箭头分派：
 *  - to 正好是 from 的下一步 → 画在缝隙里的真箭头（gapArrows）
 *  - 否则（回环/跨级）→ ↩ 注释行，插在源步骤之后；
 *    若正好挡住一对真箭头，则挪到那对之后。
 */
function planStepArrows(arrows, ordered, pageW, byId) {
  const idx = new Map(ordered.map((b, i) => [b.id, i]));
  const gapArrows = [];
  const annos = [];
  for (const a of arrows) {
    const f = a.props?.from;
    const t = a.props?.to;
    const fi = idx.get(f);
    const ti = idx.get(t);
    if (fi == null || ti == null) continue; // 指向非方框的箭头：丢
    if (ti === fi + 1) {
      gapArrows.push({ a, from: f, to: t });
    } else {
      let after = fi;
      // 若 fi→fi+1 有真箭头，注释行插在 fi+1 之后，别挡住箭头
      if (arrows.some((x) => idx.get(x.props?.from) === fi && idx.get(x.props?.to) === fi + 1)) {
        after = fi + 1;
      }
      annos.push({ unit: annoUnit(a, byId, pageW), after });
    }
  }
  return { gapArrows, annos };
}

/** 步骤链 → 单元序列（方框卡 + ↩ 注释行） */
function stepUnits(boxes, arrows, pageW, style) {
  const byId = new Map(boxes.map((b) => [b.id, b]));
  const { ordered } = chainOrder(boxes, arrows);
  const { gapArrows, annos } = planStepArrows(arrows, ordered, pageW, byId);
  const buckets = ordered.map((b, i) => [
    mkUnit(b, { x: style.x, w: style.w, fs: FS.box, gap: i === 0 ? style.firstGap : style.gap, kind: "box" }),
  ]);
  for (const an of annos) {
    if (an.after >= 0 && an.after < buckets.length) buckets[an.after].push(an.unit);
    else buckets[buckets.length - 1]?.push(an.unit);
  }
  // 有真箭头进入的步骤，前置缝隙加大
  for (const g of gapArrows) {
    const i = ordered.findIndex((b) => b.id === g.to);
    if (i > 0) buckets[i][0].gap = ARROW_GAP;
  }
  return { units: buckets.flat(), gapArrows };
}

/* ---------- 四个模板 ---------- */

function buildProcess(items, pageW) {
  const W = pageW - MARGIN * 2;
  const solids = items.filter((i) => i.type !== "arrow");
  const arrows = items.filter((i) => i.type === "arrow");
  const boxes = solids.filter((i) => i.type === "box");
  const firstBox = solids.findIndex((i) => i.type === "box");
  const pre = firstBox === -1 ? solids : solids.slice(0, firstBox);
  const post = firstBox === -1 ? [] : solids.slice(firstBox).filter((i) => i.type !== "box");
  const steps = stepUnits(boxes, arrows, pageW, {
    x: MARGIN + 18,
    w: W - 36,
    gap: 18,
    firstGap: 22,
  });
  const units = [
    ...pre.map((it) => flowUnit(it, pageW)),
    ...steps.units,
    ...post.map((it) => flowUnit(it, pageW, { gap: 18 })),
  ];
  return { units, gapArrows: steps.gapArrows };
}

function buildArticle(items, pageW) {
  const W = pageW - MARGIN * 2;
  const solids = items.filter((i) => i.type !== "arrow");
  const arrows = items.filter((i) => i.type === "arrow");
  const units = solids.map((it, i) => {
    if (it.type === "box") {
      return mkUnit(it, { x: MARGIN + 14, w: W - 14, fs: FS.box, gap: 18, kind: "box" });
    }
    return flowUnit(it, pageW, { gap: 18 });
  });
  return flowArrows(units, solids, arrows, pageW);
}

/**
 * brainstorm 的两列蛇形卡片网格。
 * 卡片沿箭头链蛇形排布（行内左→右，下一行右→左），于是相邻链步要么同行
 * （横向箭头，label 由渲染器画在横线上方，不压线）要么同列下一行（缝隙
 * 竖箭头）。画不出来的（回环/跨级/斜跳）降级 ↩ 文字行，插在网格之后。
 */
function gridBlock(boxes, arrows, pageW) {
  const colW = Math.min(150, Math.floor((pageW - MARGIN * 2 - 24) / 2));
  const gapX = Math.max(pageW - MARGIN * 2 - colW * 2, 16);
  const gapY = ARROW_GAP;
  const { ordered } = chainOrder(boxes, arrows);
  const posOf = (i) => {
    const row = Math.floor(i / 2);
    const col = row % 2 === 0 ? i % 2 : 1 - (i % 2);
    return { row, col };
  };
  const card = new Map();
  for (const b of ordered) {
    card.set(b.id, mkUnit(b, { x: 0, w: colW, fs: FS.box, gap: 0, kind: "box" }));
  }
  const pos = new Map(ordered.map((b, i) => [b.id, posOf(i)]));
  const maxRow = Math.max(0, ...[...pos.values()].map((p) => p.row));
  const rowH = new Array(maxRow + 1).fill(0);
  for (const b of ordered) {
    const p = pos.get(b.id);
    rowH[p.row] = Math.max(rowH[p.row], card.get(b.id).h);
  }
  const rowTop = [];
  let yy = 0;
  for (let r = 0; r <= maxRow; r++) {
    rowTop.push(yy);
    yy += rowH[r] + (r < maxRow ? gapY : 0);
  }
  const items = [];
  const byId = new Map();
  for (const b of ordered) {
    const p = pos.get(b.id);
    const u = card.get(b.id);
    const x = MARGIN + p.col * (colW + gapX);
    const yv = rowTop[p.row];
    items.push({ item: b, x, y: yv, w: colW, h: u.h, wrapped: u.wrapped, fs: u.fs });
    byId.set(b.id, { x, y: yv, w: colW, h: u.h });
  }
  const idx = new Map(ordered.map((b, i) => [b.id, i]));
  const blockArrows = [];
  const annos = [];
  for (const a of arrows) {
    const fi = idx.get(a.props?.from);
    const ti = idx.get(a.props?.to);
    if (fi == null || ti == null) continue;
    const A = byId.get(a.props.from);
    const B = byId.get(a.props.to);
    const pa = pos.get(a.props.from);
    const pb = pos.get(a.props.to);
    if (ti === fi + 1 && pa.row === pb.row) {
      // 同行相邻：横向箭头（蛇形行可能向左）
      const yTop = Math.max(A.y, B.y);
      const yBot = Math.min(A.y + A.h, B.y + B.h);
      const cy = yTop < yBot ? (yTop + yBot) / 2 : A.y + A.h / 2;
      const startX = pa.col < pb.col ? A.x + A.w : A.x;
      const endX = pa.col < pb.col ? B.x : B.x + B.w;
      blockArrows.push({
        ...a,
        x: startX,
        y: cy,
        w: Math.abs(endX - startX),
        h: 0,
        points: [[0, 0], [endX - startX, 0]],
      });
    } else if (ti === fi + 1 && pb.row === pa.row + 1 && pb.col === pa.col) {
      // 同列下一行：缝隙竖箭头
      const dy = B.y - (A.y + A.h);
      if (dy > 4) {
        blockArrows.push({
          ...a,
          x: A.x + A.w / 2,
          y: A.y + A.h,
          w: 0,
          h: dy,
          points: [[0, 0], [0, dy]],
        });
      }
    } else {
      annos.push(a);
    }
  }
  return { block: true, gap: 22, h: yy, items, arrows: blockArrows, annos };
}

function buildBrainstorm(items, pageW) {
  const solids = items.filter((i) => i.type !== "arrow");
  const arrows = items.filter((i) => i.type === "arrow");
  const boxes = solids.filter((i) => i.type === "box");
  const firstBox = solids.findIndex((i) => i.type === "box");
  const pre = firstBox === -1 ? solids : solids.slice(0, firstBox);
  const post = firstBox === -1 ? [] : solids.slice(firstBox).filter((i) => i.type !== "box");
  const units = pre.map((it) => flowUnit(it, pageW));
  if (boxes.length) {
    const g = gridBlock(boxes, arrows, pageW);
    units.push(g);
    const byId = new Map(solids.map((s) => [s.id, s]));
    for (const a of g.annos) {
      const u = annoUnit(a, byId, pageW);
      u.gap = 14;
      units.push(u);
    }
  }
  units.push(...post.map((it) => flowUnit(it, pageW, { gap: 20 })));
  return { units, gapArrows: [] };
}

function buildCodewalk(items, pageW) {
  const W = pageW - MARGIN * 2;
  const solids = items.filter((i) => i.type !== "arrow");
  const arrows = items.filter((i) => i.type === "arrow");
  const isOut = (t) => /^(运行)?输出|output/i.test((t || "").trim());
  const heads = solids.filter((i) => i.type === "heading");
  const codes = solids.filter((i) => i.type === "code");
  const outs = solids.filter((i) => i.type === "text" && isOut(i.text));
  const texts = solids.filter((i) => i.type === "text" && !isOut(i.text));
  const lists = solids.filter((i) => i.type === "list");
  const notes = solids.filter((i) => i.type === "note");
  const boxes = solids.filter((i) => i.type === "box");

  const steps = stepUnits(boxes, arrows, pageW, {
    x: Math.round((pageW - 240) / 2),
    w: 240,
    gap: 18,
    firstGap: 24,
  });

  const units = [
    ...heads.map((it) => flowUnit(it, pageW)),
    ...codes.map((it) => flowUnit(it, pageW)),
    ...texts.map((it) => flowUnit(it, pageW, { gap: 18 })),
    ...steps.units,
    // "运行输出" → 代码样式输出框（按普通字宽换行，CJK 等宽更宽不吃亏）
    ...outs.map((it) =>
      mkUnit(it, { x: MARGIN, w: W, fs: FS.code, gap: 22, kind: "code", mono: false, restype: "code" }),
    ),
    ...lists.map((it) => flowUnit(it, pageW, { gap: 22 })),
    ...notes.map((it) => flowUnit(it, pageW, { gap: 18 })),
  ];
  return { units, gapArrows: steps.gapArrows };
}

/** 正文流模板（article/brainstorm）的箭头分派：相邻→缝隙箭头；否则 ↩ 行 */
function flowArrows(units, solids, arrows, pageW) {
  const pos = new Map(solids.map((s, i) => [s.id, i]));
  const byId = new Map(solids.map((s) => [s.id, s]));
  const gapArrows = [];
  const annos = [];
  for (const a of arrows) {
    const f = pos.get(a.props?.from);
    const t = pos.get(a.props?.to);
    if (f == null || t == null) continue;
    if (t === f + 1) {
      gapArrows.push({ a, from: a.props.from, to: a.props.to, at: f });
    } else {
      annos.push({ unit: annoUnit(a, byId, pageW), after: f });
    }
  }
  for (const g of gapArrows) {
    const u = units[g.at + 1];
    if (u) u.gap = ARROW_GAP;
  }
  // 注释行插在源元素之后；若正好挡住一对缝隙箭头，插到那对之后；再不行就丢
  for (const an of [...annos].sort((x, y) => y.after - x.after)) {
    const blocksArrow = gapArrows.some((g) => g.at === an.after);
    let at = an.after + 1;
    if (blocksArrow) at = an.after + 2;
    if (at <= units.length && !gapArrows.some((g) => g.at === at - 1)) {
      units.splice(at, 0, an.unit);
    }
  }
  return { units, gapArrows };
}

/* ---------- 放置引擎 ---------- */
function place(units, gapArrows) {
  const out = [];
  let y = 8;
  let first = true;
  const byId = new Map();
  for (const u of units) {
    if (first) {
      first = false;
    } else {
      y += u.gap ?? 14;
    }
    if (u.block) {
      // 预排好相对坐标的块（如 brainstorm 卡片网格）：整体平移到当前 y
      for (const bi of u.items) {
        const it = { ...bi.item };
        if (bi.restype) it.type = bi.restype;
        it.x = bi.x;
        it.y = bi.y + y;
        it.w = bi.w;
        it.h = bi.h;
        it.wrapped = bi.wrapped;
        it.fontSize = bi.fs;
        out.push(it);
        byId.set(bi.item.id, it);
      }
      for (const ga of u.arrows || []) {
        out.push({ ...ga, y: ga.y + y, points: ga.points });
      }
      y += u.h;
      continue;
    }
    const it = { ...u.item };
    if (u.restype) it.type = u.restype;
    it.x = u.x;
    it.y = y;
    it.w = u.w;
    it.h = u.h;
    it.wrapped = u.wrapped;
    it.fontSize = u.fs;
    out.push(it);
    byId.set(u.item.id, it);
    y += u.h;
  }
  const arrowsOut = [];
  for (const g of gapArrows) {
    const A = byId.get(g.from);
    const B = byId.get(g.to);
    if (!A || !B) continue;
    const y1 = A.y + A.h;
    const y2 = B.y;
    if (y2 <= y1 + 4) continue; // 缝隙太小画不下，宁可丢箭头也不穿框
    const left = Math.max(A.x, B.x);
    const right = Math.min(A.x + A.w, B.x + B.w);
    const cx = left < right ? (left + right) / 2 : A.x + A.w / 2;
    arrowsOut.push({
      ...g.a,
      x: cx,
      y: y1,
      w: 0,
      h: y2 - y1,
      points: [[0, 0], [0, y2 - y1]],
    });
  }
  return [...out, ...arrowsOut];
}

/* ---------- 模板选择：先问 DeepSeek，失败退回启发式 ---------- */
function buildPrompt(items) {
  const solids = items.filter((i) => i.type !== "arrow");
  const arrows = items.filter((i) => i.type === "arrow");
  const count = {};
  for (const s of solids) count[s.type] = (count[s.type] || 0) + 1;
  const parts = [`条目：${Object.entries(count).map(([k, v]) => `${k}×${v}`).join("，")}`];
  const h = solids.find((i) => i.type === "heading");
  if (h) parts.push(`标题：${h.text}`);
  const boxes = solids.filter((i) => i.type === "box");
  if (boxes.length) {
    parts.push(`方框：\n${boxes.map((b) => "· " + (b.text || "").split("\n")[0]).join("\n")}`);
  }
  if (arrows.length) {
    parts.push(
      `箭头：${arrows
        .map((a) => `${a.props?.from}→${a.props?.to}${a.props?.label ? `[${a.props.label}]` : ""}`)
        .join("，")}`,
    );
  }
  return [
    "为 375px 手机白板选一个整板排版模板。",
    parts.join("\n"),
    "候选：",
    "process=编号步骤/流程链（方框被箭头串成先后顺序，可能有回环）",
    "article=文章式（以文字段落为主，方框很少）",
    "brainstorm=并列分组卡片（方框是并列的想法分组，箭头是弱关联）",
    "codewalk=代码讲解（有代码块和运行输出）",
    "只输出一个单词。",
  ].join("\n");
}

function hash(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

function heuristic(items) {
  const solids = items.filter((i) => i.type !== "arrow");
  const arrows = items.filter((i) => i.type === "arrow");
  if (solids.some((i) => i.type === "code")) return "codewalk";
  const boxes = solids.filter((i) => i.type === "box");
  const boxArrows = arrows.filter(
    (a) => boxes.some((b) => b.id === a.props?.from) && boxes.some((b) => b.id === a.props?.to),
  );
  const numbered = boxes.filter((b) => /^\s*\d/.test(b.text || "")).length;
  if (boxes.length >= 3 && (numbered >= 2 || boxArrows.length >= boxes.length)) return "process";
  if (boxes.length >= 2) return "brainstorm";
  return "article";
}

async function pickTemplate(items) {
  const prompt = buildPrompt(items);
  let ans = "";
  try {
    ans = await modelAsk(prompt, `s2-tpl-v1-${hash(prompt)}`);
  } catch {
    ans = "";
  }
  const m = (ans || "").toLowerCase().match(/process|article|brainstorm|codewalk/);
  return m ? m[0] : heuristic(items);
}

/* ---------- 入口 ---------- */
export async function run(items, ctx) {
  const pageW = ctx?.width ?? 375;
  const solids = items.filter((i) => i.type !== "arrow");
  if (!solids.length) return { kind: "canvas", items: [] };
  const tpl = await pickTemplate(items);
  const builder =
    { process: buildProcess, article: buildArticle, brainstorm: buildBrainstorm, codewalk: buildCodewalk }[tpl] ||
    buildArticle;
  let built;
  try {
    built = builder(items, pageW);
  } catch {
    // 模板构建意外失败：退化为朴素纵向堆叠（箭头仍然只在缝隙里）
    const W = pageW - MARGIN * 2;
    built = {
      units: solids.map((it) => flowUnit(it, pageW)),
      gapArrows: [],
    };
    void W;
  }
  return { kind: "canvas", items: place(built.units, built.gapArrows) };
}
