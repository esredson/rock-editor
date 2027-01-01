// Finding text: a field with the matches, and their highlights.
import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin } from "@codemirror/view";
import { rawLine, shownFor } from "./livemd.js";

const MOST = 9999;
export const setSearch = StateEffect.define();

// Ignores case and accents, so "pao" finds "Pão". Keeps the length, so positions stay right.
const plain = (c) => { const p = c.normalize("NFD")[0].toLowerCase(); return p.length === 1 ? p : c; };
const fold = (s) => s.replace(/[A-Z]/g, (c) => c.toLowerCase()).replace(/[\u00c0-\uffff]/g, plain);

function find(doc, text) {
  const words = fold(text), matches = [];
  if (!words) return matches;
  const all = fold(doc.toString());
  for (let at = all.indexOf(words); at >= 0 && matches.length < MOST; at = all.indexOf(words, at + words.length)) {
    matches.push({ from: at, to: at + words.length });
  }
  return matches;
}

const field = StateField.define({
  create: () => ({ text: "", matches: [] }),
  update(value, tr) {
    let { text } = value, again = tr.docChanged && text;
    for (const e of tr.effects) if (e.is(setSearch) && e.value !== text) { text = e.value; again = true; }
    return again ? { text, matches: find(tr.newDoc, text) } : value;
  },
});

const isCurrent = (m, sel) => m.from === sel.from && m.to === sel.to;

const highlights = ViewPlugin.fromClass(class {
  constructor(view) { this.build(view); }
  update(u) { if (u.viewportChanged || u.selectionSet || u.docChanged || u.startState.field(field) !== u.state.field(field) ||
      u.startState.field(rawLine, false) !== u.state.field(rawLine, false)) this.build(u.view); }
  build({ state, viewport }) {
    const sel = state.selection.main, marks = [], markdown = state.field(rawLine, false) !== undefined;
    for (const m of state.field(field).matches) {
      if (m.to < viewport.from || m.from > viewport.to) continue;
      const now = isCurrent(m, sel), shown = now && markdown ? shownFor(state, m.from, m.to) : null;
      const { from, to } = shown || m;
      if (from < to) marks.push(Decoration.mark({ class: now ? "r-found r-found-now" : "r-found" }).range(from, to));
    }
    this.decorations = Decoration.set(marks, true);
  }
}, { decorations: (v) => v.decorations });

export const search = [field, highlights];

// { at, of }: which match is selected, and how many there are
export function searchCount(state) {
  const { matches } = state.field(field), sel = state.selection.main;
  return { at: matches.findIndex((m) => isCurrent(m, sel)) + 1, of: matches.length };
}

// The match to go to from a position: the next one (1) or the one before (-1), going around the end.
export function nextMatch(state, from, direction) {
  const { matches } = state.field(field);
  return direction > 0
    ? matches.find((m) => m.from >= from) || matches[0]
    : matches.findLast?.((m) => m.from < from) || [...matches].reverse().find((m) => m.from < from) || matches[matches.length - 1];
}

export const showMatch = (view, m, effects = []) => view.dispatch({
  selection: { anchor: m.from, head: m.to },
  effects: [...effects, EditorView.scrollIntoView(m.from, { y: "center" })],
});
