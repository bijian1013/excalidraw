/**
 * S3 — 阅读页策略（375px 手机"读"优先；纯代码线性化，不调任何模型）
 *
 * 接口：export async function run(items, ctx) → { kind: "reading", blocks }
 *   blocks: [{ type: "title"|"card"|"step"|"note", text, num? }]
 *
 * 线性化规则：
 *   1. heading(level 1) → 大标题；正文段落 / 代码 / 输出按文档顺序变成
 *      圆角卡片，读者跟着作者原来的行文走。
 *   2. 箭头链 → 编号步骤：取没有入边的框作起点，沿箭头走出 1..N 步；
 *      框文字自带的 "1 " / "②" 序号剥掉，由蓝色圆序号统一重编号。
 *   3. 前向箭头标签：全部相同（如 "产出"×3）→ 视为过渡废话丢弃；
 *      各不相同（如 "进入循环" / "n 次后"）→ 折进目标步骤「（标签）」。
 *   4. 回环箭头（指回更早的步骤）→ 紧跟来源步骤的黄色便签：
 *      "↩ 标签：回到第 N 步「步骤名」"；跨步跳转同理变 "→" 注释；
 *      一端在链上、一端是普通条目的箭头 → "→/← 标签：目标名" 注释。
 *   5. 并列组检测（两条路，任一命中即判分组）：主路——存在 list 且其
 *      条目前缀能对上各框的子行（头脑风暴板），框变【组名】卡片、子行
 *      与 list 细节合并成 "• 项：说明"；兜底（borrowed S5#2）——无
 *      list 时，框首行都无自编号 + 框间箭头标签全部相同且非空 + 无
 *      回指边 → 也判并列。框间箭头标签归并为一条 "🔗 标签：A ↔ B
 *      ↔ C" 关系便签（不再给它们编步骤号）。
 *   6. note（补充便签）统一挪到页尾；没有 heading 时用 ctx.boardTitle 兜底。
 *   7. 步骤链默认在链内最早成员的文档位置展开；但若代码块出现在链
 *      之前（代码讲解板），步骤上提到代码块前当"流程预览"——先给
 *      读者骨架，再读代码。
 */

const CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩";

const trim = (s) => (s == null ? "" : String(s).trim());

function linesOf(text) {
  return String(text || "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
}

// "1 准备数据" / "1. xxx" / "②xxx" / "Step 2: xxx" → 剥掉自编号
// （数字超过 max 视为正文的一部分，如 "12 步流程"，不剥）
const NUM_PREFIX =
  /^\s*(?:step\s*)?(\d{1,2}|[①②③④⑤⑥⑦⑧⑨⑩])\s*(?:[.、:：)）]\s*|\s+)(?=\S)/i;

function stripNum(s, max = 10) {
  const str = String(s || "");
  const m = str.match(NUM_PREFIX);
  if (!m) return str.trim();
  const raw = m[1];
  const n = /\d/.test(raw) ? Number(raw) : CIRCLED.indexOf(raw) + 1;
  if (n > max) return str.trim();
  return str.slice(m[0].length).trim() || str.trim();
}

const entryPrefix = (entry) => String(entry).split(/[:：]/)[0].trim();
const prefixMatches = (p, s) =>
  !!p && !!s && s.length >= 2 && (p === s || p.startsWith(s) || s.startsWith(p));

