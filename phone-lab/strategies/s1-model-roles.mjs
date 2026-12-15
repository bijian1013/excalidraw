/**
 * S1 — DeepSeek 判断角色 → 按角色定规则（代替 Jev roles 的方案）
 *
 * 你（会话 S1）只许修改这个文件。接口约定（所有策略一致）：
 *   export async function run(items, ctx) → { kind: "canvas", items }
 *     ctx = { width: 375, boardId, boardTitle }
 *   返回的 items：非箭头条目必须有 x/y/w/h/wrapped/fontSize；
 *   箭头必须有 x/y/points([[dx,dy],...])，label 放 props.label。
 *   wrapped 是预先按宽度换好行的文本（用 wrapText）。
 *
 * 实现（v1 规则集）：
 *   1. classify()：一次 modelAsk 问整块板的每个条目 role + importance
 *      （role ∈ title/intro/body/step/parallel/code/output/supplement，
 *       imp 1-5；答案按 boardId 缓存在 plan-cache.json）。无 key / 解析
 *      失败时逐条退回启发式（编号→step、箭头标签含"组合"→parallel、
 *      note→supplement、含"输出"→output……）。
 *   2. 分区：主区按原文顺序排 title/intro/body/code/output/list；
 *      step 框合成一个"步骤流"组，parallel 框合成"两列网格"组；
 *      supplement 及 imp≤2 的 body 缩到底部脚注区（13px 小字）。
 *   3. 步骤流：全宽卡片（留右侧 6px），无编号的自动加 ①②③；
 *      相邻前向箭头 → 卡片间 30px 竖直短箭头（label 在 props.label）；
 *      回环/跨步箭头 → 不画线，改为缩进的文字行
 *      "↩ {label}：回到第 N 步（小标题）"。
 *   4. 并列网格：两列，奇数个时最后一个跨全宽；并列框之间的箭头
 *      → 网格下方一行 "⇄ {label}" 说明。
 *   5. output 角色（运行输出）→ 复用 code 渲染（深色等宽块），
 *      按【非 mono】字宽 wrap（CJK 在等宽字体里是全角，按 mono 量
 *      会低估宽度导致浏览器多换行而叠字）。
 *
 * v2 调整（看截图后）：步骤卡与正文同宽（去掉右留白）；卡间距 30→34
 * 给 11px 线上标签多点空隙；⇄ 说明 12→13px；高重要度（≥4）的补充
 * 不缩底、留在原位；启发式补充 borrowed S3#1（list 条目"："前缀与
 * 框子行对应 → 框是分组 → parallel）。
 *
 * v3 调整：①步骤排序——多数框自带编号时直接按编号排（前向链不完整
 * 或有回环时最稳）；②borrowed S3#2——步骤链上提到它解释的代码块
 * 之前当"流程预览"（先给骨架再看代码）；③borrowed S2#2——并列
 * 网格同行相邻框之间画真实水平短箭头（渲染器把 props.label 画在
 * 线中点上方 4px，横线不压字；列缝加宽到 44px 容纳 11px 标签），
 * 跨行箭头仍转 "⇄ label" 说明行。
 */
import { wrapText, measureWidth } from "../shared.mjs";
import { modelAsk, parseJsonLoose } from "../model.mjs";

const M = 10; // 左右页边距
const STEP_GAP = 34; // 步骤卡片间距（放下带标签的连接箭头）
const GRID_GAP = 44; // 并列网格列间距（容纳水平箭头及其 11px 标签）
const KNOWN_ROLES = ["title", "intro", "body", "step", "parallel", "code", "output", "supplement"];
const CIRCLED = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩"];
const HEUR_IMP = { title: 5, intro: 4, body: 3, step: 4, parallel: 3, code: 5, output: 4, supplement: 2, list: 3 };

const clip = (s, n) => (s.length > n ? s.slice(0, n) + "…" : s);
const firstLine = (s) => String(s || "").split("\n")[0] || "";

