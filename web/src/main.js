import { Compartment, EditorState, Text } from "@codemirror/state";
import { EditorView, keymap, placeholder } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { indentUnit, syntaxTree } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { liveMarkdown, rawLine, setRawLine } from "./livemd.js";
import { codeColors, extensionOf, isMarkdown, isTextFile, languageFor, languages } from "./languages.js";
import { baseName, isWeb, linkAt, linkTo, placeOf, resolveLink, targetBeingTyped } from "./links.js";
import { host, ask as call } from "./host.js";
import { WELCOME } from "./welcome.js";

const $ = (id) => document.getElementById(id);
const ICON = {
  close: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13"/></svg>',
  out: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5H5v14h14v-4M13 5h6v6M19 5l-9 9"/></svg>',
  file: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h8l4 4v12H6zM14 4v4h4"/></svg>',
  folder: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 18V6.5h5.5l2 2.5H20v9z"/></svg>',
};
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids.filter(Boolean));
  return node;
};
const icon = (name) => { const t = document.createElement("template"); t.innerHTML = ICON[name]; return t.content; };

/* ---------- open files ---------- */

let tabs = [], active = null, recents = [], view, nextId = 1;

const syntax = new Compartment();
const syntaxFor = (name) => {
  if (isMarkdown(name)) return [markdown({ base: markdownLanguage, codeLanguages: languages, addKeymap: false }), liveMarkdown];
  return [EditorView.editorAttributes.of({ class: "plain" }), languageFor(name)?.support || []];
};

const makeState = (text, name, cursor = 0) => EditorState.create({
  doc: text,
  selection: { anchor: Math.min(cursor, text.length) },
  extensions: [
    syntax.of(syntaxFor(name)),
    codeColors, history(), indentUnit.of("  "), EditorView.lineWrapping,
    placeholder("Start writing"),
    keymap.of([
      { key: "Mod-s", run: () => (save(active), true) },
      { key: "Mod-o", run: () => (pickAndOpen(), true) },
      { key: "Mod-n", run: () => (newFile(), true) },
      ...defaultKeymap, ...historyKeymap, indentWithTab,
    ]),
    EditorView.contentAttributes.of({ spellcheck: "true", autocapitalize: "sentences", autocorrect: "on", "aria-label": "Text" }),
    EditorView.updateListener.of(onUpdate),
  ],
});

const stateOf = (tab) => (tab === active && view ? view.state : tab.state);
const textOf = (tab) => stateOf(tab).doc.toString();
const isChanged = (tab) => !stateOf(tab).doc.eq(tab.saved);
const toText = (s) => Text.of(s.split("\n"));

function addTab({ uri = null, name, text = "", saved = text, charset = "UTF-8", eol = "\n", cursor = 0 }) {
  const tab = { id: nextId++, uri, name, charset, eol, saved: toText(saved), state: makeState(text, name, cursor), scroll: 0 };
  tabs.push(tab);
  return tab;
}

function show(tab) {
  if (active === tab) return;
  if (active && tabs.includes(active)) {
    if (view.state.field(rawLine, false) >= 0) view.dispatch({ effects: setRawLine.of(-1) });
    active.state = view.state;
    active.scroll = view.scrollDOM.scrollTop;
  }
  active = tab;
  const hadFocus = view.hasFocus;
  view.setState(tab.state);
  requestAnimationFrame(() => { if (active === tab) view.scrollDOM.scrollTop = tab.scroll; });
  if (!hadFocus) view.contentDOM.blur();
  drawTabs();
  drawLinkBar();
  remember();
}

const untitled = () => {
  const used = new Set(tabs.map((t) => t.name));
  let name = "Untitled", n = 2;
  while (used.has(name)) name = `Untitled ${n++}`;
  return name;
};

function newFile() {
  closeMenu();
  show(addTab({ name: untitled() }));
  view.focus();
}

