// Drag and drop with a finger: hold the sign of a list item, or the "-" of a heading, until it lifts.
import { isolateHistory } from "@codemirror/commands";
import { el } from "./dom.js";
import { host } from "./host.js";
import { lastLineOf, move, plan } from "./moving.js";

const HOLD = 280, SLOP = 9, EDGE = 64, STEP = 26; // ms, and pixels

// Call this for a touchstart on a handle. getSource gives { kind: "item" | "section", from }.
export function holdToDrag(event, view, getSource) {
  if (event.touches.length > 1) return;
  const handle = event.target, { clientX: x0, clientY: y0 } = event.touches[0];
  let drag = null;
  const timer = setTimeout(() => { drag = lift(view, getSource(), x0, y0); if (!drag) stop(); }, HOLD);
  const moving = (e) => {
    const t = e.touches[0];
    if (drag) { e.preventDefault(); drag.to(t.clientX, t.clientY); }
    else if (Math.hypot(t.clientX - x0, t.clientY - y0) > SLOP) stop(); // it is scrolling
  };
  const ended = (e) => {
    if (drag) { e.preventDefault(); drag.drop(); } // no click follows
    stop();
  };
  const stop = () => {
    clearTimeout(timer);
    drag?.end();
    drag = null;
    // On the handle itself: it keeps getting the touch even when scrolling takes it off the page.
    handle.removeEventListener("touchmove", moving);
    handle.removeEventListener("touchend", ended);
    handle.removeEventListener("touchcancel", stop);
  };
  handle.addEventListener("touchmove", moving, { passive: false });
  handle.addEventListener("touchend", ended);
  handle.addEventListener("touchcancel", stop);
}

function lift(view, source, x0, y0) {
  const { doc } = view.state, found = plan(view.state, source);
  if (!found) return null;
  host.tick?.(); // a short vibration
  const { block, stops } = found, scroller = view.scrollDOM;
  const ghost = document.body.appendChild(el("div", { className: `drag-ghost ${block.kind}`, textContent: block.title.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*`~]/g, "") || "…" }));
  const shade = scroller.appendChild(el("div", { className: "drag-shade" })), mark = scroller.appendChild(el("div", { className: "drag-mark" }));
  scroller.classList.add("dragging");
  let x = x0, y = y0, chosen = null, depth = block.depth, frame = 0;

  // Heights are measured from the top of the text.
  const top = (n) => view.lineBlockAt(doc.line(n).from).top, bottom = (n) => view.lineBlockAt(doc.line(n).to).bottom;
  const place = (node, at) => { node.style.top = `${at + view.documentTop - scroller.getBoundingClientRect().top + scroller.scrollTop}px`; };
  const spot = (s) => (s.before ? top(s.before.a) : s.after ? bottom(lastLineOf(block, s.after)) : bottom(doc.lines));

  const draw = () => {
    const at = y - view.documentTop, from = top(block.a), to = bottom(block.b);
    place(shade, from);
    shade.style.height = `${to - from}px`;
    const far = (s) => (s.home ? Math.max(0, from - at, at - to) : Math.abs(spot(s) - at));
    chosen = stops.reduce((best, s) => (far(s) < far(best) ? s : best));
    if (block.kind === "item" && !chosen.only) depth = Math.max(chosen.min, Math.min(chosen.max, block.depth + Math.round((x - x0) / STEP)));
    mark.hidden = chosen.home && (block.kind === "section" || chosen.only || depth === block.depth);
    place(mark, chosen.home ? from : spot(chosen));
    const text = view.contentDOM.getBoundingClientRect(), box = scroller.getBoundingClientRect();
    mark.style.left = `${text.left - box.left + (block.kind === "item" ? (depth - 1) * STEP : 0)}px`;
    mark.style.right = `${box.right - text.right}px`;
    ghost.style.transform = `translate(${Math.max(8, Math.min(x + 14, innerWidth - ghost.offsetWidth - 8))}px, ${y - 54}px)`;
  };
  // Near the top or the bottom, the text scrolls by.
  const roll = () => {
    const box = scroller.getBoundingClientRect(), over = Math.max(0, y - (box.bottom - EDGE)) - Math.max(0, box.top + EDGE - y);
    if (over) { scroller.scrollTop += Math.max(-16, Math.min(16, over / 3)); draw(); }
    frame = requestAnimationFrame(roll);
  };
  draw();
  frame = requestAnimationFrame(roll);

  return {
    to(nx, ny) { x = nx; y = ny; draw(); },
    drop() {
      if (view.state.doc !== doc) return; // the text changed meanwhile, for example by a sync
      const change = move(view.state, found, chosen, depth);
      if (change) view.dispatch({ ...change, annotations: isolateHistory.of("full") });
    },
    end() {
      cancelAnimationFrame(frame);
      ghost.remove(); shade.remove(); mark.remove();
      scroller.classList.remove("dragging");
    },
  };
}
