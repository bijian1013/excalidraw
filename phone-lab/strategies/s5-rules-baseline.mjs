/**
 * S5 — 纯规则基线（不调用任何模型）——对照组
 *
 * 接口：export async function run(items, ctx) → { kind: "canvas", items }，
 * ctx.width = 375。非箭头条目带 x/y/w/h/wrapped/fontSize；箭头带
 * x/y/points([[dx,dy],...])。只用 shared.mjs 的 wrapText/measureWidth。
 *
 * 规则集（纯代码，零模型调用）：
 *  R1 单列文档流：heading/text/list/code/note 按原顺序顺排，正文 ≥ 15px。
 *  R2 标题自适应：一级 26px 起按宽换行；若超过 3 行则降字号（26→23→20），
 *     "适度缩小 + 换行"，杜绝截断。
 *  R3 连续 box = 流程链：全宽纵排；相邻两步之间若有前向箭头，改画成
 *     "上一步底边中点 → 下一步顶边中点"的短竖线，独占 48px 间隙，
 *     天然不穿框；标签用 15px 文本放在箭头右侧（渲染器的箭头标签是
 *     11px 且压在线上，太小，故不走 props.label）。
 *  R4 回环 / 跨步箭头不画线（渲染器只连 points 首末两点的直线，
 *     折线绕行会被拉直穿框），转成"↩ <label> → 回到第 N 步"文字行，
 *     紧跟来源框下方；步骤号取框文本开头的数字，否则取链内序号。
 *  R5 便签缩进 + 限宽；代码 15px 等宽；列表 • 前缀按宽换行。
 *  R6 并列判别：链内框文本都没有数字前缀、相邻箭头标签全部相同、
 *     无回环 → 是并列项不是步骤，排两列网格（每列 ~157px）；
 *     同行相邻箭头画水平短线（37px 列缝里），换行箭头画"行底→下行顶"
 *     的斜线（锚在行边界上，永远走在行间隙里）；其余箭头退化为文字行。
 */
import { wrapText, measureWidth } from "../shared.mjs";

const MARGIN = 12;
const GAP = 14;            // 常规块间距
const GAP_AFTER_HEAD = 24; // 标题后额外呼吸
const GAP_CONN = 48;       // 流程步间隙（容纳竖向箭头 + 右侧标签）

