// Collapsing a heading hides everything under it, up to the next heading of the same or a higher level.
import { EditorState, MapMode, StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin } from "@codemirror/view";
import { icon } from "./dom.js";
import { holdToDrag } from "./dragging.js";
import { keyboardOpen } from "./keyboard.js";

const HEADING = /^ {0,3}(#{1,6})(?:\s+(.*?))?\s*$/, FENCE = /^\s*(`{3,}|~{3,})/;

// A heading's text without markdown signs, and the name that links use for it: "[x](#my-heading)", as on GitHub.
const plainTitle = (t) => t.replace(/\s+#+$/, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*`~]|\b_+|_+\b/g, "").trim();
const nameOf = (title) => title.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s/g, "-");

// All headings: { from, to } is the heading's line, "end" the end of the last text under it.
// "key" finds the heading again in a later session: its level, its text, and which of its namesakes it is.
const known = new WeakMap(); // the headings of a text, which never changes
export function allHeadings(doc) {
  if (!known.has(doc)) known.set(doc, readHeadings(doc));
  return known.get(doc);
}
function readHeadings(doc) {
  const all = [], open = [], seen = new Map(), names = new Map();
  let fence = "", pos = 0, last = 0;
  const close = (level) => { while (open.length && open[open.length - 1].level >= level) { const h = open.pop(); h.end = Math.max(h.to, last); } };
  for (const lines = doc.iterLines(); !lines.next().done;) {
    const text = lines.value, from = pos, to = pos + text.length;
    pos = to + 1;
    const mark = FENCE.exec(text), m = !fence && !mark && HEADING.exec(text);
    if (mark) fence = !fence ? mark[1][0] : mark[1][0] === fence ? "" : fence;
    if (m) {
      close(m[1].length);
      const name = `${m[1]} ${m[2] || ""}`, n = seen.get(name) || 0;
      seen.set(name, n + 1);
      const title = plainTitle(m[2] || ""), link = nameOf(title), same = names.get(link) || 0;
      names.set(link, same + 1);
      const h = { from, to, level: m[1].length, key: n ? `${name}\n${n}` : name, title, link: same ? `${link}-${same}` : link };
      all.push(h);
      open.push(h);
    }
    if (text.trim()) last = to;
  }
  close(0);
  return all;
}
const headings = (doc) => allHeadings(doc).filter((h) => h.end > h.to); // those with something to hide

export function headingFor(doc, link) {
  let wanted = link;
  try { wanted = decodeURIComponent(link); } catch { /* as it is */ }
  const short = (s) => s.toLowerCase().replace(/-+/g, "-");
  return allHeadings(doc).find((h) => h.link && short(h.link) === short(wanted));
}

export const toggleHeading = StateEffect.define();
const setCollapsed = StateEffect.define();

const hide = Decoration.replace({});

function build(doc, starts) {
  const collapsed = starts.length ? headings(doc).filter((h) => starts.includes(h.from)) : [];
  const ranges = [];
  for (const h of collapsed) if (!ranges.length || h.from > ranges[ranges.length - 1].end) ranges.push(h);
  return { collapsed, ranges, hidden: Decoration.set(ranges.map((h) => hide.range(h.to, h.end))) };
}

export const folding = StateField.define({
  create: () => build(null, []),
  update(value, tr) {
    let starts = value.collapsed.map((h) => h.from), changed = false;
    if (tr.docChanged && starts.length) {
      changed = true;
      starts = starts.map((p) => tr.changes.mapPos(p, 1, MapMode.TrackAfter)).filter((p) => p !== null).map((p) => tr.newDoc.lineAt(p).from);
    }
    for (const e of tr.effects) {
      if (e.is(toggleHeading)) { changed = true; starts = starts.includes(e.value) ? starts.filter((p) => p !== e.value) : [...starts, e.value]; }
      if (e.is(setCollapsed)) { changed = true; starts = headings(tr.newDoc).filter((h) => e.value.includes(h.key)).map((h) => h.from); }
    }
    if (changed) value = build(tr.newDoc, starts);
    // The cursor never stands in hidden text: going there (search, a link to a heading) expands it.
    const { anchor, head } = tr.newSelection.main;
    const inside = (h) => head > h.to && head <= h.end && anchor > h.to && anchor <= h.end;
    return value.collapsed.some(inside) ? build(tr.newDoc, value.collapsed.filter((h) => !inside(h)).map((h) => h.from)) : value;
  },
  provide: (f) => [
    EditorView.decorations.from(f, (v) => v.hidden),
    EditorView.atomicRanges.of((view) => view.state.field(f).hidden),
  ],
});

const guard = EditorState.transactionFilter.of((tr) => {
  const state = tr.startState, { ranges } = state.field(folding);
  if (!ranges.length) return tr;
  // Deleting across hidden text expands it instead, so nothing unseen gets lost.
  if (tr.docChanged && tr.isUserEvent("delete") && state.selection.main.empty) {
    let hit = null;
    tr.changes.iterChangedRanges((a, b) => { hit ||= ranges.find((h) => a <= h.end && b > h.to); });
    if (hit) return { effects: toggleHeading.of(hit.from) };
  }
  // Moving the cursor treats the hidden text as if it weren't there.
  if (!tr.docChanged && tr.selection && tr.newSelection.main.empty && tr.isUserEvent("select")) {
    const head = tr.newSelection.main.head, h = ranges.find((r) => head > r.to && head <= r.end);
    if (h) {
      const right = state.selection.main.head === h.to && !tr.isUserEvent("select.pointer") && h.end < state.doc.length;
      return [tr, { selection: { anchor: right ? h.end + 1 : h.to }, sequential: true }];
    }
  }
  return tr;
});

export const collapsing = [folding, guard];

// The position to use instead of one at the end of hidden text.
export const beforeHidden = (state, pos) => state.field(folding).ranges.find((h) => h.end === pos)?.to ?? pos;

export const isHeading = (state, line) => allHeadings(state.doc).some((h) => h.from === line.from);

function toggle(view, from) {
  const h = headings(view.state.doc).find((x) => x.from === from);
  if (!h) return;
  // With the cursor still in the text but the keyboard closed, this tap would open the keyboard, and
  // Android would scroll to the cursor.
  if (!keyboardOpen()) view.contentDOM.blur();
  const { anchor, head } = view.state.selection.main, hides = (p) => p > h.to && p <= h.end;
  const closing = !view.state.field(folding).collapsed.some((x) => x.from === from);
  view.dispatch({
    effects: toggleHeading.of(from),
    // A cursor in the text that gets hidden moves up to the heading.
    selection: closing && (hides(anchor) || hides(head)) ? { anchor: h.to } : undefined,
  });
}

// At the right of every heading: "-" or "+", or six dots when there is nothing under it. Holding any of
// them drags the heading with its section.
export const foldButtons = ViewPlugin.fromClass(class {
  constructor(view) {
    this.view = view;
    this.box = view.scrollDOM.appendChild(document.createElement("div"));
    this.box.className = "fold-buttons";
    this.box.addEventListener("mousedown", (e) => e.preventDefault()); // leaves the cursor and the keyboard alone
    this.box.addEventListener("click", (e) => {
      const button = e.target.closest("button");
      if (button) toggle(view, Number(button.dataset.from));
    });
    this.box.addEventListener("contextmenu", (e) => e.preventDefault());
    this.box.addEventListener("touchstart", (e) => {
      const button = e.target.closest("button");
      if (button) holdToDrag(e, view, () => ({ kind: "section", from: Number(button.dataset.from) }));
    }, { passive: true });
    this.place();
  }
  update(u) { if (u.docChanged || u.geometryChanged || u.viewportChanged || u.transactions.length) this.place(); }
  place() {
    this.view.requestMeasure({
      key: this,
      read: (view) => {
        const { state, viewport } = view, { collapsed, ranges } = state.field(folding);
        const box = view.scrollDOM.getBoundingClientRect(), left = view.contentDOM.getBoundingClientRect().right - box.left;
        const seen = [];
        for (const h of allHeadings(state.doc)) {
          if (h.to < viewport.from || h.from > viewport.to || ranges.some((r) => h.from > r.to && h.from <= r.end)) continue;
          const at = view.coordsAtPos(h.from, 1);
          if (!at) continue;
          seen.push({ from: h.from, empty: h.end === h.to, title: h.title, closed: collapsed.some((c) => c.from === h.from), left, top: (at.top + at.bottom) / 2 - box.top + view.scrollDOM.scrollTop });
        }
        return seen;
      },
      write: (seen) => {
        while (this.box.children.length > seen.length) this.box.lastChild.remove();
        seen.forEach((h, i) => {
          const b = this.box.children[i] || this.box.appendChild(Object.assign(document.createElement("button"), { type: "button" }));
          b.style.transform = `translate(${h.left}px, ${h.top}px)`;
          b.dataset.from = h.from;
          const look = h.empty ? "grip" : h.closed ? "plus" : "minus";
          if (b.className !== look) { b.className = look; b.replaceChildren(icon(look)); }
          b.setAttribute("aria-label", `${h.empty ? "Move" : h.closed ? "Expand" : "Collapse"} ${h.title}`);
        });
      },
    });
  }
  destroy() { this.box.remove(); }
});

export const collapsedKeys = (state) => state.field(folding, false)?.collapsed.map((h) => h.key) || [];
export const withCollapsed = (state, keys) =>
  (keys?.length && state.field(folding, false) ? state.update({ effects: setCollapsed.of(keys) }).state : state);
