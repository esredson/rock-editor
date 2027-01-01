// When a long line wraps, its next rows start where its text starts, not at the margin.
import { Decoration, ViewPlugin } from "@codemirror/view";

const SANS = '100px Hanken, "Rock Emoji", system-ui, sans-serif';
const MOST = 14; // em, so that deep indentation leaves room for the text
let pen = null, widths = new Map();

// The width of some text, in em of its own font size.
function width(text) {
  if (!widths.has(text)) {
    pen ||= document.createElement("canvas").getContext("2d");
    pen.font = SANS;
    widths.set(text, pen.measureText(text).width / 100);
  }
  return widths.get(text);
}
export const forgetWidths = () => { widths = new Map(); };

// The decoration for a line that starts with "before" (spaces, or the signs of a list).
export function hang(before, mono) {
  if (!before) return null;
  const tabs = /^\t*/.exec(before)[0].length;
  // A tab is as wide as four spaces. With spaces after tabs, the tabs alone set the indentation.
  const size = mono ? `${Math.min(tabs * 4 || before.length, 24)}ch`
    : `${Math.min(tabs ? tabs * 4 * width(" ") : width(before), MOST).toFixed(3)}em`;
  return Decoration.line({ class: "r-hang", attributes: { style: `--hang:${size}` } });
}

// For files that aren't markdown. In markdown, livemd.js knows which lines need it.
export const hangPlain = ViewPlugin.fromClass(class {
  constructor(view) { this.build(view); }
  update(u) { if (u.docChanged || u.viewportChanged) this.build(u.view); }
  build(view) {
    const deco = [];
    for (const { from, to } of view.visibleRanges) {
      for (let pos = from; pos <= to;) {
        const line = view.state.doc.lineAt(pos), d = hang(/^[\t ]*/.exec(line.text)[0], true);
        if (d) deco.push(d.range(line.from));
        pos = line.to + 1;
      }
    }
    this.decorations = Decoration.set(deco, true);
  }
}, { decorations: (v) => v.decorations });