export async function run(items, ctx) {
  const CW = ctx.width - MARGIN * 2;
  const out = [];

  const solids = items.filter((i) => i.type !== "arrow");
  const arrows = items.filter((i) => i.type === "arrow");
  const byId = new Map(solids.map((i) => [i.id, i]));

  // 把连续的 box 归成链（R3 / R6 的前提）
  const chains = [];
  let cur = null;
  for (const it of solids) {
    if (it.type === "box") {
      if (!cur) {
        cur = [];
        chains.push(cur);
      }
      cur.push(it);
    } else {
      cur = null;
    }
  }
  const chainOf = new Map();
  for (const ch of chains) for (const b of ch) chainOf.set(b.id, ch);
  const chainHead = new Set(chains.map((ch) => ch[0].id));

  const arrowsFrom = new Map(); // fromId -> [arrow]
  for (const a of arrows) {
    const f = a.props?.from;
    if (f) arrowsFrom.set(f, [...(arrowsFrom.get(f) ?? []), a]);
  }

  // 步骤号：框文本以数字开头就用它，否则用链内序号（R4 的"第 N 步"）
  const stepNo = (box) => {
    const m = String(box.text ?? "").match(/^\s*(\d+)\D/);
    return m ? Number(m[1]) : chainOf.get(box.id).indexOf(box) + 1;
  };

  // R6 并列判别：无数字前缀 + 相邻箭头标签全相同 + 无回环
  function isParallel(chain) {
    if (chain.length < 3) return false;
    if (chain.some((b) => /^\s*\d/.test(String(b.text ?? "")))) return false;
    const labels = [];
    let backward = false;
    let anyArrow = false;
    for (let i = 0; i + 1 < chain.length; i++) {
      for (const a of arrowsFrom.get(chain[i].id) ?? []) {
        const j = chain.indexOf(byId.get(a.props?.to));
        if (j === i) continue;
        anyArrow = true;
        if (j >= 0 && j < i) backward = true;
        if (j === i + 1) labels.push(String(a.props?.label ?? "").trim());
      }
    }
    if (backward) return false;
    if (!anyArrow) return true; // 无箭头的纯并列列表
    return labels.length > 0 && labels.every((l) => l === labels[0]);
  }

  let y = 16;

  // 回环/跨步箭头 → 文字行（R4）
  function emitLinkLine(a, toBox) {
    const label = String(a.props?.label ?? "").trim();
    let text;
    const m = /^\s*(\d+)\D/.exec(String(toBox.text ?? ""));
    if (m) {
      text = `↩ ${label ? label + " → " : ""}回到第 ${Number(m[1])} 步`;
    } else {
      const first = String(toBox.text ?? "").split("\n")[0] ?? "";
      text = `↩ ${label ? label + " → " : ""}${first.slice(0, 10)}`;
    }
    const fs = 15;
    const lines = wrapText(text, CW, fs);
    const h = lines.length * fs * 1.45 + 2;
    out.push({
      id: `lnk-${a.id}`,
      type: "text",
      text,
      x: MARGIN,
      y,
      w: CW,
      h,
      wrapped: lines.join("\n"),
      fontSize: fs,
    });
    y += h + 8;
  }

  // ---- R6：两列并列网格 ----
  function placeGrid(chain) {
    const COLS = 2;
    const colGap = 49; // 列缝：够放一条 15px 三字标签（在箭头上方）
    const colW = Math.floor((CW - colGap) / 2); // ~151
    const rowGap = 46;
    const rows = Math.ceil(chain.length / COLS);
    const colX = [MARGIN, MARGIN + colW + colGap];
    // 奇数个时最后一个跨全宽，避免右下留白
    const lastWide = chain.length % COLS === 1;
    const met = chain.map((b, i) => {
      const fs = 16;
      const wide = lastWide && i === chain.length - 1;
      const lines = wrapText(b.text ?? "", (wide ? CW : colW) - 12, fs);
      return { b, wide, lines, h: Math.max(lines.length * fs * 1.45 + 28, 54) };
    });
    const rowH = [];
    for (let r = 0; r < rows; r++) {
      rowH[r] = Math.max(...met.slice(r * COLS, r * COLS + COLS).map((m) => m.h), 54);
    }
    const rowTop = (r) => y + rowH.slice(0, r).reduce((s, h) => s + h + rowGap, 0);
    const pos = [];
    for (let i = 0; i < chain.length; i++) {
      const r = Math.floor(i / COLS);
      const c = i % COLS;
      const m = met[i];
      const w = m.wide ? CW : colW;
      const bx = m.wide ? MARGIN : colX[c];
      const by = rowTop(r) + (rowH[r] - m.h) / 2; // 行内垂直居中
      out.push({ ...m.b, x: bx, y: by, w, h: m.h, wrapped: m.lines.join("\n"), fontSize: 16 });
      pos[i] = { x: bx, y: by, w, cx: bx + w / 2, row: r, col: c };
    }
    y = rowTop(rows - 1) + rowH[rows - 1];

    const deferred = [];
    for (let i = 0; i < chain.length; i++) {
      for (const a of arrowsFrom.get(chain[i].id) ?? []) {
        const toBox = byId.get(a.props?.to);
        if (!toBox || a.props?.to === chain[i].id) continue;
        const j = chain.indexOf(toBox);
        if (j < 0) {
          deferred.push(a);
          continue;
        }
        const label = String(a.props?.label ?? "").trim();
        const p = pos[i];
        const q = pos[j];
        if (p.row === q.row && q.col === p.col + 1) {
          // 同行相邻 → 列缝里的水平短箭头 + 缝内箭头上方 15px 标签
          const cy = rowTop(p.row) + rowH[p.row] / 2;
          out.push({
            ...a,
            props: { ...a.props, label: undefined },
            x: p.x + p.w,
            y: cy,
            points: [[0, 0], [q.x - (p.x + p.w), 0]],
          });
          if (label) {
            const lfs = 15;
            const llines = wrapText(label, colGap, lfs);
            const lh = llines.length * lfs * 1.45;
            out.push({
              id: `lbl-${a.id}`,
              type: "text",
              text: label,
              x: p.x + p.w,
              y: cy - 6 - lh,
              w: colGap,
              h: lh,
              wrapped: llines.join("\n"),
              fontSize: lfs,
            });
          }
        } else if (q.row === p.row + 1 && q.col === p.col) {
          // 正下方 → 行间隙里的竖短箭头（同 R3），标签放线右侧
          const sx = p.cx;
          const sy = rowTop(p.row) + rowH[p.row];
          const ey = rowTop(q.row);
          out.push({
            ...a,
            props: { ...a.props, label: undefined },
            x: sx,
            y: sy,
            points: [[0, 0], [0, ey - sy]],
          });
          if (label) {
            const lfs = 15;
            const llines = wrapText(label, 150, lfs);
            const lh = llines.length * lfs * 1.45;
            out.push({
              id: `lbl-${a.id}`,
              type: "text",
              text: label,
              x: Math.min(sx + 14, ctx.width - 160),
              y: sy + (rowGap - lh) / 2,
              w: 150,
              h: lh,
              wrapped: llines.join("\n"),
              fontSize: lfs,
            });
          }
        } else if (q.row === p.row + 1) {
          // 换行 wrap → 锚在行边界的斜线，整段走在行间隙里，永不穿框
          const sx = p.cx;
          const sy = rowTop(p.row) + rowH[p.row];
          const ex = q.cx;
          const ey = rowTop(q.row);
          out.push({
            ...a,
            props: { ...a.props, label: undefined },
            x: sx,
            y: sy,
            points: [[0, 0], [ex - sx, ey - sy]],
          });
          if (label) {
            const lfs = 15;
            const llines = wrapText(label, 72, lfs);
            const lh = llines.length * lfs * 1.45;
            out.push({
              id: `lbl-${a.id}`,
              type: "text",
              text: label,
              x: Math.max(p.x + p.w - 72, sx + 2),
              y: sy + (rowGap - lh) / 2,
              w: 72,
              h: lh,
              wrapped: llines.join("\n"),
              fontSize: lfs,
            });
          }
        } else {
          deferred.push(a);
        }
      }
    }
    for (const a of deferred) emitLinkLine(a, byId.get(a.props?.to));
    y += GAP;
  }

  // ---- R3/R4：纵向流程链 ----
  function placeChain(chain) {
    if (isParallel(chain)) {
      placeGrid(chain);
      return;
    }
    for (let k = 0; k < chain.length; k++) {
      const b = chain[k];
      const fs = 16;
      const lines = wrapText(b.text ?? "", CW - 12, fs);
      const h = Math.max(lines.length * fs * 1.45 + 28, 54);
      out.push({ ...b, x: MARGIN, y, w: CW, h, wrapped: lines.join("\n"), fontSize: fs });
      y += h;

      // 相邻前向箭头 → 间隙里的短竖线 + 右侧 15px 标签（R3）
      const next = chain[k + 1];
      const conn = next
        ? (arrowsFrom.get(b.id) ?? []).find((a) => a.props?.to === next.id)
        : null;
      if (next) {
        if (conn) {
          const cx = MARGIN + CW / 2;
          out.push({
            ...conn,
            props: { ...conn.props, label: undefined },
            x: cx,
            y,
            points: [[0, 0], [0, GAP_CONN]],
          });
          const label = String(conn.props?.label ?? "").trim();
          if (label) {
            const lfs = 15;
            const llines = wrapText(label, 150, lfs);
            const lh = llines.length * lfs * 1.45;
            out.push({
              id: `lbl-${conn.id}`,
              type: "text",
              text: label,
              x: Math.min(cx + 14, ctx.width - 160),
              y: y + (GAP_CONN - lh) / 2,
              w: 150,
              h: lh,
              wrapped: llines.join("\n"),
              fontSize: lfs,
            });
          }
          y += GAP_CONN;
        } else {
          y += GAP;
        }
      }

      // 其余箭头（回环 / 跨步 / 指向链外）→ 文字行（R4）
      for (const a of arrowsFrom.get(b.id) ?? []) {
        if (a === conn || a.props?.to === b.id) continue;
        const toBox = byId.get(a.props?.to);
        if (!toBox) continue;
        const inChain = chainOf.get(toBox.id) === chain;
        if (!inChain) {
          const label = String(a.props?.label ?? "").trim();
          if (!label) continue; // 空标签指向链外：无信息，丢弃
          const fs = 15;
          const text = `→ ${label}`;
          const lines = wrapText(text, CW, fs);
          const h = lines.length * fs * 1.45 + 2;
          out.push({
            id: `lnk-${a.id}`,
            type: "text",
            text,
            x: MARGIN,
            y,
            w: CW,
            h,
            wrapped: lines.join("\n"),
            fontSize: fs,
          });
          y += h + 8;
          continue;
        }
        if (chain.indexOf(toBox) > k) {
          // 前向跨步
          const label = String(a.props?.label ?? "").trim();
          const fs = 15;
          const text = `→ ${label ? label + "，" : ""}跳到第 ${stepNo(toBox)} 步`;
          const lines = wrapText(text, CW, fs);
          const h = lines.length * fs * 1.45 + 2;
          out.push({
            id: `lnk-${a.id}`,
            type: "text",
            text,
            x: MARGIN,
            y,
            w: CW,
            h,
            wrapped: lines.join("\n"),
            fontSize: fs,
          });
          y += h + 8;
        } else {
          emitLinkLine(a, toBox);
        }
      }
    }
    y += GAP;
  }

  for (const it of solids) {
    if (it.type === "box") {
      if (chainHead.has(it.id)) placeChain(chainOf.get(it.id));
      continue; // 链内其余成员已在 placeChain 里放过
    }
    if (it.type === "heading") {
      const level = Math.min(Math.max(it.props?.level ?? 1, 1), 3);
      let fs = [26, 21, 18][level - 1];
      let lines = wrapText(it.text ?? "", CW, fs);
      while (lines.length > 3 && fs > 18) {
        fs -= 3; // R2 适度降字号
        lines = wrapText(it.text ?? "", CW, fs);
      }
      const h = lines.length * fs * 1.45 + 4;
      out.push({ ...it, x: MARGIN, y, w: CW, h, wrapped: lines.join("\n"), fontSize: fs });
      y += h + GAP_AFTER_HEAD;
    } else if (it.type === "list") {
      const fs = 16;
      const lines = [];
      for (const para of String(it.text ?? "").split("\n")) {
        wrapText(para, Math.max(CW - 18, 40), fs).forEach((l, i) =>
          lines.push(i === 0 ? `• ${l}` : `  ${l}`)
        );
      }
      const h = lines.length * fs * 1.45 + 2;
      out.push({ ...it, x: MARGIN, y, w: CW, h, wrapped: lines.join("\n"), fontSize: fs });
      y += h + GAP;
    } else if (it.type === "code") {
      const fs = 15;
      const lines = wrapText(it.text ?? "", CW - 16, fs, true);
      const h = lines.length * fs * 1.5 + 16;
      out.push({ ...it, x: MARGIN, y, w: CW, h, wrapped: lines.join("\n"), fontSize: fs });
      y += h + GAP;
    } else if (it.type === "note") {
      const fs = 15;
      const lines = wrapText(it.text ?? "", CW - 24 - 15, fs);
      const maxW = Math.max(80, ...lines.map((l) => measureWidth(l, fs)));
      const w = Math.min(maxW + 31, CW - 24);
      const h = lines.length * fs * 1.45 + 22;
      out.push({ ...it, x: MARGIN + 12, y, w, h, wrapped: lines.join("\n"), fontSize: fs });
      y += h + GAP;
    } else {
      const fs = 16;
      const lines = wrapText(it.text ?? "", CW, fs);
      const h = lines.length * fs * 1.45 + 2;
      out.push({ ...it, x: MARGIN, y, w: CW, h, wrapped: lines.join("\n"), fontSize: fs });
      y += h + GAP;
    }
  }

  return { kind: "canvas", items: out };
}