/** 无模型/模型漏答时的逐条启发式。 */
function heuristicRole(it, ctx, arrows, solids) {
  const t = it.text || "";
  switch (it.type) {
    case "heading":
      return "title";
    case "code":
      return "code";
    case "note":
      return "supplement";
    case "list":
      return "list";
    case "text":
      if (/输出|运行结果|返回值|stdout|log/i.test(t)) return "output";
      if (/^(提示|注[:：]|备注|注意|参见|小贴士)/.test(t)) return "supplement";
      return "body";
    case "box": {
      if (/^\s*\d/.test(t)) return "step";
      // borrowed S3#1：list 条目 "：" 前缀能对上框的子行 → 框是分组标题 → 并列
      const listPrefixes = new Set();
      for (const s of solids) {
        if (s.type !== "list") continue;
        for (const line of String(s.text || "").split("\n")) {
          const m = line.match(/^([^：:]{1,14})[：:]/);
          if (m) listPrefixes.add(m[1].trim());
        }
      }
      if (listPrefixes.size > 0) {
        const sublines = t.split("\n").slice(1).map((l) => l.trim());
        if (sublines.some((l) => listPrefixes.has(l))) return "parallel";
      }
      const labels = arrows.map((a) => a.props?.label || "").join(" ");
      if (/组合|搭配|相关|备选|关联/.test(labels)) return "parallel";
      if (/风暴|brainstorm|想法|点子/i.test(String(ctx.boardTitle ?? "") + String(ctx.boardId ?? "")))
        return "parallel";
      const touching = arrows.some((a) => a.props?.from === it.id || a.props?.to === it.id);
      return touching ? "step" : "parallel";
    }
  }
  return "body";
}

/** 整板一次问模型：每个条目的 role + importance。带缓存，失败退启发式。 */
async function classify(items, ctx) {
  const solids = items.filter((i) => i.type !== "arrow");
  const arrows = items.filter((i) => i.type === "arrow");
  const info = new Map();
  try {
    const prompt = [
      `你是手机白板排版判断器。白板标题：「${ctx.boardTitle ?? ctx.boardId ?? ""}」`,
      ``,
      `条目（格式：id [类型] 文本，⏎ 表示原文换行）：`,
      ...solids.map((i) => `- ${i.id} [${i.type}] ${clip(String(i.text || "").replace(/\n/g, " ⏎ "), 80)}`),
      ``,
      `箭头（含义：from → to，标签）：`,
      ...(arrows.length
        ? arrows.map((a) => `- ${a.id}：${a.props?.from} → ${a.props?.to}${a.props?.label ? `，「${a.props.label}」` : ""}`)
        : ["（无）"]),
      ``,
      `给每个条目（箭头除外）判断：`,
      `role 只能取：title=大标题；intro=开篇导语；body=正文解释；step=流程先后步骤（被箭头按顺序串联，标签如"产出/进入/完成后"）；parallel=并列分支（头脑风暴思路、可选项，箭头只表"可组合/相关"，无先后）；code=代码；output=程序运行输出；supplement=补充提示/脚注`,
      `importance=1-5 整数（手机小屏上的阅读重要性，5=必读）`,
      ``,
      `只输出 JSON 数组：[{"id":"h1","role":"title","importance":5},...]`,
    ].join("\n");
    const ans = await modelAsk(prompt, `S1:roles:${ctx.boardId}:v1`);
    const parsed = parseJsonLoose(ans);
    if (Array.isArray(parsed)) {
      for (const r of parsed) {
        if (!r || typeof r.id !== "string") continue;
        const role = KNOWN_ROLES.includes(String(r.role ?? "").toLowerCase()) ? String(r.role).toLowerCase() : "";
        const raw = Math.round(Number(r.importance));
        const imp = Number.isFinite(raw) && raw >= 1 && raw <= 5 ? raw : 0;
        info.set(r.id, { role, imp });
      }
    }
  } catch {
    /* 网络/解析失败 → 全部走启发式 */
  }
  for (const it of solids) {
    if (!info.has(it.id)) info.set(it.id, { role: "", imp: 0 });
    const e = info.get(it.id);
    if (!e.role) e.role = heuristicRole(it, ctx, arrows, solids);
    if (!e.imp) e.imp = HEUR_IMP[e.role] ?? 3;
  }
  return info;
}

