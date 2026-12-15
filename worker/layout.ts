/**
 * AI Builder Lesson 2 — board semantic layer + layout engine.
 *
 * The model NEVER writes coordinates (raw Excalidraw elements have dozens of
 * fields and models overlap them). It writes typed items — heading / text /
 * list / note / box / code / arrow — and this module measures text and
 * computes positions, so layout is code we can test.
 *
 * Pure functions, no I/O. Reused as-is by Item 5 (phone layout strategies).
 */

export type ItemType =
  | "heading"
  | "text"
  | "list"
  | "note"
  | "box"
  | "code"
  | "arrow";

export type LayoutMode = "document" | "grid" | "flow";

export interface ItemProps {
  /** heading size: 1 (big) .. 3 (small) */
  level?: number;
  /** arrow: id of the source item */
  from?: string;
  /** arrow: id of the target item */
  to?: string;
  /** arrow: short label rendered on the arrow */
  label?: string;
}

/** One typed item on a board. Positions are computed by layout, never by the model. */
export interface BoardItem {
  id: string;
  type: ItemType;
  text: string;
  props?: ItemProps;
  /** computed by layout; null until laid out (items without positions are not rendered) */
  x: number | null;
  y: number | null;
  w: number | null;
  h: number | null;
  /** arrows only: polyline points relative to (x, y) */
  points?: Array<[number, number]> | null;
  /** computed by layout: text pre-wrapped with \n at the wrap points */
  wrapped?: string | null;
  /** computed by layout: font size in px used when rendering */
  fontSize?: number | null;
}

// ---------------------------------------------------------------------------
// geometry constants
// ---------------------------------------------------------------------------

const LINE_HEIGHT = 1.4;
const HEADING_SIZES = [36, 28, 22];
const TEXT_SIZE = 20;
const NOTE_SIZE = 18;
const BOX_SIZE = 20;
const CODE_SIZE = 16;

const MARGIN_TOP = 80;
const MARGIN_LEFT = 100;
const BLOCK_GAP = 28;
const HEADING_EXTRA_GAP = 18;

const DOC_WRAP = 760; // document-mode wrap width
const BOX_DOC_MAX = 460;
const NOTE_DOC_MAX = 380;

const GRID_COLS = 3;
const GRID_COL_W = 250;
const GRID_GAP = 36;

const FLOW_BOX_MAX = 340;
const FLOW_GAP = 72;
const FLOW_ROW_MAX = 1400;
const FLOW_ROW_GAP = 56;

// ---------------------------------------------------------------------------
// text measurement (heuristic — Workers have no canvas)
// ---------------------------------------------------------------------------

/** Approximate width of one character. */
function charWidth(ch: string, fontSize: number): number {
  const code = ch.codePointAt(0) ?? 0;
  if (code > 0x2e7f) return fontSize; // CJK & fullwidth
  if (" .,:;!|ilI'`()[]".includes(ch)) return 0.3 * fontSize;
  if ("fjtr".includes(ch)) return 0.4 * fontSize;
  if ("mwMW".includes(ch)) return 0.85 * fontSize;
  if (ch >= "A" && ch <= "Z") return 0.65 * fontSize;
  return 0.52 * fontSize; // average lowercase / digit
}

/** Measured width with a safety margin (we'd rather over-estimate). */
export function measureWidth(text: string, fontSize: number, mono = false): number {
  let w = 0;
  for (const ch of text) {
    w += mono ? 0.6 * fontSize : charWidth(ch, fontSize);
  }
  return w * 1.08;
}

/**
 * Wrap text to a maximum width. Word-boundary wrapping for Latin text,
 * character wrapping for CJK (which has no spaces).
 */
export function wrapText(
  text: string,
  maxWidth: number,
  fontSize: number,
  mono = false,
): string[] {
  const lines: string[] = [];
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
      if (ch === " ") lastSpace = line.length;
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
    if (line) lines.push(line);
  }
  return lines.length ? lines : [""];
}

// ---------------------------------------------------------------------------
// single-block metrics
// ---------------------------------------------------------------------------

interface BlockMetrics {
  fontSize: number;
  lines: string[];
  w: number;
  h: number;
  mono: boolean;
  padX: number;
  padY: number;
}

/** Normalize a `list` item's text into bulleted lines. */
function listLines(text: string, wrapW: number, fontSize: number): string[] {
  const out: string[] = [];
  for (const raw of text.split("\n")) {
    const wrapped = wrapText(raw, Math.max(wrapW - 18, 40), fontSize);
    wrapped.forEach((line, i) => {
      out.push(i === 0 ? `• ${line}` : `  ${line}`);
    });
  }
  return out;
}