function replaceText(tab, text) {
  const change = { changes: { from: 0, to: stateOf(tab).doc.length, insert: text } };
  tab.saved = toText(text);
  if (tab === active) view.dispatch(change);
  else tab.state = tab.state.update(change).state;
}

function rename(tab, name) {
  if (tab.name === name) return;
  tab.name = name;
  const effects = syntax.reconfigure(syntaxFor(name));
  if (tab === active) view.dispatch({ effects });
  else tab.state = tab.state.update({ effects }).state;
}

// Files keep the line endings they came with.
const fromDisk = (raw) => ({ text: raw.replace(/\r\n?/g, "\n"), eol: /\r\n/.test(raw) ? "\r\n" : "\n" });

async function openUri(uri, hint) {
  closeMenu();
  const known = tabs.find((t) => t.uri === uri);
  if (known) { show(known); return true; }
  const info = await call("info", uri);
  const name = info.name || hint || baseName(uri);
  if (!info.error && !isTextFile(name, info.mime) && info.mime && info.mime !== "application/octet-stream") {
    host.openExternal(uri, info.mime);
    return true;
  }
  const file = info.error ? info : await call("read", uri);
  if (file.error === "binary") { host.openExternal(uri, info.mime || "*/*"); return true; }
  if (file.error) {
    recents = recents.filter((r) => r.uri !== uri);
    remember();
    toast(file.error === "size" ? `${name} is too big to open here.` : `Can't open ${name}. It may have been moved or deleted.`);
    return false;
  }
  const again = tabs.find((t) => t.uri === uri); // opened meanwhile by a double tap
  if (again) { show(again); return true; }
  // An untouched blank tab makes room for the file.
  const blank = active && !active.uri && view.state.doc.length === 0 && !isChanged(active) ? active : null;
  const { text, eol } = fromDisk(file.text);
  const tab = addTab({ uri, name, text, charset: file.charset, eol });
  if (blank) {
    tabs = tabs.filter((t) => t !== tab);
    tabs.splice(tabs.indexOf(blank), 1, tab);
  }
  noteRecent(tab);
  show(tab);
  return true;
}

async function pickAndOpen() {
  const picked = await call("pickOpen", active?.uri || "");
  if (picked.uri) await openUri(picked.uri, picked.name);
}

/* ---------- saving ---------- */

async function save(tab) {
  if (!tab || tab.saving) return false;
  if (!tab.uri) return saveAs(tab);
  tab.saving = true;
  try {
    // Someone else may have changed the file since it was opened.
    const disk = await call("read", tab.uri);
    if (!disk.error && !toText(fromDisk(disk.text).text).eq(tab.saved)) {
      const choice = await question(`${tab.name} changed outside Rock`, "The file is no longer the one you opened. Which version do you want to keep?", [
        ["mine", "Save my version", true], ["theirs", "Load the other version"], ["", "Cancel"],
      ]);
      if (choice === "theirs") { replaceText(tab, fromDisk(disk.text).text); drawTabs(); remember(); }
      if (choice !== "mine") return false;
    }
    return await write(tab, tab.uri);
  } finally {
    tab.saving = false;
  }
}

async function write(tab, uri) {
  const text = textOf(tab);
  const result = await call("write", uri, tab.eol === "\n" ? text : text.replace(/\n/g, tab.eol), tab.charset);
  if (result.error) {
    const again = await question(`Can't save ${tab.name}`, "Rock may only read this file, or its folder is gone. You can keep your text as a new file.", [
      ["as", "Save as a new file", true], ["", "Cancel"],
    ]);
    return again ? saveAs(tab) : false;
  }
  tab.charset = result.charset || tab.charset;
  tab.saved = toText(text);
  noteRecent(tab);
  drawTabs();
  remember();
  return true;
}