/** 步骤顺序：多数框自带编号 → 按编号排；否则从"无入边"的框沿前向箭头串。 */
function chainOrder(steps, arrows) {
  const num = (s) => Number(String(s.text || "").match(/^\s*(\d+)/)?.[1] ?? NaN);
  const numbered = steps.filter((s) => Number.isFinite(num(s)));
  if (numbered.length >= 2) {
    const idx = new Map(steps.map((s, i) => [s, i]));
    return [...steps].sort((a, b) => {
      const na = Number.isFinite(num(a)) ? num(a) : 1e9;
      const nb = Number.isFinite(num(b)) ? num(b) : 1e9;
      return na - nb || idx.get(a) - idx.get(b);
    });
  }
  const ids = new Set(steps.map((s) => s.id));
  const links = arrows.filter((a) => ids.has(a.props?.from) && ids.has(a.props?.to));
  const incoming = new Set(links.map((a) => a.props.to));
  const byId = new Map(steps.map((s) => [s.id, s]));
  const order = [];
  const used = new Set();
  const walk = (start) => {
    let cur = start;
    while (cur && !used.has(cur.id)) {
      used.add(cur.id);
      order.push(cur);
      const nextId = links.find((a) => a.props.from === cur.id && !used.has(a.props.to))?.props.to;
      cur = nextId ? byId.get(nextId) : null;
    }
  };
  for (const s of steps) if (!incoming.has(s.id)) walk(s);
  for (const s of steps) if (!used.has(s.id)) walk(s);
  return order;
}

