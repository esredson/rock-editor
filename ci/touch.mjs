// Temporary: finds out when Android shows its floating options in the editor.
import { execFileSync } from "node:child_process";
const ADB = process.env.ANDROID_HOME + "/platform-tools/adb", APP = "com.esredson.rockeditor";
const adb = (...a) => { try { return execFileSync(ADB, a, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); } catch (e) { return String(e.stdout || ""); } };
const sh = (c) => adb("shell", c), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0, waiting = new Map();
async function connect() {
  for (let i = 0; i < 20; i++) {
    sh(`am start -W -n ${APP}/.MainActivity`); await sleep(3000);
    const pid = sh(`pidof ${APP}`).trim(); if (!pid) continue;
    adb("forward", "tcp:9333", `localabstract:webview_devtools_remote_${pid}`);
    try {
      const [page] = await (await fetch("http://127.0.0.1:9333/json")).json();
      ws = new WebSocket(page.webSocketDebuggerUrl);
      await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
      ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d.result); };
      return;
    } catch (e) { console.log("connect", e.message); }
  }
  throw new Error("no page");
}
const send = (method, params) => new Promise((ok, no) => { const n = ++id; waiting.set(n, ok); ws.send(JSON.stringify({ id: n, method, params })); setTimeout(() => no(new Error("no answer")), 15000); });
const js = async (f, arg) => { const r = await send("Runtime.evaluate", { expression: `(${f})(${JSON.stringify(arg)})`, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result.value; };
const TOP = () => Number(/statusBars.*?frame=\[0,0\]\[\d+,(\d+)\]/.exec(sh("dumpsys window | grep -i statusbars"))?.[1] || 128);
function options() {
  const w = sh("dumpsys window windows").split("\n"), frames = [];
  w.forEach((l, i) => { if (/Window #.*PopupWindow/.test(l)) { const f = w.slice(i, i + 30).join(" ").match(/ frame=(\[\S+?\]\[\S+?\])/); frames.push(f?.[1]); } });
  sh("uiautomator dump --windows /sdcard/w.xml");
  const t = [...new Set([...adb("exec-out", "cat", "/sdcard/w.xml").matchAll(/text="(Cut|Copy|Paste|Select all)"/g)].map((m) => m[1]))];
  return `${t.join("/") || "NOTHING"} ${frames.join(" ")}`;
}
// Where the text of a line begins and ends, in screen pixels
const spot = (text) => js((t) => {
  const line = [...document.querySelectorAll(".cm-line")].find((l) => l.innerText.includes(t)), walk = document.createTreeWalker(line, 4);
  for (let n; (n = walk.nextNode());) {
    const i = n.data.indexOf(t); if (i < 0) continue;
    const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + t.length); const b = r.getBoundingClientRect();
    return { l: b.left * devicePixelRatio, r: b.right * devicePixelRatio, t: b.top * devicePixelRatio, b: b.bottom * devicePixelRatio, html: line.outerHTML };
  }
}, text);
const describe = () => js(() => { const s = getSelection(), n = (x, o) => x && `${x.nodeType === 3 ? "text" : x.className}:${o}`; return `${n(s.anchorNode, s.anchorOffset)} - ${n(s.focusNode, s.focusOffset)} "${s}"`; });
await connect();
const dy = 128;
async function clear() { // dialogs of the emulator itself
  for (let i = 0; i < 12; i++) {
    sh("uiautomator dump /sdcard/ui.xml"); const ui = adb("exec-out", "cat", "/sdcard/ui.xml");
    const w = /text="Wait"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(ui);
    if (w) { console.log("dialog:", /text="([^"]*responding[^"]*)"/.exec(ui)?.[1]); sh(`input tap ${(+w[1] + +w[3]) / 2} ${(+w[2] + +w[4]) / 2}`); await sleep(2000); continue; }
    if (ui.includes(`package="${APP}"`)) return;
    console.log("in front:", /package="([^"]*)"/.exec(ui)?.[1]); sh(`am start -n ${APP}/.MainActivity`); await sleep(3000);
  }
}
await clear(); console.log("status bar", dy, TOP(), sh("dumpsys window | grep -i statusbars | head -3"), await js(() => navigator.userAgent));
await js(() => document.querySelector("#new-file").click()); await sleep(1500);
await js(() => document.querySelector(".cm-content").focus()); 
await send("Input.insertText", { text: "plain words\n\n- first second\n- **bold** words\n- [link](a.md) text\n- \n\n## Heading here\n\n**strong** again\n\nend of it" }); await sleep(1500);
const BUF = ".cm-line span>.cm-widgetBuffer:nth-child(-n+3):nth-last-child(n+4){display:none}";
await js(() => { window.L = []; const c = Selection.prototype.collapse; Selection.prototype.collapse = function (...a) { L.push("script collapse " + new Error().stack.split("\n").slice(2, 9).map((x) => x.trim().split(" ")[1]).join("<")); return c.apply(this, a); };
  for (const e of ["mousedown", "click", "blur", "focus"]) document.addEventListener(e, (x) => L.push(e + " on " + (x.target.className ?? x.target.nodeName)), true); });
const took = () => js(() => L.splice(0).join(" | "));
const VARIANTS = { "1.4": "" };
const spot2 = (item, word) => js(([item, word]) => {
  const line = [...document.querySelectorAll(".cm-line")].find((l) => l.innerText.includes(item)), walk = document.createTreeWalker(line, 4);
  for (let n; (n = walk.nextNode());) { const i = n.data.indexOf(word); if (i < 0) continue;
    const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + word.length); const b = r.getBoundingClientRect(), d = devicePixelRatio;
    return { l: b.left * d, r: b.right * d, t: b.top * d, b: b.bottom * d }; }
}, [item, word]);
const away = async () => { const e = await spot("end of it"); sh(`input tap ${Math.round(e.r + 90)} ${Math.round(dy + (e.t + e.b) / 2)}`); await sleep(2200); };
for (const [name, css] of Object.entries(VARIANTS)) {
  console.log(`\n### ${name}`);
  await js((c) => { let s = document.querySelector("#variant") || document.head.appendChild(Object.assign(document.createElement("style"), { id: "variant" })); s.textContent = c; }, css);
  await clear();
  for (const word of ["EMPTY", "bold", "first", "link", "plain", "Heading", "strong"]) for (const second of ["same", "handle"]) {
    await away(); await took(); const a = word === "EMPTY" ? await js(() => { const b = document.querySelector(".r-bare .r-marker").getBoundingClientRect(), d = devicePixelRatio; return { l: (b.right + 8) * d, r: (b.right + 8) * d, t: b.top * d, b: b.bottom * d }; }) : await spot(word), y = Math.round(dy + (a.t + a.b) / 2);
    sh(`input tap ${Math.round(a.l + 3)} ${y}`); await sleep(1200); const d = await describe() + ' LOG ' + await took(), one = options();
    await away(); sh(`input tap ${Math.round(a.l + 3)} ${y}`); await sleep(1200);
    if (second === "same") sh(`input tap ${Math.round(a.l + 3)} ${y}`); else sh(`input tap ${Math.round(a.l + 1)} ${Math.round(dy + a.b + 28)}`);
    await sleep(1200);
    console.log(`cursor before ${word} (${Math.round(a.l)},${Math.round(a.b + dy)}), first tap: ${one} ${d}; then ${second}: ${options()} | ${await describe()}`);
  }
  for (const [item, last, first] of [["link text", "text", "link"], ["bold words", "words", "bold"], ["first second", "second", "first"], ["Heading here", "here", "Heading"], ["strong again", "again", "strong"]]) for (const past of [3, 30]) {
    await away();
    const c = await spot2(item, last), a = await spot2(item, first), cx = Math.round((c.l + c.r) / 2), cy = Math.round(dy + (c.t + c.b) / 2), hy = Math.round(dy + c.b + 26);
    sh(`input swipe ${cx} ${cy} ${cx} ${cy} 900`); await sleep(1800);
    const log = [await describe()];
    const from = Math.round(c.l - 14), to = Math.round(a.l - 14 - past);
    sh(`input motionevent DOWN ${from} ${hy}`); await sleep(150);
    for (let i = 1; i <= 7; i++) { sh(`input motionevent MOVE ${Math.round(from + (to - from) * i / 7)} ${hy}`); await sleep(120); log.push(await js(() => String(getSelection()))); }
    sh(`input motionevent UP ${to} ${hy}`); await sleep(1800);
    console.log(`handle to ${past}px before "${item}": ${options()} | ${await describe()} || ${log.join(" > ").replace(/\n/g, "/")}`);
  }
}
const doc = () => js(() => [...document.querySelectorAll(".cm-line")].map((l) => l.innerText.replace(/\n/g, "")).join(" / "));
const sign = (t, heading) => js(([t, heading]) => {
  const line = [...document.querySelectorAll(".cm-line")].find((l) => l.innerText.includes(t));
  const b = (heading ? [...document.querySelectorAll(".fold-buttons button")].find((x) => x.ariaLabel.endsWith(t)) : line.querySelector(".r-marker")).getBoundingClientRect();
  return { x: Math.round((heading ? b.left + b.width / 2 : b.left + 9) * devicePixelRatio), y: Math.round((b.top + b.height / 2) * devicePixelRatio) };
}, [t, heading]);
async function dragTo(from, y) {
  const at = (k, x, y) => sh(`input motionevent ${k} ${x} ${y}`);
  at("DOWN", from.x, from.y + dy); await sleep(700);
  for (let i = 1; i <= 5; i++) at("MOVE", from.x, Math.round(from.y + dy + (y - from.y) * i / 5));
  await sleep(200); console.log("  while dragging:", await js(() => `${document.querySelectorAll(".drag-ghost").length} ghost, selection "${getSelection()}"`));
  at("UP", from.x, y + dy); await sleep(700);
}
console.log(await doc());
await dragTo(await sign("first second"), (await sign("link text")).y + 24); console.log("dragged first below link:", await doc());
await dragTo(await sign("strong", false).catch(() => sign("Heading here", true)), (await sign("bold words")).y - 24); console.log("dragged Heading up:", await doc());
await js(() => document.querySelector("#undo").click()); console.log("undone:", await doc());
process.exit(0);
