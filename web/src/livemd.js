// Live markdown: every line shows its formatting with the markdown signs hidden.
// One line at a time can be put in "markdown mode", where its signs are visible.
import { ChangeSet, EditorState, StateEffect, StateField, Prec, findClusterBreak } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, keymap } from "@codemirror/view";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { insertNewlineContinueMarkup } from "@codemirror/lang-markdown";
import { insertNewlineAndIndent } from "@codemirror/commands";
import { beforeHidden, collapsing, foldButtons } from "./folding.js";
import { lineActions, lineTools } from "./linetools.js";
import { hang } from "./hanging.js";
import { holdToDrag } from "./dragging.js";
import { keyboardOpen } from "./keyboard.js";

/* ---------- which line is in markdown mode (its start position, or -1) ---------- */

export const setRawLine = StateEffect.define();

export const rawLine = StateField.define({
  create: () => -1,
  update(value, tr) {
    if (value >= 0 && tr.docChanged) value = tr.newDoc.lineAt(tr.changes.mapPos(value, -1)).from;
    for (const e of tr.effects) if (e.is(setRawLine)) value = e.value;
    if (value > tr.newDoc.length) return -1;
    // Leaving the line leaves markdown mode.
    if (value >= 0 && tr.newDoc.lineAt(tr.newSelection.main.head).from !== value) return -1;
    return value;
  },
});

/* ---------- widgets that stand in for hidden signs ---------- */

// The sign of a list item: "•", a number or a checkbox. Tapping a checkbox ticks it, tapping another
// sign puts the cursor in the item, and holding any of them drags the item.
//
// Android shows its options (Cut, Paste...) only if the spot where the selection begins is editable. This
// isn't, so touches pass through it to the line. Only the handle takes them, and it keeps away from both edges.
class Marker extends WidgetType {
  constructor(text, checked) { super(); this.text = text; this.checked = checked; }
  eq(o) { return o.text === this.text && o.checked === this.checked; }
  toDOM() {
    const el = document.createElement("span");
    el.className = this.text === "•" ? "r-marker r-bullet" : "r-marker";
    if (this.text) el.textContent = this.text;
    else {
      const box = el.appendChild(document.createElement("span"));
      box.className = "r-check";
      box.setAttribute("role", "checkbox");
      box.setAttribute("aria-checked", String(this.checked));
      box.setAttribute("aria-label", "Done");
      box.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg>';
    }
    el.appendChild(document.createElement("span")).className = "r-handle";
    return el;
  }
  ignoreEvent() { return true; }
}

// The signs have no listeners of their own. Chrome pulls a tap towards a small thing nearby that listens for
// taps, so a tap just after the sign of an empty item would become one on the sign.
const markerTouches = ViewPlugin.define((view) => {
  const all = new AbortController();
  const on = (type, run, options) => view.contentDOM.addEventListener(type, (e) => {
    const marker = e.target.closest?.(".r-marker");
    if (marker) run(e, () => view.state.doc.lineAt(view.posAtDOM(marker)));
  }, { ...options, signal: all.signal });
  on("mousedown", (e) => e.preventDefault());
  on("contextmenu", (e) => e.preventDefault());
  on("touchstart", (e, lineNow) => holdToDrag(e, view, () => ({ kind: "item", from: lineNow().from })), { passive: true });
  on("click", (e, lineNow) => {
    e.preventDefault();
    const line = lineNow();
    const box = /^[\s>]*(?:[-*+]|\d+[.)])\s+\[([ xX])\]/.exec(line.text), at = box && line.from + box[0].length - 2;
    if (box && e.target.closest(".r-marker").querySelector(".r-check")) {
      if (!keyboardOpen()) view.contentDOM.blur(); // or this tap opens it
      view.dispatch({ changes: { from: at, to: at + 1, insert: box[1] === " " ? "x" : " " }, userEvent: "input.toggle" });
    } else {
      view.dispatch({ selection: { anchor: visibleStart(view.state, line) } });
      view.focus();
    }
  });
  return { destroy: () => all.abort() };
});

/* ---------- reading the syntax tree ---------- */

const INLINE = {
  StrongEmphasis: ["r-strong", "EmphasisMark"],
  Emphasis: ["r-em", "EmphasisMark"],
  Strikethrough: ["r-strike", "StrikethroughMark"],
  InlineCode: ["r-code", "CodeMark"],
};