async function saveAs(tab) {
  let name = tab.name;
  if (!tab.uri && /^Untitled/.test(name)) {
    const first = textOf(tab).split("\n").find((l) => l.trim()) || "";
    name = first.replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 40).trim() || name;
  }
  if (!extensionOf(name)) name += ".md";
  const picked = await call("pickSave", name);
  if (!picked.uri) return false;
  tabs = tabs.filter((t) => t === tab || t.uri !== picked.uri);
  if (!(await write(tab, picked.uri))) return false;
  tab.uri = picked.uri;
  rename(tab, picked.name || name);
  noteRecent(tab);
  drawTabs();
  drawLinkBar();
  remember();
  return true;
}

async function closeTab(tab) {
  if (isChanged(tab)) {
    show(tab);
    const choice = await question(`Save changes to ${tab.name}?`, "Your changes are lost if you don't save them.", [
      ["save", "Save", true], ["drop", "Don't save"], ["", "Cancel"],
    ]);
    if (!choice || (choice === "save" && !(await save(tab)))) return;
  }
  const at = tabs.indexOf(tab);
  if (at < 0) return;
  tabs.splice(at, 1);
  if (!tabs.length) addTab({ name: untitled() });
  if (active === tab) show(tabs[Math.min(at, tabs.length - 1)]);
  drawTabs();
  remember();
}

/* ---------- tabs ---------- */

function drawTabs() {
  const bar = $("tabs");
  bar.replaceChildren(...tabs.map((tab) => {
    const on = tab === active, changed = isChanged(tab);
    const label = el("button", { type: "button", onclick: () => show(tab) },
      el("span", { className: "name", textContent: tab.name }),
      changed && el("span", { className: "star", textContent: "*" }));
    label.setAttribute("role", "tab");
    label.setAttribute("aria-selected", String(on));
    label.setAttribute("aria-label", tab.name + (changed ? ", changed" : ""));
    const close = on && el("button", { type: "button", className: "close", onclick: () => closeTab(tab) }, icon("close"));
    if (close) close.setAttribute("aria-label", `Close ${tab.name}`);
    tab.changed = changed;
    return el("div", { className: on ? "tab on" : "tab" }, label, close);
  }));
  const tabNow = bar.children[tabs.indexOf(active)];
  if (tabNow) {
    const a = tabNow.offsetLeft - bar.offsetLeft, b = a + tabNow.offsetWidth;
    if (a < bar.scrollLeft) bar.scrollLeft = a;
    else if (b > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = b - bar.clientWidth;
  }
  $("save").disabled = !active || !active.changed;
}

function onUpdate(u) {
  if (u.docChanged) {
    if (active && isChanged(active) !== active.changed) drawTabs();
    remember();
  }
  if (u.docChanged || u.selectionSet || u.focusChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) drawLinkBar();
}

/* ---------- links ---------- */

function drawLinkBar() {
  const bar = $("link-bar");
  const hide = () => { bar.hidden = true; };
  if (!view || !active || !isMarkdown(active.name) || !view.hasFocus) return hide();
  const { state } = view;
  const button = (iconName, label, cls, onclick) => {
    const b = el("button", { type: "button", className: cls, onclick }, icon(iconName), el("span", { textContent: label }));
    b.onmousedown = (e) => e.preventDefault(); // keeps the keyboard open
    return b;
  };

  const typing = targetBeingTyped(state);
  if (typing && !isWeb(typing.query)) {
    const q = baseName(typing.query).toLowerCase();
    const files = recents.filter((r) => r.uri !== active.uri && r.name.toLowerCase().includes(q)).slice(0, 6);
    bar.replaceChildren(
      button("folder", "Choose a file", "main", chooseLinkFile),
      ...files.map((r) => button("file", r.name, "", () => insertLink(r.uri, r.name))));
    bar.hidden = false;
    return;
  }
  const link = state.selection.main.empty && linkAt(state, state.selection.main.head);
  if (!link) return hide();
  const web = isWeb(link.url);
  bar.replaceChildren(
    el("div", { className: "where", textContent: web ? link.url.replace(/^(https?:\/\/|mailto:|tel:)/i, "") : baseName(link.url) }),
    button(web ? "out" : "file", web ? "Open link" : "Open file", "main", () => followLink(link.url)));
  bar.hidden = false;
}

async function chooseLinkFile() {
  const tab = active;
  const picked = await call("pickOpen", tab.uri || "");
  if (picked.uri && active === tab) insertLink(picked.uri, picked.name);
}

function insertLink(uri, name) {
  const t = targetBeingTyped(view.state);
  if (!t) return;
  const changes = [{ from: t.from, to: t.to, insert: linkTo(uri, active.uri) + (t.closed ? "" : ")") }];
  if (!t.label) changes.unshift({ from: t.labelAt, insert: name.replace(/\.[^.]+$/, "").replace(/[[\]]/g, "") });
  const set = view.state.changes(changes);
  view.dispatch({
    changes: set, selection: { anchor: set.mapPos(t.to, 1) + (t.closed ? 1 : 0) },
    effects: setRawLine.of(view.state.doc.lineAt(t.from).from), userEvent: "input.complete", scrollIntoView: true,
  });
  view.focus();
  noteRecent({ uri, name });
}

async function followLink(url) {
  if (isWeb(url)) { host.openExternal(/^www\./i.test(url) ? "https://" + url : url, ""); return; }
  if (url.startsWith("#")) return goToHeading(url.slice(1));
  const target = resolveLink(url, active.uri), name = baseName(url);
  if (target && (tabs.some((t) => t.uri === target) || (await call("info", target)).name)) return openUri(target, name);
  const same = recents.filter((r) => r.name === name);
  if (!target && same.length === 1) return openUri(same[0].uri, name);
  // Android lets an app read a file only after the person has picked it once.
  const go = await question(`Find ${name}`, "Android needs you to pick this file once. After that, the link opens it directly.", [
    ["pick", "Find the file", true], ["", "Cancel"],
  ]);
  if (!go) return;
  const picked = await call("pickOpen", target || active.uri || "");
  if (picked.uri) await openUri(picked.uri, picked.name);
}

function goToHeading(slug) {
  const wanted = decodeURIComponent(slug).toLowerCase();
  const { doc } = view.state;
  for (let i = 1; i <= doc.lines; i++) {
    const line = doc.line(i), m = /^#{1,6}\s+(.+)/.exec(line.text);
    if (m && m[1].toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, "").trim().replace(/\s+/g, "-") === wanted) {
      view.dispatch({ selection: { anchor: line.to }, effects: EditorView.scrollIntoView(line.from, { y: "start", yMargin: 16 }) });
      return;
    }
  }
  toast("No heading with that name in this file.");
}