function layoutBlock(item: BoardItem, wrapW: number): BlockMetrics {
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
        padY: 0,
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
        padY: 0,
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
        padY: 0,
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
          NOTE_DOC_MAX,
        ),
        h: lines.length * fontSize * 1.35 + padY * 2,
        mono: false,
        padX,
        padY,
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
          BOX_DOC_MAX,
        ),
        h: Math.max(lines.length * fontSize * 1.35 + padY * 2, 64),
        mono: false,
        padX,
        padY,
      };
    }
    case "code": {
      const fontSize = CODE_SIZE;
      // code does not re-wrap: hard-cap each line, keep the rest verbatim
      const lines = item.text
        .split("\n")
        .map((l) => (l.length > 110 ? l.slice(0, 110) : l));
      return {
        fontSize,
        lines,
        w: Math.min(
          Math.max(...lines.map((l) => measureWidth(l, fontSize, true)), 80),
          DOC_WRAP,
        ),
        h: lines.length * fontSize * 1.35 + 8,
        mono: true,
        padX: 0,
        padY: 0,
      };
    }
    default:
      // arrows are placed separately
      return { fontSize: TEXT_SIZE, lines: [item.text], w: 0, h: 0, mono: false, padX: 0, padY: 0 };
  }
}

const setBlock = (item: BoardItem, m: BlockMetrics, x: number, y: number): void => {
  item.x = x;
  item.y = y;
  item.w = m.w;
  item.h = m.h;
  item.wrapped = m.lines.join("\n");
  item.fontSize = m.fontSize;
};

// ---------------------------------------------------------------------------
// arrows
// ---------------------------------------------------------------------------

interface Anchor {
  x: number;
  y: number;
}

/** Pick facing edges of two placed items and return the anchor points. */
function edgeAnchors(
  from: { x: number; y: number; w: number; h: number },
  to: { x: number; y: number; w: number; h: number },
): { start: Anchor; end: Anchor } {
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

// ---------------------------------------------------------------------------
// the layout entry point
// ---------------------------------------------------------------------------

export interface LayoutResult {
  items: BoardItem[];
  /** non-fatal issues the caller should report back (bad arrow refs etc.) */
  problems: string[];
}

/**
 * Compute positions for every item. `items` is mutated and returned (callers
 * own the copies they pass in). Arrows come last and need props.from/props.to
 * referencing laid-out non-arrow items.
 */
export function layoutBoard(items: BoardItem[], mode: LayoutMode): LayoutResult {
  const problems: string[] = [];
  const solid = items.filter((i) => i.type !== "arrow");
  const arrows = items.filter((i) => i.type === "arrow");
  const placed = new Map<string, BoardItem>();

  // stack the non-container blocks (headings, prose, code…) document-style
  let y = MARGIN_TOP;
  const stackTop = (): number => {
    for (const item of solid) {
      if (item.type === "box" || item.type === "note") continue;
      const m = layoutBlock(item, DOC_WRAP);
      if (item.type === "heading" && y > MARGIN_TOP) y += HEADING_EXTRA_GAP;
      setBlock(item, m, MARGIN_LEFT, y);
      placed.set(item.id, item);
      y += m.h + BLOCK_GAP;
    }
    return y;
  };

  if (mode === "document") {
    stackTop();
    for (const item of solid) {
      if (item.type !== "box" && item.type !== "note") continue;
      const m = layoutBlock(item, (item.type === "box" ? BOX_DOC_MAX : NOTE_DOC_MAX) - 40);
      setBlock(item, m, MARGIN_LEFT, y);
      placed.set(item.id, item);
      y += m.h + BLOCK_GAP + 8;
    }
  } else if (mode === "grid") {
    const gridTop = stackTop() + 24;
    const boxes = solid.filter((i) => i.type === "box" || i.type === "note");
    const metrics = boxes.map((b) =>
      layoutBlock(b, GRID_COL_W - 40),
    );
    for (let i = 0; i < boxes.length; i++) {
      const col = i % GRID_COLS;
      const row = Math.floor(i / GRID_COLS);
      const rowH = Math.max(
        ...metrics
          .slice(row * GRID_COLS, row * GRID_COLS + GRID_COLS)
          .map((m) => m.h),
        64,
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
    // flow: boxes chain left to right, wrapping to a new row at FLOW_ROW_MAX
    const flowTop = stackTop() + 24;
    let x = MARGIN_LEFT;
    let row = 0;
    const rowHeights: number[] = [];
    const rowY = (r: number): number => {
      let yy = flowTop;
      for (let i = 0; i < r; i++) yy += (rowHeights[i] ?? 160) + FLOW_ROW_GAP;
      return yy;
    };
    for (const item of solid) {
      if (item.type !== "box" && item.type !== "note") continue;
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

  // arrows last — they anchor to the laid-out items
  const laidArrows: BoardItem[] = [];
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
        `arrow "${a.id}": ${!from ? fromId : toId} not found (or is itself an arrow)`,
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