// Describes the formatting between two positions:
//   hides  ranges of markdown signs ({from, to, block, group, widget})
//   marks  ranges with inline styles
//   lines  classes per line start
//   formatted  starts of the lines that have formatting
export function scan(state, from, to) {
  const { doc } = state;
  const hides = [], marks = [], lines = new Map(), formatted = new Set();
  const lineFrom = (pos) => doc.lineAt(pos).from;
  const addLine = (start, cls, depth) => {
    const entry = lines.get(start) || { cls: new Set(), depth: 0 };
    cls.split(" ").forEach((c) => entry.cls.add(c));
    if (depth) entry.depth = depth;
    lines.set(start, entry);
  };
  const hide = (a, b, extra) => {
    const line = doc.lineAt(a);
    if (b > line.to || b < a) return;
    formatted.add(line.from);
    if (b > a) hides.push({ from: a, to: b, line: line.from, ...extra });
  };
  const eachLine = (a, b, fn) => {
    for (let pos = lineFrom(Math.max(a, from)); pos <= Math.min(b, to); ) {
      const line = doc.lineAt(pos);
      fn(line);
      pos = line.to + 1;
    }
  };
  const spaceAfter = (pos) => (/[ \t]/.test(doc.sliceString(pos, pos + 1)) ? pos + 1 : pos);

  syntaxTree(state).iterate({
    from, to,
    enter(ref) {
      const { name } = ref;
      const node = ref.node;

      if (name in INLINE) {
        const [cls, markName] = INLINE[name];
        const signs = node.getChildren(markName);
        if (signs.length < 2) return;
        const open = signs[0], close = signs[signs.length - 1];
        const group = { from: node.from, to: node.to, inFrom: open.to, inTo: close.from };
        marks.push({ from: node.from, to: node.to, cls });
        hide(open.from, open.to, { group });
        hide(close.from, close.to, { group });
        return name !== "InlineCode";
      }

      const heading = /^ATXHeading(\d)$/.exec(name);
      if (heading) {
        const signs = node.getChildren("HeaderMark");
        if (spaceAfter(signs[0].to) === signs[0].to) return; // "#" alone stays visible while it is being typed
        addLine(lineFrom(node.from), `r-h r-h${heading[1]}`);
        hide(signs[0].from, spaceAfter(signs[0].to), { block: true });
        if (signs[1]) hide(signs[1].from, signs[1].to, {});
        return;
      }

      if (name === "Link" || name === "Image") {
        const signs = node.getChildren("LinkMark");
        const paren = signs.find((m) => doc.sliceString(m.from, m.to) === "(");
        const end = signs.findIndex((m) => doc.sliceString(m.from, m.to) === "]");
        if (!paren || end < 1 || signs[end].from === signs[0].to) return;
        const group = { from: node.from, to: node.to, inFrom: signs[0].to, inTo: signs[end].from };
        marks.push({ from: node.from, to: node.to, cls: "r-link" });
        hide(signs[0].from, signs[0].to, { group });
        hide(signs[end].from, node.to, { group });
        return;
      }
      if (name === "Autolink") {
        const url = node.getChild("URL");
        if (!url) return;
        const group = { from: node.from, to: node.to, inFrom: url.from, inTo: url.to };
        marks.push({ from: url.from, to: url.to, cls: "r-link" });
        hide(node.from, url.from, { group });
        hide(url.to, node.to, { group });
        return false;
      }
      if (name === "URL" && !/^(Link|Image|LinkReference)$/.test(node.parent?.name)) {
        marks.push({ from: node.from, to: node.to, cls: "r-link" });
        return;
      }

      if (name === "Blockquote") {
        eachLine(node.from, node.to, (l) => addLine(l.from, "r-quote"));
        return;
      }
      if (name === "QuoteMark") {
        hide(node.from, spaceAfter(node.to), { block: true });
        return;
      }
      if (name === "ListMark") {
        const line = doc.lineAt(node.from);
        const item = node.parent;
        if (spaceAfter(node.to) === node.to) return;
        let depth = 0;
        for (let p = item; p; p = p.parent) if (p.name === "ListItem") depth++;
        let start = node.from;
        while (start > line.from && /\s/.test(doc.sliceString(start - 1, start))) start--;
        const task = item?.getChild("Task")?.getChild("TaskMarker");
        let end = spaceAfter(node.to), widget;
        if (task && task.from <= line.to) {
          const checked = /x/i.test(doc.sliceString(task.from, task.to));
          widget = new Marker("", checked);
          end = spaceAfter(task.to);
          if (checked) addLine(line.from, "r-done");
        } else {
          widget = new Marker(item?.parent?.name === "OrderedList" ? doc.sliceString(node.from, node.to) : "•");
        }
        addLine(line.from, "r-item", depth);
        hide(start, end, { block: true, widget });
        return;
      }

      if (name === "HorizontalRule") {
        const start = lineFrom(node.from);
        formatted.add(start);
        addLine(start, "r-hr");
        return;
      }
      if (name === "FencedCode") {
        const signs = node.getChildren("CodeMark");
        const first = lineFrom(node.from);
        const last = signs[1] ? lineFrom(signs[1].from) : -1;
        eachLine(node.from, node.to, (l) =>
          addLine(l.from, "r-pre" + (l.from === first ? " r-pre-open" : "") + (l.from === last ? " r-pre-close" : "")));
        if (first >= lineFrom(from)) hide(signs[0].from, signs[0].to, { block: true, fence: "open" });
        if (last >= 0 && last <= to) hide(signs[1].from, signs[1].to, { block: true, fence: "close" });
        return false;
      }
      if (name === "CodeBlock") {
        eachLine(node.from, node.to, (l) => addLine(l.from, "r-pre r-pre-only"));
        return false;
      }
      if (name === "Table") {
        eachLine(node.from, node.to, (l) => addLine(l.from, "r-table"));
        return;
      }
      if (name === "Escape") {
        hide(node.from, node.from + 1, {});
        return;
      }
      if (/^(HTMLBlock|HTMLTag|Comment|CommentBlock)$/.test(name)) return false;
    },
  });

  hides.sort((a, b) => a.from - b.from || a.to - b.to);
  const clipped = [];
  let end = -1;
  for (const h of hides) {
    if (h.from < end) h.from = end;
    if (h.from >= h.to) continue;
    clipped.push(h);
    end = h.to;
  }
  return { hides: clipped, marks, lines, formatted };
}

