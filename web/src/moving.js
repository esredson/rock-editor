// Moving a list item with everything under it, or a heading with its whole section, to another place
// in the text. Nothing here touches the screen: dragging.js asks where things can go, and then for the change.
import { ensureSyntaxTree } from "@codemirror/language";
import { allHeadings, folding, toggleHeading } from "./folding.js";

const blank = (doc, n) => n >= 1 && n <= doc.lines && !doc.line(n).text.trim();
const blanksBefore = (doc, n) => { let k = 0; while (blank(doc, n - 1 - k)) k++; return k; };
const blanksAfter = (doc, n) => { let k = 0; while (blank(doc, n + 1 + k)) k++; return k; };

// Every list item. Lines are numbers: the item takes the lines a to b, with the items under it.
function listItems(state) {
  const { doc } = state, items = [], open = [];
  ensureSyntaxTree(state, doc.length, 500)?.iterate({
    enter(ref) {
      if (ref.name !== "ListItem") return;
      const mark = ref.node.getChild("ListMark"), line = doc.lineAt(ref.from);
      const prefix = mark && line.text.slice(0, mark.from - line.from);
      if (!mark || !/^[\s>]*$/.test(prefix)) return;
      while (open.length && open[open.length - 1].to < ref.to) open.pop();
      const parent = open[open.length - 1] || null, list = ref.node.parent;
      const item = {
        from: line.from, to: ref.to, a: line.number, b: doc.lineAt(ref.to).number, parent, depth: parent ? parent.depth + 1 : 1,
        top: parent ? parent.top : list.from, list: list.from, ordered: list.name === "OrderedList",
        prefix, mark: doc.sliceString(mark.from, mark.to),
      };
      items.push(item);
      open.push(item);
    },
  });
  return items;
}

const within = (x, block) => x.a >= block.a && x.a <= block.b;

// What is being moved, and where it can go. A stop is a place between two lines:
//   before / after   the item or heading that follows, and the one that comes first (either can be missing)
//   min, max         for items, how deep the item can be there
//   home             the place it has now
export function plan(state, { kind, from }) {
  const { doc } = state, hidden = state.field(folding).ranges;
  const seen = (x) => !hidden.some((h) => x.from > h.to && x.from <= h.end);
  if (kind === "section") {
    const all = allHeadings(doc).map((h) => ({ ...h, a: doc.lineAt(h.from).number }));
    const source = all.find((h) => h.from === from);
    if (!source) return null;
    const next = all.find((h) => h.a > source.a && h.level <= source.level);
    const block = { ...source, kind, b: next ? next.a - 1 : doc.lines, title: source.title };
    const stops = all.filter((h) => !within(h, block) && h.level <= source.level && seen(h)).map((h) => ({ before: h, home: h === next }));
    stops.push({ before: null, home: !next });
    return { block, stops };
  }
  const items = listItems(state), source = items.find((i) => i.from === from);
  if (!source) return null;
  const line = doc.line(source.a).text;
  const title = line.slice(source.prefix.length + source.mark.length).replace(/^\s+(\[[ xX]\]\s+)?/, "");
  const block = { ...source, kind, title }, rest = items.filter((i) => !within(i, block) && seen(i)), stops = [];
  rest.forEach((item, i) => {
    const before = rest[i - 1]?.top === item.top ? rest[i - 1] : null, next = rest[i + 1]?.top === item.top;
    const at = (b, a) => stops.push({
      before: b, after: a, min: b ? b.depth : 1, max: Math.max(b ? b.depth : 1, a ? a.depth : 1),
      home: (a ? a.a < block.a : b.top === block.top) && (b ? b.a > block.a : a.top === block.top),
    });
    at(item, before);
    if (!next) at(null, item);
  });
  if (!stops.some((s) => s.home)) stops.push({ home: true, only: true });
  return { block, stops, items };
}

// The line a stop comes right after, when it isn't before something.
export const lastLineOf = (block, after) => (block.a > after.a && block.b <= after.b ? block.a - 1 : after.b);