/* ---------- menu ---------- */

function noteRecent({ uri, name }) {
  if (!uri) return;
  recents = [{ uri, name, at: Date.now() }, ...recents.filter((r) => r.uri !== uri)].slice(0, 30);
  remember();
}

const day = (at) => {
  const start = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(new Date(at))) / 864e5);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return days < 7 ? `${days} days ago` : new Date(at).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" });
};

function openMenu() {
  view.contentDOM.blur();
  $("recent").replaceChildren(...(recents.length
    ? recents.map((r) => el("li", {}, el("button", { type: "button", onclick: () => openUri(r.uri, r.name) },
      el("b", { textContent: r.name }),
      el("small", { textContent: `${placeOf(r.uri)}, ${day(r.at)}` }))))
    : [el("p", { textContent: "Files you open or save show up here." })]));
  $("menu").inert = false;
  $("menu").classList.add("on");
  $("menu").scrollTop = 0;
  $("menu-open").setAttribute("aria-expanded", "true");
  scrim(true);
  $("open-file").focus({ preventScroll: true });
}

function closeMenu() {
  if (!$("menu").classList.contains("on")) return false;
  $("menu").classList.remove("on");
  $("menu").inert = true;
  $("menu-open").setAttribute("aria-expanded", "false");
  scrim(false);
  return true;
}