const scanLine = (state, line) => {
  ensureSyntaxTree(state, line.to, 50);
  return scan(state, line.from, line.to);
};

export const isFormatted = (state, line) => scanLine(state, line).formatted.has(line.from);

// Where the visible text of a rendered line begins.
function visibleStart(state, line, found = scanLine(state, line)) {
  let pos = line.from;
  for (const h of found.hides) if (h.block && h.from === pos) pos = h.to;
  return pos;
}

/* ---------- drawing ---------- */

// Where the rows of a wrapped line start. Rendered lists and quotes have this in their style.
function wrapIndent(line, cls, raw) {
  const has = (c) => cls?.has(c);
  if (has("r-hr") || has("r-h") || has("r-pre-open") || has("r-pre-close") || (has("r-item") && !raw)) return null;
  const mono = has("r-pre") || has("r-table");
  const signs = raw && !mono ? /^\s*(?:>\s?)*(?:(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?/ : /^[\t ]*/;
  return hang(signs.exec(line.text)[0], mono);
}

const livePlugin = ViewPlugin.fromClass(class {
  constructor(view) { this.build(view); }
  update(u) {
    if (u.docChanged || u.viewportChanged ||
        u.startState.field(rawLine) !== u.state.field(rawLine) ||
        syntaxTree(u.startState) !== syntaxTree(u.state)) this.build(u.view);
  }
  build(view) {
    const { state } = view, raw = state.field(rawLine);
    const deco = [], atoms = [], seen = new Set(), hung = new Set();
    for (const { from, to } of view.visibleRanges) {
      const found = scan(state, from, to);
      for (const [start, { cls, depth }] of found.lines) {
        if (seen.has(start)) continue;
        seen.add(start);
        const names = [...cls];
        if (start === raw) names.push("r-raw");
        // Nothing after its sign: the cursor is drawn at the image beside the sign.
        else if (found.hides.some((h) => h.line === start && h.widget && h.to === state.doc.lineAt(start).to)) names.push("r-bare");
        deco.push(Decoration.line({
          class: names.join(" "),
          attributes: depth ? { style: `--depth:${depth}` } : undefined,
        }).range(start));
      }
      if (raw >= 0 && raw >= from && raw <= to && !found.lines.has(raw) && !seen.has(raw)) {
        seen.add(raw);
        deco.push(Decoration.line({ class: "r-raw" }).range(raw));
      }
      for (const m of found.marks) deco.push(Decoration.mark({ class: m.cls, inclusiveStart: true }).range(m.from, m.to));
      for (const h of found.hides) {
        if (h.line === raw) continue;
        const range = Decoration.replace({ widget: h.widget }).range(h.from, h.to);
        deco.push(range);
        atoms.push(range);
      }
      for (let pos = from; pos <= to;) {
        const line = state.doc.lineAt(pos), d = wrapIndent(line, found.lines.get(line.from)?.cls, line.from === raw);
        if (d && !hung.has(line.from)) deco.push(d.range(line.from));
        hung.add(line.from);
        pos = line.to + 1;
      }
    }
    this.decorations = Decoration.set(deco, true);
    this.atoms = Decoration.set(atoms, true);
  }
}, {
  decorations: (v) => v.decorations,
  provide: (plugin) => EditorView.atomicRanges.of((view) => view.plugin(plugin)?.atoms || Decoration.none),
});

/* ---------- the cursor and typing in rendered lines ---------- */

// Keep the cursor out of the hidden signs that begin a line ("## ", "- ", "> ").
const keepCursorVisible = EditorState.transactionFilter.of((tr) => {
  if (!tr.selection || tr.docChanged || !tr.newSelection.main.empty || tr.effects.some((e) => e.is(setRawLine))) return tr;
  const state = tr.startState, head = tr.newSelection.main.head, line = state.doc.lineAt(head);
  if (state.field(rawLine) === line.from) return tr;
  const start = visibleStart(state, line);
  if (head >= start) return tr;
  const old = state.selection.main.head;
  const steppingLeft = old === start && !tr.isUserEvent("select.pointer") && line.from > 0;
  return [tr, { selection: { anchor: steppingLeft ? beforeHidden(state, line.from - 1) : start }, sequential: true }];
});

// Typed signs hide at once when they complete some formatting. If that happens around the cursor, as
// with the "]" of "[x](y)", the cursor moves out of them.
const leaveSigns = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !tr.isUserEvent("input.type") || !tr.newSelection.main.empty) return tr;
  const head = tr.newSelection.main.head, line = tr.newDoc.lineAt(head);
  if (tr.startState.field(rawLine) >= 0 || !/[*_`~[\]<>\\]/.test(line.text)) return tr;
  const inside = scanLine(tr.state, line).hides.find((h) => h.from < head && head < h.to);
  return inside ? [tr, { selection: { anchor: inside.to }, sequential: true }] : tr;
});

// Text typed on the hidden closing fence of a code block goes to the line below it.
const afterFence = EditorView.inputHandler.of((view, from, to, text) => {
  const { state } = view, line = state.doc.lineAt(from);
  if (from !== to || state.field(rawLine) === line.from) return false;
  if (!scanLine(state, line).hides.some((h) => h.fence === "close")) return false;
  view.dispatch({
    changes: { from: line.to, insert: "\n" + text },
    selection: { anchor: line.to + 1 + text.length },
    userEvent: "input.type", scrollIntoView: true,
  });
  return true;
});

function backspace(view) {
  const { state } = view, sel = state.selection.main;
  if (!sel.empty) return false;
  const line = state.doc.lineAt(sel.head);
  if (state.field(rawLine) === line.from) return false;
  const found = scanLine(state, line);
  const remove = (from, to) => {
    if (from < to) view.dispatch({ changes: { from, to }, selection: { anchor: from }, userEvent: "delete.backward", scrollIntoView: true });
    return true;
  };
  const start = visibleStart(state, line, found);
  if (start > line.from && sel.head <= start) return remove(line.from, start);

  // Step over hidden signs to the character the reader sees before the cursor.
  let pos = sel.head;
  for (let h; (h = found.hides.find((x) => x.to === pos && !x.block)); ) pos = h.from;
  if (pos === line.from) return pos !== sel.head && pos > 0 ? remove(pos - 1, pos) : pos !== sel.head;
  const prev = line.from + findClusterBreak(line.text, pos - line.from, false);
  // Deleting the last character of bold text, a link and so on removes its signs too.
  let from = prev, to = pos, grew = true;
  while (grew) {
    grew = false;
    for (const { group: g } of found.hides) {
      if (g && g.inFrom === from && g.inTo === to) { from = g.from; to = g.to; grew = true; }
    }
  }
  return pos === sel.head && from === prev ? false : remove(from, to);
}

// Before the first letter of bold text, a link and so on, the reader sees nothing else. So there the
// cursor counts as being before the hidden signs, or a new line would part them from their text.
function beforeSigns(state, pos) {
  const line = state.doc.lineAt(pos);
  if (state.field(rawLine) === line.from) return pos;
  const { hides } = scanLine(state, line);
  for (let h; (h = hides.find((x) => x.to === pos && x.group?.inFrom === pos)); ) pos = h.from;
  return pos;
}

function enter(view) {
  const { from, to } = view.state.selection.main, first = beforeSigns(view.state, from);
  if (from === to && first !== from) view.dispatch({ selection: { anchor: first } });
  const { state } = view, sel = state.selection.main;
  const line = state.doc.lineAt(sel.head);
  if (sel.empty) {
    const fence = /^(\s*)(`{3,}|~{3,})[^`]*$/.exec(line.text);
    if (fence && sel.head === line.to) {
      // Opening a code block writes its closing fence too.
      let open = false;
      for (let i = 1; i <= state.doc.lines; i++) if (/^\s*(`{3,}|~{3,})/.test(state.doc.line(i).text)) open = !open;
      if (open) {
        const nl = "\n" + fence[1];
        view.dispatch({
          changes: { from: sel.head, insert: nl + nl + fence[2] },
          selection: { anchor: sel.head + nl.length }, userEvent: "input", scrollIntoView: true,
        });
        return true;
      }
    }
    if (state.field(rawLine) !== line.from) {
      const found = scanLine(state, line);
      const start = visibleStart(state, line, found);
      const cls = found.lines.get(line.from)?.cls;
      if (cls?.has("r-h") && sel.head <= start && line.to > start) {
        view.dispatch({ changes: { from: line.from, insert: "\n" }, userEvent: "input", scrollIntoView: true });
        return true;
      }
      // At the visible end of the line, take hidden closing signs along.
      let pos = sel.head;
      for (let h; (h = found.hides.find((x) => x.from === pos)); ) pos = h.to;
      if (pos === line.to && pos !== sel.head) view.dispatch({ selection: { anchor: pos } });
    }
  }
  let next = null;
  insertNewlineContinueMarkup({ state: view.state, dispatch: (tr) => { next = tr; } });
  if (!next) return insertNewlineAndIndent(view);
  // An item that becomes empty keeps the space after its sign. Without it, it is no item.
  const above = next.newDoc.line(Math.max(1, next.newDoc.lineAt(next.newSelection.main.head).number - 1));
  if (!/^[\s>]*([-*+]|\d+[.)])( \[[ xX]\])?$/.test(above.text)) view.dispatch(next);
  else {
    const space = next.changes.compose(ChangeSet.of({ from: above.to, insert: " " }, next.newDoc.length));
    view.dispatch({ changes: space, selection: { anchor: next.newSelection.main.head + 1 }, userEvent: "input", scrollIntoView: true });
  }
  return true;
}

