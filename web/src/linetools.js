// The small icons beside the line with the cursor. Everything that acts on a line goes here:
// an extension gives lineActions a function (state, line) => [{ icon, label, on, run(view) }].
import { Facet } from "@codemirror/state";
import { ViewPlugin } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { icon } from "./dom.js";
import { canCollapse, folding } from "./folding.js";

export const lineActions = Facet.define();
const EACH = 36;

export const lineTools = ViewPlugin.fromClass(class {
  constructor(view) {
    this.view = view;
    this.box = view.scrollDOM.appendChild(document.createElement("div"));
    this.box.className = "line-tools";
    this.box.hidden = true;
    this.box.addEventListener("mousedown", (e) => e.preventDefault()); // keeps the keyboard open
    this.place();
  }
  update(u) {
    if (u.docChanged || u.selectionSet || u.focusChanged || u.geometryChanged || u.viewportChanged ||
        u.transactions.length || syntaxTree(u.startState) !== syntaxTree(u.state)) this.place();
  }
  place() {
    this.view.requestMeasure({
      key: this,
      read: (view) => {
        const { state } = view, line = state.doc.lineAt(state.selection.main.head);
        if (!view.hasFocus) return null;
        const actions = state.facet(lineActions).flatMap((f) => f(state, line));
        const at = actions.length && (view.coordsAtPos(line.from, 1) || view.coordsAtPos(line.to, -1));
        if (!at) return null;
        const box = view.scrollDOM.getBoundingClientRect(), text = view.contentDOM.getBoundingClientRect();
        const scroll = view.scrollDOM.scrollTop, middle = (at.top + at.bottom) / 2 - box.top + scroll;
        // The first icon stands beside the line, the others below it, or above it at the end of the screen.
        const top = middle - EACH / 2, rest = (actions.length - 1) * EACH;
        const up = rest > 0 && top + EACH + rest > scroll + box.height && top - rest >= scroll;
        const beside = !!state.field(folding, false) && canCollapse(state, line); // a heading has its "-" there already
        return { actions, beside, up, top: up ? top - rest : top, left: text.right - box.left };
      },
      write: (m) => {
        this.box.hidden = !m;
        if (!m) return;
        this.box.style.top = `${m.top}px`;
        this.box.style.left = `${m.left}px`;
        this.actions = m.actions;
        this.box.classList.toggle("beside", m.beside);
        this.box.classList.toggle("up", m.up);
        const look = m.actions.map((a) => `${a.icon}|${a.label}|${!!a.on}`).join("\n");
        if (look === this.look) return;
        this.look = look;
        this.box.replaceChildren(...m.actions.map((a, i) => {
          const b = document.createElement("button");
          b.type = "button";
          b.className = a.on ? "on" : "";
          b.setAttribute("aria-label", a.label);
          b.append(icon(a.icon));
          b.addEventListener("click", () => this.actions[i].run(this.view));
          return b;
        }));
      },
    });
  }
  destroy() { this.box.remove(); }
});