export async function run(items, ctx) {
  const all = Array.isArray(items) ? items : [];
  const solids = all.filter((i) => i && i.type !== "arrow" && trim(i.text));
  const arrows = all.filter(
    (i) => i && i.type === "arrow" && i.props && i.props.from && i.props.to,
  );

  const byId = new Map(solids.map((i) => [i.id, i]));
  const docIdx = new Map(solids.map((i, k) => [i.id, k]));

  const edges = arrows
    .map((a) => ({
      from: byId.get(a.props.from),
      to: byId.get(a.props.to),
      label: trim(a.props.label),
    }))
    .filter((e) => e.from && e.to && e.from !== e.to);

  const outMap = new Map();
  const inMap = new Map();
  const pushEdge = (m, k, v) => {
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(v);
  };
  for (const e of edges) {
    pushEdge(outMap, e.from.id, e);
    pushEdge(inMap, e.to.id, e);
  }

  const boxes = solids.filter((i) => i.type === "box");
  const connected = boxes.filter(
    (b) =>
      (inMap.get(b.id) || []).length > 0 || (outMap.get(b.id) || []).length > 0,
  );

  // ---- 5. 并列组检测：list 条目前缀 ↔ 框的子行 ----
  const lists = solids.filter((i) => i.type === "list");
  let groups = null;
  const consumedLists = new Set();
  if (lists.length > 0 && connected.length >= 2) {
    const entries = [];
    const owners = [];
    for (const l of lists) {
      for (const raw of linesOf(l.text)) {
        entries.push(raw);
        owners.push(l);
      }
    }
    const used = new Set();
    const cand = [];
    let matchedBoxes = 0;
    for (const b of connected) {
      const ls = linesOf(b.text);
      const subs = ls.slice(1);
      if (subs.length === 0) {
        cand.push(null);
        continue;
      }
      const bullets = [];
      let hits = 0;
      for (const s of subs) {
        let idx = -1;
        for (let i = 0; i < entries.length; i++) {
          if (!used.has(i) && prefixMatches(entryPrefix(entries[i]), s)) {
            idx = i;
            break;
          }
        }
        if (idx >= 0) {
          used.add(idx);
          bullets.push("• " + entries[idx]);
          hits++;
        } else {
          bullets.push("• " + s);
        }
      }
      if (hits >= Math.ceil(subs.length / 2)) {
        matchedBoxes++;
        cand.push({ box: b, bullets });
      } else {
        cand.push(null);
      }
    }
    if (matchedBoxes >= Math.max(2, Math.ceil(connected.length / 2))) {
      groups = cand
        .filter(Boolean)
        .map((g) => ({
          box: g.box,
          title: stripNum(linesOf(g.box.text)[0] || ""),
          bullets: g.bullets,
        }));
      for (const l of lists) {
        const total = linesOf(l.text).length;
        let consumed = 0;
        for (let i = 0; i < entries.length; i++) {
          if (used.has(i) && owners[i] === l) consumed++;
        }
        if (total > 0 && consumed >= total) consumedLists.add(l.id);
      }
    }
  }

  // ---- 5b. 无 list 时的并列兜底（borrowed S5#2）----
  // 框首行都无自编号 + 框间箭头标签全部相同且非空 + 无回指边
  // → 对称关系，判并列分组而非流程（子行变 • bullet，无 list 细节可并）。
  if (!groups && connected.length >= 2) {
    const connSet = new Set(connected.map((b) => b.id));
    const inner = edges.filter(
      (e) => connSet.has(e.from.id) && connSet.has(e.to.id),
    );
    const noDigits = connected.every(
      (b) => !NUM_PREFIX.test(linesOf(b.text)[0] || ""),
    );
    const common = inner.length > 0 ? inner[0].label : "";
    const sameLabels = !!common && inner.every((e) => e.label === common);
    const noLoop = inner.every(
      (e) => docIdx.get(e.to.id) > docIdx.get(e.from.id),
    );
    if (noDigits && sameLabels && noLoop) {
      groups = connected.map((b) => {
        const ls = linesOf(b.text);
        return {
          box: b,
          title: stripNum(ls[0] || ""),
          bullets: ls.slice(1).map((s) => "• " + s),
        };
      });
    }
  }

  // ---- 2/3/4. 箭头链 → 编号步骤 ----
  let chain = null;
  const stepAnns = [];
  const fwdLabels = new Map();
  let dropLabels = false;
  if (!groups && connected.length >= 2) {
    let head = connected.find((b) => (inMap.get(b.id) || []).length === 0);
    if (!head) {
      head = connected.find((b) =>
        (inMap.get(b.id) || []).every(
          (e) => docIdx.get(e.from.id) > docIdx.get(b.id),
        ),
      );
    }
    if (!head) head = connected[0];
    const inChain = new Set([head.id]);
    chain = [head];
    let cur = head;
    for (;;) {
      const cand = (outMap.get(cur.id) || []).filter(
        (e) => !inChain.has(e.to.id),
      );
      if (cand.length === 0) break;
      cand.sort((a, b) => docIdx.get(a.to.id) - docIdx.get(b.to.id));
      inChain.add(cand[0].to.id);
      chain.push(cand[0].to);
      cur = cand[0].to;
    }
    for (const b of connected) {
      if (!inChain.has(b.id)) {
        inChain.add(b.id);
        chain.push(b);
      }
    }
    const idxOf = new Map(chain.map((b, i) => [b.id, i]));
    const labels = [];
    for (const e of edges) {
      const fi = idxOf.get(e.from.id);
      const ti = idxOf.get(e.to.id);
      if (fi == null && ti == null) continue;
      if (fi == null || ti == null) {
        // 只有一端在链上（另一端是普通条目）：外部引用/来源，
        // 转成链侧步骤后的 "→/← 标签：目标" 注释，不丢标签。
        const inIdx = fi == null ? ti : fi;
        const other = fi == null ? e.from : e.to;
        const otherTitle = stripNum(linesOf(other.text)[0] || "");
        stepAnns.push({
          afterIdx: inIdx,
          text: `${fi == null ? "←" : "→"} ${e.label ? e.label + "：" : ""}${otherTitle}`,
        });
        continue;
      }
      if (ti < fi) {
        const t = stripNum(linesOf(e.to.text)[0] || "", chain.length);
        stepAnns.push({
          afterIdx: fi,
          text: `↩ ${e.label ? e.label + "：" : ""}回到第 ${ti + 1} 步「${t}」`,
        });
      } else if (ti > fi + 1) {
        stepAnns.push({
          afterIdx: fi,
          text: `→ ${e.label ? e.label + "：" : ""}第 ${fi + 1} 步之后可直接跳到第 ${ti + 1} 步`,
        });
      } else if (ti === fi + 1) {
        if (!fwdLabels.has(ti)) fwdLabels.set(ti, e.label);
        if (e.label) labels.push(e.label);
      }
    }
    dropLabels = labels.length >= 2 && labels.every((l) => l === labels[0]);
  }

  const stepBlocks = [];
  if (chain) {
    chain.forEach((b, i) => {
      const ls = linesOf(b.text);
      const title = stripNum(ls[0] || "", chain.length) || "（此步）";
      const desc = ls.slice(1).join("；");
      const label = !dropLabels && fwdLabels.get(i) ? `（${fwdLabels.get(i)}）` : "";
      stepBlocks.push({
        type: "step",
        num: i + 1,
        text: title + label + (desc ? "：" + desc : ""),
      });
      for (const ann of stepAnns) {
        if (ann.afterIdx === i) stepBlocks.push({ type: "note", text: ann.text });
      }
    });
  }

  const groupBlocks = [];
  if (groups) {
    for (const g of groups) {
      groupBlocks.push({
        type: "card",
        text: `【${g.title}】\n${g.bullets.join("\n")}`,
      });
    }
    const groupSet = new Set(groups.map((g) => g.box));
    const relEdges = edges.filter(
      (e) => groupSet.has(e.from) && groupSet.has(e.to),
    );
    const relLabels = [...new Set(relEdges.map((e) => e.label).filter(Boolean))];
    if (relLabels.length > 0) {
      const titles = [...new Set(relEdges.flatMap((e) => [e.from, e.to]))]
        .sort((a, b) => docIdx.get(a.id) - docIdx.get(b.id))
        .map((b) => stripNum(linesOf(b.text)[0] || ""));
      for (const l of relLabels) {
        groupBlocks.push({
          type: "note",
          text: `🔗 ${l}：${titles.join(" ↔ ")}`,
        });
      }
    }
  }

  // ---- 组装：文档顺序为主体，步骤链 / 并列组在锚点位置展开 ----
  // 锚点规则：默认取链内文档顺序最早的成员；但若代码块出现在链之前
  // （代码讲解板的典型顺序），把步骤链上提到代码块前——先给读者流程
  // 骨架，再读代码细节。
  const blocks = [];
  const chainIds = new Set(chain ? chain.map((b) => b.id) : []);
  const groupIds = new Set(groups ? groups.map((g) => g.box.id) : []);
  let chainAnchor = null;
  if (chain) {
    const earliest = chain.reduce((a, b) =>
      docIdx.get(a.id) <= docIdx.get(b.id) ? a : b,
    );
    const codeBefore = solids.find(
      (i) => i.type === "code" && docIdx.get(i.id) < docIdx.get(earliest.id),
    );
    chainAnchor = codeBefore ? codeBefore.id : earliest.id;
  }
  let emittedChain = false;
  let emittedGroups = false;
  const endNotes = [];
  for (const it of solids) {
    if (chain && !emittedChain && it.id === chainAnchor) {
      blocks.push(...stepBlocks);
      emittedChain = true;
    }
    if (chainIds.has(it.id)) continue;
    if (groupIds.has(it.id)) {
      if (!emittedGroups) {
        blocks.push(...groupBlocks);
        emittedGroups = true;
      }
      continue;
    }
    if (consumedLists.has(it.id)) continue;
    const level = it.props?.level ?? 1;
    if (it.type === "heading") {
      if (level === 1) {
        blocks.push({ type: "title", text: trim(it.text) });
      } else {
        blocks.push({ type: "card", text: `【${trim(it.text)}】` });
      }
    } else if (it.type === "note") {
      endNotes.push({ type: "note", text: trim(it.text) });
    } else if (it.type === "list") {
      blocks.push({
        type: "card",
        text: linesOf(it.text)
          .map((l) => "• " + l)
          .join("\n"),
      });
    } else {
      // text / code / 落单的 box：原样卡片（code 保留换行与缩进）
      blocks.push({ type: "card", text: trim(it.text) });
    }
  }
  blocks.push(...endNotes);
  if (!blocks.some((b) => b.type === "title") && trim(ctx?.boardTitle)) {
    blocks.unshift({ type: "title", text: trim(ctx.boardTitle) });
  }
  return { kind: "reading", blocks };
}