export function toggleRaw(view) {
  const { state } = view, line = state.doc.lineAt(state.selection.main.head);
  const on = state.field(rawLine) === line.from;
  view.dispatch({ effects: setRawLine.of(on ? -1 : line.from) });
  if (on) view.dispatch({ selection: view.state.selection }); // re-applies keepCursorVisible
  view.focus();
}

// For text inside hidden signs, such as a link's address: what the reader sees instead, and the
// position after it. Null when the text itself is visible.
export function shownFor(state, from, to) {
  const line = state.doc.lineAt(from);
  if (state.field(rawLine, false) === line.from) return null;
  const found = scanLine(state, line), h = found.hides.find((x) => x.from < to && from < x.to);
  if (!h) return null;
  return h.group ? { from: h.group.inFrom, to: h.group.inTo, after: h.group.to } : { from: visibleStart(state, line, found), to: line.to, after: line.to };
}

// The pencil: shows the line's markdown, or finishes with it.
function rawAction(state, line) {
  const on = state.field(rawLine) === line.from;
  if (!on && !isFormatted(state, line)) return [];
  return [{ icon: on ? "done" : "pencil", label: on ? "Finish editing markdown" : "Edit this line as markdown", on, run: toggleRaw }];
}

export const liveMarkdown = [
  rawLine, collapsing, livePlugin, markerTouches, lineTools, foldButtons, lineActions.of(rawAction), keepCursorVisible, leaveSigns, afterFence,
  Prec.high(keymap.of([{ key: "Backspace", run: backspace }, { key: "Enter", run: enter }])),
];