// The transaction that moves the block to a stop, or null when nothing changes.
export function move(state, { block, items }, stop, depth) {
  const { doc } = state;
  if (stop.only) return null;
  const text = [];
  for (let n = block.a; n <= block.b; n++) text.push(doc.line(n).text);
  let cut, insert; // cut: lines to take out. insert: { before | after: line, lines, gap }

  if (block.kind === "section") {
    if (stop.home) return null;
    let trailing = 0;
    while (text.length > 1 && !text[text.length - 1].trim()) { text.pop(); trailing++; }
    const last = block.b === doc.lines, leading = blanksBefore(doc, block.a);
    const gap = last ? leading : trailing;
    // At the end of the file, the blank lines that end the file stay there.
    cut = last ? [block.a - leading, block.b - trailing] : [block.a, block.b];
    if (stop.before) insert = { before: stop.before.a, lines: text, gap };
    else insert = { after: doc.lines - (blank(doc, doc.lines) ? blanksBefore(doc, doc.lines) + 1 : 0), lines: text, gap };
  } else {
    // The item becomes a sibling of another one, and takes over its indentation and its kind of sign.
    let sibling = stop.before?.depth === depth ? stop.before : stop.after;
    while (sibling.depth > depth) sibling = sibling.parent;
    const siblings = items.filter((i) => i.list === sibling.list), pairs = siblings.slice(1).map((i) => blanksBefore(doc, i.a));
    const wider = sibling.mark.length - block.mark.length, old = block.prefix;
    const lines = text.map((t, i) => {
      if (!i) return sibling.prefix + sibling.mark + t.slice(old.length + block.mark.length);
      if (!t.trim() || !t.startsWith(old)) return t;
      const own = t.slice(old.length);
      return sibling.prefix + (wider > 0 && /^\s/.test(own) ? " ".repeat(wider) + own : own.replace(new RegExp(`^ {0,${Math.max(0, -wider)}}`), ""));
    });
    const gap = pairs.length ? Math.max(...pairs) : 0;
    if (sibling === stop.before) insert = { before: sibling.a, lines, gap };
    else {
      let after = lastLineOf(block, stop.after);
      while (blank(doc, after)) after--;
      insert = { after, lines, gap };
    }
    // The blank lines between items go with the item.
    const own = items.filter((i) => i.list === block.list), first = own[0].from === block.from, last = own[own.length - 1].from === block.from;
    cut = !last ? [block.a, block.b + blanksAfter(doc, block.b)] : !first ? [block.a - blanksBefore(doc, block.a), block.b]
      : [block.a, block.b + (blank(doc, block.a - 1) && blank(doc, block.b + 1) ? 1 : 0)];
  }

  const end = cut[1] === doc.lines;
  const space = "\n".repeat(insert.gap), put = insert.lines.join("\n");
  const at = insert.before ? doc.line(insert.before).from : doc.line(insert.after).to;
  const changes = state.changes([
    { from: doc.line(cut[0]).from - (end && cut[0] > 1 ? 1 : 0), to: end ? doc.length : doc.line(cut[1]).to + 1 },
    { from: at, insert: insert.before ? `${put}\n${space}` : `\n${space}${put}` },
  ]);
  let after = state.update({ changes, filter: false }), all = changes;
  const start = changes.mapPos(at, -1) + (insert.before ? 0 : 1 + insert.gap);
  if (items) {
    const numbers = renumber(after.state, items, block, changes, start);
    if (numbers) { all = changes.compose(numbers); after = state.update({ changes: all, filter: false }); }
  }
  if (after.newDoc.eq(doc)) return null;

  // A cursor in the moved text goes along, and collapsed headings in it stay collapsed.
  const { head, anchor } = state.selection.main, spec = { changes: all, effects: [], userEvent: "move.drop" };
  const begin = doc.line(block.a).from, line = doc.lineAt(head), firstNew = after.newDoc.lineAt(Math.min(start, after.newDoc.length)).number;
  if (head >= begin && head <= doc.line(block.b).to) {
    const to = after.newDoc.line(Math.min(firstNew + line.number - block.a, after.newDoc.lines));
    spec.selection = { anchor: Math.max(to.from, to.to - (line.to - head)) };
  } else if (anchor !== head) spec.selection = { anchor: all.mapPos(head, 1) };
  if (block.kind === "section") {
    for (const h of state.field(folding).collapsed) if (h.from >= begin && h.from <= doc.line(block.b).to) spec.effects.push(toggleHeading.of(start + h.from - begin));
  }
  return spec;
}

// Counts the numbered lists again that lost or got an item. A list that repeats one number keeps doing so.
function renumber(state, old, block, changes, start) {
  const { doc } = state, moved = doc.lineAt(start).from, starts = new Map();
  const number = (i) => parseInt(i.mark, 10);
  for (const i of old) {
    if (!i.ordered || starts.has(i.list)) continue;
    const all = old.filter((x) => x.list === i.list).map(number);
    starts.set(i.list, { first: all[0], same: all.length > 1 && all.every((n) => n === all[0]) });
  }
  const before = new Map(old.filter((i) => !within(i, block)).map((i) => [doc.lineAt(changes.mapPos(i.from, 1)).from, i]));
  const now = listItems(state), fixes = [];
  for (const list of new Set(now.filter((i) => i.ordered).map((i) => i.list))) {
    const items = now.filter((i) => i.list === list), known = items.map((i) => before.get(i.from)).filter(Boolean);
    if (!items.some((i) => i.from === moved) && !known.some((i) => i.list === block.list)) continue;
    const { first, same } = starts.get(known[0]?.list) || { first: 1, same: false };
    items.forEach((i, n) => {
      const from = i.from + i.prefix.length, want = `${same ? first : first + n}${i.mark.slice(-1)}`;
      if (want !== i.mark) fixes.push({ from, to: from + i.mark.length, insert: want });
    });
  }
  return fixes.length ? state.changes(fixes) : null;
}
