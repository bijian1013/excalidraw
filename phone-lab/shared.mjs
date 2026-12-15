// worker/layout.ts
var LINE_HEIGHT = 1.4;
var HEADING_SIZES = [36, 28, 22];
var TEXT_SIZE = 20;
var NOTE_SIZE = 18;
var BOX_SIZE = 20;
var CODE_SIZE = 16;
var MARGIN_TOP = 80;
var MARGIN_LEFT = 100;
var BLOCK_GAP = 28;
var HEADING_EXTRA_GAP = 18;
var DOC_WRAP = 760;
var BOX_DOC_MAX = 460;
var NOTE_DOC_MAX = 380;
var GRID_COLS = 3;
var GRID_COL_W = 250;
var GRID_GAP = 36;
var FLOW_BOX_MAX = 340;
var FLOW_GAP = 72;
var FLOW_ROW_MAX = 1400;
var FLOW_ROW_GAP = 56;
function charWidth(ch, fontSize) {
  const code = ch.codePointAt(0) ?? 0;
  if (code > 11903)
    return fontSize;
  if (" .,:;!|ilI'`()[]".includes(ch))
    return 0.3 * fontSize;
  if ("fjtr".includes(ch))
    return 0.4 * fontSize;
  if ("mwMW".includes(ch))
    return 0.85 * fontSize;
  if (ch >= "A" && ch <= "Z")
    return 0.65 * fontSize;
  return 0.52 * fontSize;
}
function measureWidth(text, fontSize, mono = false) {
  let w = 0;
  for (const ch of text) {
    w += mono ? 0.6 * fontSize : charWidth(ch, fontSize);
  }
  return w * 1.08;
}
function wrapText(text, maxWidth, fontSize, mono = false) {
  const lines = [];
  for (const para of text.split("\n")) {
    if (measureWidth(para, fontSize, mono) <= maxWidth) {
      lines.push(para);
      continue;
    }
    let line = "";
    let lineW = 0;
    let lastSpace = -1;
    for (const ch of para) {
      const cw = mono ? 0.6 * fontSize : charWidth(ch, fontSize);
      if (ch === " ")
        lastSpace = line.length;
      if (lineW + cw > maxWidth && line.length > 0) {
        const endsInWordChar = /[A-Za-z0-9]/.test(line[line.length - 1] ?? "");
        if (lastSpace > 0 && endsInWordChar) {
          lines.push(line.slice(0, lastSpace));
          line = line.slice(lastSpace + 1);
        } else {
          lines.push(line);
          line = "";
        }
        lineW = 0;
        lastSpace = -1;
      }
      line += ch;
      lineW += cw;
    }
    if (line)
      lines.push(line);
  }
  return lines.length ? lines : [""];
}
function listLines(text, wrapW, fontSize) {
  const out = [];
  for (const raw of text.split("\n")) {
    const wrapped = wrapText(raw, Math.max(wrapW - 18, 40), fontSize);
    wrapped.forEach((line, i) => {
      out.push(i === 0 ? `\u2022 ${line}` : `  ${line}`);
    });
  }
  return out;
}
function layoutBlock(item, wrapW) {
  switch (item.type) {
    case "heading": {
      const level = Math.min(Math.max(item.props?.level ?? 1, 1), 3);
      const fontSize = HEADING_SIZES[level - 1];
      const lines = wrapText(item.text, wrapW, fontSize);
      return {
        fontSize,
        lines,
        w: Math.max(...lines.map((l) => measureWidth(l, fontSize)), 40),
        h: lines.length * fontSize * LINE_HEIGHT,
        mono: false,
        padX: 0,
        padY: 0
      };
    }
    case "text": {
      const fontSize = TEXT_SIZE;
      const lines = wrapText(item.text, wrapW, fontSize);
      return {
        fontSize,
        lines,
        w: Math.max(...lines.map((l) => measureWidth(l, fontSize)), 40),
        h: lines.length * fontSize * LINE_HEIGHT,
        mono: false,
        padX: 0,
        padY: 0
      };
    }
    case "list": {
      const fontSize = TEXT_SIZE;
      const lines = listLines(item.text, wrapW, fontSize);
      return {
        fontSize,
        lines,
        w: Math.max(...lines.map((l) => measureWidth(l, fontSize)), 40),
        h: lines.length * fontSize * LINE_HEIGHT,
        mono: false,
        padX: 0,
        padY: 0
      };
    }
    case "note": {
      const fontSize = NOTE_SIZE;
      const lines = wrapText(item.text, wrapW, fontSize);
      const padX = 18;
      const padY = 14;
      return {
        fontSize,
        lines,
        w: Math.min(
          Math.max(...lines.map((l) => measureWidth(l, fontSize)), 120) + padX * 2,
          NOTE_DOC_MAX
        ),
        h: lines.length * fontSize * 1.35 + padY * 2,
        mono: false,
        padX,
        padY
      };
    }
    case "box": {
      const fontSize = BOX_SIZE;
      const lines = wrapText(item.text, wrapW, fontSize);
      const padX = 20;
      const padY = 16;
      return {
        fontSize,
        lines,
        w: Math.min(
          Math.max(...lines.map((l) => measureWidth(l, fontSize)), 140) + padX * 2,
          BOX_DOC_MAX
        ),
        h: Math.max(lines.length * fontSize * 1.35 + padY * 2, 64),
        mono: false,
        padX,
        padY
      };
    }
    case "code": {
      const fontSize = CODE_SIZE;
      const lines = item.text.split("\n").map((l) => l.length > 110 ? l.slice(0, 110) : l);
      return {
        fontSize,
        lines,
        w: Math.min(
          Math.max(...lines.map((l) => measureWidth(l, fontSize, true)), 80),
          DOC_WRAP
        ),
        h: lines.length * fontSize * 1.35 + 8,
        mono: true,
        padX: 0,
        padY: 0
      };
    }
    default:
      return { fontSize: TEXT_SIZE, lines: [item.text], w: 0, h: 0, mono: false, padX: 0, padY: 0 };
  }
}
var setBlock = (item, m, x, y) => {
  item.x = x;
  item.y = y;
  item.w = m.w;
  item.h = m.h;
  item.wrapped = m.lines.join("\n");
  item.fontSize = m.fontSize;
};
function edgeAnchors(from, to) {
  const fc = { x: from.x + from.w / 2, y: from.y + from.h / 2 };
  const tc = { x: to.x + to.w / 2, y: to.y + to.h / 2 };
  const horizontalSlack = (from.w + to.w) / 4;
  if (tc.x - fc.x > horizontalSlack) {
    return { start: { x: from.x + from.w, y: fc.y }, end: { x: to.x, y: tc.y } };
  }
  if (fc.x - tc.x > horizontalSlack) {
    return { start: { x: from.x, y: fc.y }, end: { x: to.x + to.w, y: tc.y } };
  }
  if (tc.y >= fc.y) {
    return { start: { x: fc.x, y: from.y + from.h }, end: { x: tc.x, y: to.y } };
  }
  return { start: { x: fc.x, y: from.y }, end: { x: tc.x, y: to.y + to.h } };
}
function layoutBoard(items, mode) {
  const problems = [];
  const solid = items.filter((i) => i.type !== "arrow");
  const arrows = items.filter((i) => i.type === "arrow");
  const placed = /* @__PURE__ */ new Map();
  let y = MARGIN_TOP;
  const stackTop = () => {
    for (const item of solid) {
      if (item.type === "box" || item.type === "note")
        continue;
      const m = layoutBlock(item, DOC_WRAP);
      if (item.type === "heading" && y > MARGIN_TOP)
        y += HEADING_EXTRA_GAP;
      setBlock(item, m, MARGIN_LEFT, y);
      placed.set(item.id, item);
      y += m.h + BLOCK_GAP;
    }
    return y;
  };
  if (mode === "document") {
    stackTop();
    for (const item of solid) {
      if (item.type !== "box" && item.type !== "note")
        continue;
      const m = layoutBlock(item, (item.type === "box" ? BOX_DOC_MAX : NOTE_DOC_MAX) - 40);
      setBlock(item, m, MARGIN_LEFT, y);
      placed.set(item.id, item);
      y += m.h + BLOCK_GAP + 8;
    }
  } else if (mode === "grid") {
    const gridTop = stackTop() + 24;
    const boxes = solid.filter((i) => i.type === "box" || i.type === "note");
    const metrics = boxes.map(
      (b) => layoutBlock(b, GRID_COL_W - 40)
    );
    for (let i = 0; i < boxes.length; i++) {
      const col = i % GRID_COLS;
      const row = Math.floor(i / GRID_COLS);
      const rowH = Math.max(
        ...metrics.slice(row * GRID_COLS, row * GRID_COLS + GRID_COLS).map((m2) => m2.h),
        64
      );
      const m = metrics[i];
      const item = boxes[i];
      item.x = MARGIN_LEFT + col * (GRID_COL_W + GRID_GAP);
      item.y = gridTop + row * (rowH + GRID_GAP);
      item.w = GRID_COL_W;
      item.h = Math.max(m.h, 64);
      item.wrapped = m.lines.join("\n");
      item.fontSize = m.fontSize;
      placed.set(item.id, item);
    }
  } else {
    const flowTop = stackTop() + 24;
    let x = MARGIN_LEFT;
    let row = 0;
    const rowHeights = [];
    const rowY = (r) => {
      let yy = flowTop;
      for (let i = 0; i < r; i++)
        yy += (rowHeights[i] ?? 160) + FLOW_ROW_GAP;
      return yy;
    };
    for (const item of solid) {
      if (item.type !== "box" && item.type !== "note")
        continue;
      const m = layoutBlock(item, FLOW_BOX_MAX - 40);
      if (x > MARGIN_LEFT && x + m.w > MARGIN_LEFT + FLOW_ROW_MAX) {
        row++;
        x = MARGIN_LEFT;
      }
      item.x = x;
      item.y = rowY(row);
      item.w = m.w;
      item.h = m.h;
      item.wrapped = m.lines.join("\n");
      item.fontSize = m.fontSize;
      placed.set(item.id, item);
      rowHeights[row] = Math.max(rowHeights[row] ?? 0, m.h);
      x += m.w + FLOW_GAP;
    }
  }
  const laidArrows = [];
  for (const a of arrows) {
    const fromId = a.props?.from;
    const toId = a.props?.to;
    if (!fromId || !toId) {
      problems.push(`arrow "${a.id}": needs props.from and props.to (item ids)`);
      continue;
    }
    if (fromId === toId) {
      problems.push(`arrow "${a.id}": from and to are the same item`);
      continue;
    }
    const from = placed.get(fromId);
    const to = placed.get(toId);
    if (!from || !to) {
      problems.push(
        `arrow "${a.id}": ${!from ? fromId : toId} not found (or is itself an arrow)`
      );
      continue;
    }
    const { start, end } = edgeAnchors(from, to);
    a.x = start.x;
    a.y = start.y;
    a.points = [[0, 0], [end.x - start.x, end.y - start.y]];
    a.w = Math.abs(end.x - start.x);
    a.h = Math.abs(end.y - start.y);
    a.wrapped = a.props?.label ?? null;
    a.fontSize = 16;
    laidArrows.push(a);
  }
  return { items: [...solid, ...laidArrows], problems };
}
export {
  layoutBoard,
  measureWidth,
  wrapText
};