export async function run(items, ctx) {
  const W = Math.max(320, ctx.width ?? 375);
  const CW = W - 2 * M; // 355
  const STEP_W = CW; // v2：与正文同宽，版心右缘对齐
  const solids = items.filter((i) => i.type !== "arrow");
  const arrows = items.filter((i) => i.type === "arrow");
  const info = await classify(items, ctx);

  const out = [];
  let y = 12;
  const emit = (o) => {
    out.push(o);
    return o;
  };

  // ---------- 分区 ----------
  const seq = [];
  const steps = [];
  const parallels = [];
  const foot = [];
  for (const it of solids) {
    const e = info.get(it.id) ?? { role: "body", imp: 3 };
    let role = e.role;
    if (it.type === "list") role = "list";
    if (role === "step" && it.type !== "box") role = "body";
    if (role === "parallel" && it.type !== "box" && it.type !== "note") role = "body";
    // 低重要度正文缩底；补充默认缩底，但模型说它重要（≥4）就留在原位
    if ((role === "supplement" && e.imp < 4) || (e.imp <= 2 && role === "body")) {
      foot.push({ it, role: "supplement" });
    } else if (role === "step") {
      steps.push(it);
      if (!seq.some((s) => s.group === "steps")) seq.push({ group: "steps" });
    } else if (role === "parallel") {
      parallels.push(it);
      if (!seq.some((s) => s.group === "parallel")) seq.push({ group: "parallel" });
    } else {
      seq.push({ it, role });
    }
  }

  // ---------- 通用块 ----------
  const renderBlock = (it, role) => {
    let fs = 16;
    let w = CW;
    let lines;
    let h;
    let gap = 14;
    let extra = {};
    if (role === "title") {
      fs = (it.props?.level ?? 1) === 1 ? 24 : 20;
      lines = wrapText(it.text || "", w - 26, fs);
      h = lines.length * fs * 1.5 + 6;
      gap = 12;
    } else if (role === "code") {
      fs = 13;
      lines = wrapText(it.text || "", w - 16, fs, true);
      h = lines.length * fs * 1.5 + 18;
    } else if (role === "output") {
      fs = 13;
      lines = wrapText(it.text || "", w - 26, fs);
      h = lines.length * fs * 1.5 + 18;
      extra = { type: "code" }; // 复用深色代码块样式标记"程序输出"
    } else if (role === "list") {
      fs = 15;
      lines = [];
      for (const raw of String(it.text || "").split("\n")) {
        const wl = wrapText(raw, w - 24, fs);
        wl.forEach((l, k) => lines.push(k === 0 ? `• ${l}` : `  ${l}`));
      }
      h = lines.length * fs * 1.5 + 6;
    } else if (it.type === "note") {
      fs = 14;
      lines = wrapText(it.text || "", w - 22, fs);
      h = Math.max(46, lines.length * fs * 1.5 + 16);
    } else if (it.type === "box") {
      fs = 16;
      lines = wrapText(it.text || "", w - 20, fs);
      h = Math.max(52, lines.length * fs * 1.5 + 14);
    } else {
      lines = wrapText(it.text || "", w - 12, fs);
      h = lines.length * fs * 1.5 + 6;
    }
    emit({ ...it, ...extra, x: M, y, w, h, wrapped: lines.join("\n"), fontSize: fs });
    y += h + gap;
  };

  // ---------- 步骤流 ----------
  const renderSteps = () => {
    const order = chainOrder(steps, arrows);
    const idxOf = new Map(order.map((s, i) => [s.id, i]));
    const fwd = [];
    const back = [];
    for (const a of arrows) {
      const i = idxOf.get(a.props?.from);
      const j = idxOf.get(a.props?.to);
      if (i === undefined || j === undefined || i === j) continue;
      (j > i ? fwd : back).push({ a, i, j });
    }
    const met = order.map((it, idx) => {
      let text = it.text || "";
      if (!/^\s*\d/.test(text)) text = `${CIRCLED[idx] ?? idx + 1} ${text}`;
      const fs = 16;
      const lines = wrapText(text, STEP_W - 20, fs);
      return { it, text, fs, lines, h: Math.max(56, lines.length * fs * 1.5 + 14), num: idx + 1 };
    });
    // 回环/跨步箭头 → 文字行（挂在起点那一步后面）
    const after = new Map();
    const addAfter = (i, entry) => {
      if (!after.has(i)) after.set(i, []);
      after.get(i).push(entry);
    };
    for (const { a, i, j } of back) {
      const label = String(a.props?.label || "").trim();
      const tTitle = firstLine(met[j].it.text).replace(/^\s*\d+\s*/, "");
      addAfter(i, {
        id: `s1-back-${a.id}`,
        line: `↩ ${label ? `${label}：` : ""}回到第 ${met[j].num} 步${tTitle ? `（${clip(tTitle, 12)}）` : ""}`,
      });
    }
    for (const { a, i, j } of fwd) {
      if (j === i + 1) continue; // 相邻的画短箭头
      const label = String(a.props?.label || "").trim();
      addAfter(i, {
        id: `s1-skip-${a.id}`,
        line: `→ ${label ? `${label}：` : ""}见第 ${met[j].num} 步`,
      });
    }
    for (let i = 0; i < met.length; i++) {
      const m = met[i];
      emit({ ...m.it, text: m.text, x: M, y, w: STEP_W, h: m.h, wrapped: m.lines.join("\n"), fontSize: m.fs });
      y += m.h;
      for (const entry of after.get(i) ?? []) {
        const fs = 13;
        const lines = wrapText(entry.line, STEP_W - 20, fs);
        const h = lines.length * fs * 1.5 + 4;
        emit({
          id: entry.id,
          type: "text",
          text: entry.line,
          x: M + 6,
          y: y + 2,
          w: STEP_W - 6,
          h,
          wrapped: lines.join("\n"),
          fontSize: fs,
        });
        y += h + 6;
      }
      if (i < met.length - 1) {
        const conn = fwd.find((c) => c.i === i && c.j === i + 1);
        const gap = conn ? STEP_GAP : 16;
        if (conn) {
          const cx = M + STEP_W / 2;
          out.push({ ...conn.a, x: cx, y, points: [[0, 0], [0, gap]] });
        }
        y += gap;
      }
    }
    y += 2;
  };

  // ---------- 并列两列网格 ----------
  const renderParallel = () => {
    const fs = 15;
    const colW = Math.floor((CW - GRID_GAP) / 2);
    const pos = new Map(); // id -> 几何信息（行/列/中点）
    let row = 0;
    for (let i = 0; i < parallels.length; i += 2) {
      const single = i + 1 >= parallels.length;
      const w = single ? CW : colW;
      const met = [parallels[i], ...(single ? [] : [parallels[i + 1]])].map((b) => {
        const lines = wrapText(b.text || "", w - 20, fs);
        return { b, lines, h: Math.max(52, lines.length * fs * 1.5 + 14) };
      });
      const rowH = Math.max(...met.map((m) => m.h));
      met.forEach((m, k) => {
        const x = M + k * (colW + GRID_GAP);
        emit({ ...m.b, x, y, w, h: rowH, wrapped: m.lines.join("\n"), fontSize: fs });
        pos.set(m.b.id, { x, w, midY: y + rowH / 2, col: k, row });
      });
      row++;
      y += rowH + 16;
    }
    // 并列框之间的箭头：同行相邻画水平短箭头（渲染器把 label 画在线中点
    // 上方 4px，横线不压字，borrowed S2#2）；跨行/标签过宽的转 ⇄ 说明行
    const wrapLabels = new Set();
    for (const a of arrows) {
      const from = pos.get(a.props?.from);
      const to = pos.get(a.props?.to);
      if (!from || !to) continue;
      const label = String(a.props?.label || "").trim();
      const sameRow = from.row === to.row && from.col !== to.col;
      if (sameRow && (!label || measureWidth(label, 11) <= GRID_GAP - 6)) {
        const startX = from.col < to.col ? from.x + from.w : from.x;
        const endX = to.col < from.col ? to.x + to.w : to.x;
        out.push({ ...a, x: startX, y: from.midY, points: [[0, 0], [endX - startX, 0]] });
      } else if (label) {
        wrapLabels.add(label);
      }
    }
    if (wrapLabels.size > 0) {
      const t = `⇄ ${[...wrapLabels].join("；")}`;
      const fs2 = 13;
      const lines = wrapText(t, CW - 8, fs2);
      emit({
        id: "s1-par-caption",
        type: "text",
        text: t,
        x: M,
        y: y - 8,
        w: CW,
        h: lines.length * fs2 * 1.5 + 4,
        wrapped: lines.join("\n"),
        fontSize: fs2,
      });
      y += lines.length * fs2 * 1.5 + 6;
    }
    y += 2;
  };

  // ---------- 组装 ----------
  // borrowed S3#2：步骤链上提到它解释的代码块之前当"流程预览"——先给骨架再看代码
  const stepSlot = seq.findIndex((s) => s.group === "steps");
  if (stepSlot > 0) {
    const codeSlot = seq.slice(0, stepSlot).findIndex((s) => s.it && s.role === "code");
    if (codeSlot !== -1) {
      const [grp] = seq.splice(stepSlot, 1);
      seq.splice(codeSlot, 0, grp);
    }
  }
  for (const slot of seq) {
    if (slot.group === "steps") {
      renderSteps();
      continue;
    }
    if (slot.group === "parallel") {
      renderParallel();
      continue;
    }
    renderBlock(slot.it, slot.role);
  }
  if (foot.length) {
    y += 6;
    for (const f of foot) {
      const fs = 13;
      const w = CW - 8;
      const lines = wrapText(f.it.text || "", w - 21, fs);
      const h = Math.max(40, lines.length * fs * 1.5 + 16);
      emit({ ...f.it, x: M + 4, y, w, h, wrapped: lines.join("\n"), fontSize: fs });
      y += h + 12;
    }
  }
  return { kind: "canvas", items: out };
}