let scrimTimer;
function scrim(on) {
  clearTimeout(scrimTimer);
  const s = $("scrim");
  if (on) { s.hidden = false; s.offsetWidth; s.classList.add("on"); return; }
  s.classList.remove("on");
  scrimTimer = setTimeout(() => { s.hidden = true; }, 200);
}

/* ---------- questions and notices ---------- */

let answer = null;
function question(title, text, choices) {
  answer?.("");
  closeMenu();
  view.contentDOM.blur();
  return new Promise((resolve) => {
    answer = (value) => {
      answer = null;
      $("sheet").hidden = true;
      scrim(false);
      resolve(value);
    };
    $("sheet").replaceChildren(
      el("h2", { id: "sheet-title", textContent: title }), el("p", { textContent: text }),
      ...choices.map(([value, label, main]) => el("button", { type: "button", className: main ? "main" : "", textContent: label, onclick: () => answer(value) })));
    $("sheet").hidden = false;
    scrim(true);
    $("sheet").querySelector("button").focus({ preventScroll: true });
  });
}

let toastTimer;
function toast(text) {
  $("toast").textContent = text;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").hidden = true; }, 4000);
}

/* ---------- remembering open files, unsaved text included ---------- */

let rememberTimer = 0;
function remember() {
  if (!rememberTimer) rememberTimer = setTimeout(flush, 600);
}
function flush() {
  clearTimeout(rememberTimer);
  rememberTimer = 0;
  if (!view || !active) return;
  host.saveSession(JSON.stringify({
    v: 1, active: tabs.indexOf(active), recents,
    tabs: tabs.map((t) => ({
      uri: t.uri, name: t.name, charset: t.charset, eol: t.eol, cursor: stateOf(t).selection.main.head,
      text: textOf(t), saved: isChanged(t) ? t.saved.toString() : undefined,
    })),
  }));
}

// Files changed elsewhere while Rock was away are read again, unless they have changes here.
async function refresh() {
  for (const tab of [...tabs]) {
    if (!tab.uri || tab.saving || isChanged(tab)) continue;
    const disk = await call("read", tab.uri);
    if (disk.error || isChanged(tab) || !tabs.includes(tab)) continue;
    const { text, eol } = fromDisk(disk.text);
    if (!toText(text).eq(tab.saved)) { replaceText(tab, text); tab.eol = eol; }
  }
  drawTabs();
}

/* ---------- start ---------- */

function start() {
  setTheme(host.isDark());
  let session = null;
  try { session = JSON.parse(host.loadSession() || "null"); } catch { /* start fresh */ }
  if (session) {
    recents = session.recents || [];
    for (const t of session.tabs || []) addTab(t);
  } else {
    addTab({ name: "Welcome", text: WELCOME });
  }
  if (!tabs.length) addTab({ name: untitled() });
  view = new EditorView({ parent: $("editor"), state: tabs[0].state });
  show(tabs[session?.active] || tabs[0]);

  $("menu-open").onclick = openMenu;
  $("open-file").onclick = () => { closeMenu(); pickAndOpen(); };
  $("new-file").onclick = newFile;
  $("save").onclick = () => save(active);
  $("save").onmousedown = (e) => e.preventDefault();
  $("scrim").onclick = () => (answer ? answer("") : closeMenu());
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") back(); });
  // When the keyboard opens, keep the cursor above it.
  new ResizeObserver(() => {
    if (view.hasFocus) view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head, { yMargin: 28 }) });
  }).observe($("editor"));
  document.addEventListener("visibilitychange", () => (document.hidden ? flush() : refresh()));
  if (session) refresh();
  host.ready();
}

function setTheme(dark) { document.documentElement.dataset.theme = dark ? "dark" : "light"; }

// The phone's back button: true when Rock used it.
function back() {
  if (answer) { answer(""); return true; }
  if (closeMenu()) return true;
  if (view.state.field(rawLine, false) >= 0) { view.dispatch({ effects: setRawLine.of(-1) }); return true; }
  return false;
}

Object.assign(window.Rock, { back, flush, setTheme, open: openUri });
start();
