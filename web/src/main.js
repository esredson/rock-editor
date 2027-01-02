import { Compartment, EditorState, Text, Transaction } from "@codemirror/state";
import { EditorView, keymap, placeholder } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab, redo, redoDepth, undo, undoDepth } from "@codemirror/commands";
import { indentUnit } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { liveMarkdown, rawLine, setRawLine, shownFor } from "./livemd.js";
import { allHeadings, collapsedKeys, folding, headingFor, withCollapsed } from "./folding.js";
import { lineActions } from "./linetools.js";
import { forgetWidths, hangPlain } from "./hanging.js";
import { nextMatch, search, searchCount, setSearch, showMatch } from "./search.js";
import { codeColors, extensionOf, isMarkdown, isTextFile, languageFor, languages } from "./languages.js";
import { baseName, driveId, isWeb, linkAt, linkTo, placeOf, resolveLink, targetBeingTyped } from "./links.js";
import { host, ask as call } from "./host.js";
import { CHARACTERS, FIRST_CHARACTERS } from "./characters.js";
import { WELCOME } from "./welcome.js";
import { $, el, icon } from "./dom.js";
import { fromDisk, toDisk } from "./text.js";
import * as drive from "./drive.js";
import { browse, browserBack, setupHelp, startBrowser } from "./browser.js";

/* ---------- open files ---------- */

let tabs = [], active = null, recents = [], view, nextId = 1;
let usedChars = []; // the special characters used last, newest first
let collapsed = {}; // the collapsed headings of every file, by its address

// A line of "===" or "---" under some text would make that text a heading. Nobody expects that from a
// separator line, so only "#" makes headings here.
const ATX_ONLY = { remove: ["SetextHeading"] };

const syntax = new Compartment();
const syntaxFor = (name) => {
  if (isMarkdown(name)) return [markdown({ base: markdownLanguage, codeLanguages: languages, addKeymap: false, extensions: ATX_ONLY }), liveMarkdown, lineActions.of(linkActions)];
  return [EditorView.editorAttributes.of({ class: "plain" }), hangPlain, languageFor(name)?.support || []];
};

const makeState = (text, name, cursor = 0) => EditorState.create({
  doc: text,
  selection: { anchor: Math.min(cursor, text.length) },
  extensions: [
    syntax.of(syntaxFor(name)),
    codeColors, search, history(), indentUnit.of("  "), EditorView.lineWrapping,
    placeholder("Start writing"),
    keymap.of([
      { key: "Mod-f", run: () => (openSearch(), true) },
      { key: "Mod-Shift-s", run: () => (saveAs(active), true) },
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

function addTab({ uri = null, name, text = "", saved = text, charset = "UTF-8", eol = "\n", cursor = 0, folds }) {
  const state = withCollapsed(makeState(text, name, cursor), collapsed[uri] || folds);
  const tab = { id: nextId++, uri, name, charset, eol, saved: toText(saved), state, scroll: 0 };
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
  if (!$("find").hidden) view.dispatch({ effects: setSearch.of($("find-text").value) });
  requestAnimationFrame(() => { if (active === tab) view.scrollDOM.scrollTop = tab.scroll; });
  if (!hadFocus) view.contentDOM.blur();
  drawTabs();
  drawBar();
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

// Changes only the part that differs, so the cursor stays where it was.
function replaceText(tab, text) {
  const old = textOf(tab);
  let from = 0, end = 0;
  const most = Math.min(old.length, text.length);
  while (from < most && old[from] === text[from]) from++;
  while (end < most - from && old[old.length - 1 - end] === text[text.length - 1 - end]) end++;
  const change = {
    changes: { from, to: old.length - end, insert: text.slice(from, text.length - end) },
    annotations: Transaction.addToHistory.of(false),
  };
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

async function openUri(uri, hint) {
  closeMenu();
  if (driveId(uri)) return openDrive(driveId(uri), hint);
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
  const { text, eol } = fromDisk(file.text);
  showNew({ uri, name, text, charset: file.charset, eol });
  return true;
}

function showNew(file) {
  // An untouched blank tab makes room for the file.
  const blank = active && !active.uri && view.state.doc.length === 0 && !isChanged(active) ? active : null;
  const tab = addTab(file);
  if (blank) {
    tabs = tabs.filter((t) => t !== tab);
    tabs.splice(tabs.indexOf(blank), 1, tab);
  }
  noteRecent(tab);
  show(tab);
}

const driveTab = (id) => tabs.find((t) => t.uri === `gdrive:${id}`);
const copyOf = (tab) => (tab?.uri?.startsWith("gdrive:") ? drive.copies.get(tab.uri.slice(7)) : null);

// Opens the copy on the phone when there is one, so it works offline, and then syncs it.
async function openDrive(id, hint) {
  const open = driveTab(id);
  if (open) { show(open); drive.sync(id); return true; }
  const had = drive.copies.has(id);
  if (!had) toast(`Getting ${hint || "the file"} from Google Drive…`, 30000);
  try {
    const copy = await drive.fetchCopy(id, true);
    $("toast").hidden = true;
    if (copy.other) { host.openExternal(copy.other.link, ""); return true; }
    if (driveTab(id)) show(driveTab(id));
    else showNew({ uri: `gdrive:${id}`, name: copy.name, text: copy.text, saved: copy.base });
    if (had) drive.sync(id);
    return true;
  } catch (e) {
    $("toast").hidden = true;
    explain(e);
    return false;
  }
}

async function chooseDrive() {
  closeMenu();
  view.contentDOM.blur();
  const file = await browse("open");
  if (file) openDrive(file.id, file.name);
}

// Says what went wrong with Google Drive, or helps to finish the setup.
async function explain({ code, detail }, again) {
  if (code !== "setup" && code !== "api-off") return toast(drive.PROBLEMS[code] || `${drive.PROBLEMS.failed} ${detail || ""}`);
  if (await question("", "", [...(again ? [["again", "Try again", true]] : []), ["", "Close", !again]], setupHelp({ code, detail }))) again();
}

async function pickAndOpen() {
  const picked = await call("pickOpen", active?.uri || "");
  if (picked.uri) await openUri(picked.uri, picked.name);
}

/* ---------- saving ---------- */

// Files on the phone save themselves after a pause in the typing. This never asks anything: when it
// isn't safe, the save icon gets a red mark, and tapping it explains.
const AFTER_TYPING = 2000, AT_MOST = 15000;

function saveSoon(tab) {
  if (!tab.uri || copyOf(tab) || tab.problem) return;
  tab.since ||= Date.now();
  clearTimeout(tab.timer);
  tab.timer = setTimeout(() => autosave(tab), Math.max(0, Math.min(AFTER_TYPING, tab.since + AT_MOST - Date.now())));
}

async function autosave(tab) {
  clearTimeout(tab.timer);
  tab.since = 0;
  if (!tab.uri || copyOf(tab) || tab.problem || tab.saving || !tabs.includes(tab) || !isChanged(tab)) return;
  tab.saving = true;
  try {
    const disk = await call("read", tab.uri);
    if (!disk.error && !toText(fromDisk(disk.text).text).eq(tab.saved)) tab.problem = "changed";
    else if (!(await store(tab, tab.uri))) tab.problem = "denied";
  } finally {
    tab.saving = false;
  }
  if (tab.problem && tab.told !== tab.problem) toast(tab.problem === "changed" ? `${tab.name} changed outside Rock. Tap the save icon to choose a version.` : `${tab.name} can't be saved here. Tap the save icon.`);
  tab.told = tab.problem;
  drawTabs();
  if (!tab.problem && isChanged(tab)) saveSoon(tab); // typed meanwhile
}

const idle = async (tab) => { while (tab.saving) await new Promise((done) => setTimeout(done, 30)); };

async function save(tab) {
  if (!tab) return false;
  if (copyOf(tab)) return syncNow(tab);
  if (!tab.uri) return saveAs(tab);
  await idle(tab);
  clearTimeout(tab.timer);
  tab.saving = true;
  tab.problem = "";
  try {
    // Someone else may have changed the file since it was opened.
    const disk = await call("read", tab.uri);
    if (!disk.error && !toText(fromDisk(disk.text).text).eq(tab.saved)) {
      const choice = await question(`${tab.name} changed outside Rock`, "The file is no longer the one you opened. Which version do you want to keep?", [
        ["mine", "Save my version", true], ["theirs", "Load the other version"], ["", "Cancel"],
      ]);
      if (choice === "theirs") { replaceText(tab, fromDisk(disk.text).text); remember(); }
      if (!choice) tab.problem = "changed";
      if (choice !== "mine") { drawTabs(); return false; }
    }
    return await write(tab, tab.uri);
  } finally {
    tab.saving = false;
  }
}

// Writes the text. False when that isn't possible.
async function store(tab, uri) {
  const text = textOf(tab);
  const result = await call("write", uri, toDisk(text, tab.eol), tab.charset);
  if (result.error) return false;
  tab.charset = result.charset || tab.charset;
  tab.saved = toText(text);
  tab.problem = "";
  remember();
  return true;
}

async function write(tab, uri) {
  if (!(await store(tab, uri))) {
    if (tab.uri === uri) tab.problem = "denied";
    drawTabs();
    const again = await question(`Can't save ${tab.name}`, "Rock may only read this file, or its folder is gone. You can keep your text as a new file.", [
      ["as", "Save as a new file", true], ["", "Cancel"],
    ]);
    tab.saving = false; // saving there is over; saveAs starts again
    return again ? saveAs(tab) : false;
  }
  if (tab.uri === uri) noteRecent(tab);
  drawTabs();
  remember();
  return true;
}

// The sync icon was tapped: try now, and say why if it doesn't work.
async function syncNow(tab) {
  const copy = copyOf(tab), before = copy.problem;
  if (before !== "conflict" && before !== "gone" && before !== "readonly") await drive.sync(copy.id, { interactive: true });
  const { problem } = copy;
  if (problem === "conflict") {
    const choice = await question(`${copy.name} also changed in Google Drive`, "It was changed here and somewhere else since the last sync. Which version do you want to keep? Google Drive keeps the older ones in the file's version history.", [
      ["mine", "Keep the version on this phone", true], ["theirs", "Take the version in Google Drive"], ["", "Decide later"],
    ]);
    if (!choice) return false;
    await drive.sync(copy.id, { interactive: true, keepMine: choice === "mine", takeTheirs: choice === "theirs" });
    if (copy.problem) explain({ code: copy.problem, detail: copy.detail });
  } else if (problem === "gone" || problem === "readonly") {
    const choice = await question(`Can't sync ${copy.name}`, `${drive.PROBLEMS[problem]} Your text is safe on this phone.`, [
      ["as", "Save as a new file", true], ["again", "Try again"], ["", "Cancel"],
    ]);
    if (choice === "as") return saveAs(tab);
    if (choice === "again") {
      await drive.sync(copy.id, { interactive: true });
      if (copy.problem) explain({ code: copy.problem, detail: copy.detail });
    }
  } else if (problem) explain({ code: problem, detail: copy.detail }, () => syncNow(tab));
  return !copy.problem;
}

const suggestedName = (tab) => {
  let name = tab.name;
  if (!tab.uri && /^Untitled/.test(name)) {
    const first = textOf(tab).split("\n").find((l) => l.trim()) || "";
    name = first.replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 40).trim() || name;
  }
  return extensionOf(name) ? name : name + ".md";
};

async function saveAs(tab) {
  const where = await question("Where do you want to save it?", "", [["phone", "On this phone", true], ["drive", "In Google Drive"], ["", "Cancel"]]);
  const old = copyOf(tab);
  await idle(tab);
  clearTimeout(tab.timer);
  let saved = false;
  if (where === "phone") saved = await saveOnPhone(tab);
  if (where === "drive") saved = await saveInDrive(tab);
  if (!saved) return false;
  if (old) { // this tab is the new file now; the old one stays in Google Drive as it was last synced
    if (old.problem === "gone") recents = recents.filter((r) => r.uri !== `gdrive:${old.id}`);
    if (tab.uri !== `gdrive:${old.id}`) drive.forget(old.id);
  }
  tab.problem = "";
  noteRecent(tab);
  drawTabs();
  flush();
  return true;
}

async function saveOnPhone(tab) {
  const name = suggestedName(tab);
  const picked = await call("pickSave", name);
  if (!picked.uri) return false;
  tabs = tabs.filter((t) => t === tab || t.uri !== picked.uri);
  if (!(await write(tab, picked.uri))) return false;
  tab.uri = picked.uri;
  rename(tab, picked.name || name);
  return true;
}

async function saveInDrive(tab) {
  const copy = await browse("save", { name: suggestedName(tab), text: () => textOf(tab) });
  if (!copy) return false;
  tab.uri = `gdrive:${copy.id}`;
  tab.saved = toText(copy.base);
  rename(tab, copy.name);
  drive.sync(copy.id);
  return true;
}

async function closeTab(tab) {
  const copy = copyOf(tab);
  if (!copy && tab.uri) {
    await idle(tab);
    await autosave(tab);
  }
  if (copy && isChanged(tab)) { // nothing is lost: the copy stays and keeps syncing
    drive.keep(copy);
    drive.sync(copy.id).then(() => { if (copy.problem) toast(`${copy.name} isn't synced yet. It's in the menu, with its changes.`); });
  } else if (isChanged(tab)) {
    show(tab);
    const choice = await question(`Save changes to ${tab.name}?`, "Your changes are lost if you don't save them.", [
      ["save", "Save", true], ["drop", "Don't save"], ["", "Cancel"],
    ]);
    if (!choice || (choice === "save" && !(await save(tab)))) return;
  }
  const at = tabs.indexOf(tab);
  if (at < 0) return;
  noteCollapsed(tab);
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
      el("span", { className: "name", textContent: tab.name }));
    label.setAttribute("role", "tab");
    label.setAttribute("aria-selected", String(on));
    label.setAttribute("aria-label", tab.name);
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
  drawSave();
}

// The save icon: a disk for files on the phone, the sync status for files in Google Drive.
const SYNC_LABEL = {
  synced: "Synced with Google Drive. Sync again", waiting: "Waiting to sync. Sync now",
  syncing: "Syncing with Google Drive", failed: "Not synced. Try again",
};
function drawSave() {
  const button = $("save"), copy = copyOf(active), kind = copy ? "sync" : "disk";
  if (button.dataset.icon !== kind) { button.replaceChildren(icon(kind)); button.dataset.icon = kind; }
  if (copy) button.dataset.sync = copy.running || copy.problem ? drive.stateOf(copy) : active.changed ? "waiting" : "synced";
  else delete button.dataset.sync;
  const failed = copy ? button.dataset.sync === "failed" : !!active?.problem;
  button.classList.toggle("failed", failed);
  button.setAttribute("aria-label", copy ? SYNC_LABEL[button.dataset.sync] : failed ? "Not saved. See why" : "Save");
  button.disabled = !active || (!copy && !active.changed && !failed);
}

function onUpdate(u) {
  if (u.docChanged) {
    if (active && isChanged(active) !== active.changed) drawTabs();
    const copy = copyOf(active);
    if (copy && !replacing) drive.edited(copy);
    if (!copy && active?.changed) saveSoon(active);
    remember();
  }
  if (u.startState.field(folding, false) !== u.state.field(folding, false)) remember();
  if (active) drawBar();
}

/* ---------- the bar at the bottom ---------- */

function drawBar() {
  const { state } = view, at = state.doc.lineAt(state.selection.main.head).number, of = state.doc.lines;
  if ($("place").textContent !== `${at}/${of}`) {
    $("place").textContent = `${at}/${of}`;
    $("place").setAttribute("aria-label", `Line ${at} of ${of}`);
  }
  $("undo").disabled = !undoDepth(state);
  $("redo").disabled = !redoDepth(state);
  if (!$("find").hidden) drawCount();
}

/* ---------- search ---------- */

let searchFrom = 0; // where the search began: typing more letters looks from here again

function drawCount() {
  const { at, of } = searchCount(view.state), empty = !$("find-text").value;
  $("find-count").textContent = empty ? "" : `${at}/${of}`;
  $("find-count").classList.toggle("none", !empty && !of);
  $("find-prev").disabled = $("find-next").disabled = !of;
}

function openSearch() {
  closeChars();
  const { state } = view, sel = state.selection.main, chosen = state.sliceDoc(sel.from, sel.to);
  searchFrom = sel.from;
  $("find").hidden = false;
  $("search").setAttribute("aria-expanded", "true");
  if (chosen && chosen.length < 100 && !chosen.includes("\n")) $("find-text").value = chosen;
  $("find-text").focus();
  $("find-text").select();
  searchText();
}

function closeSearch() {
  if ($("find").hidden) return false;
  const typing = document.activeElement === $("find-text"), sel = view.state.selection.main;
  // The match doesn't stay selected, or the next letter would replace it: the cursor goes after it.
  const shown = !sel.empty && isMarkdown(active.name) ? shownFor(view.state, sel.from, sel.to) : null;
  $("find").hidden = true;
  $("search").setAttribute("aria-expanded", "false");
  view.dispatch({ effects: setSearch.of(""), selection: { anchor: shown ? shown.after : sel.to } });
  if (typing) view.focus(); // the keyboard stays, and writing goes on at the match
  return true;
}

function searchText() {
  view.dispatch({ effects: setSearch.of($("find-text").value) });
  const match = nextMatch(view.state, searchFrom, 1);
  if (match) showMatch(view, match);
}

function searchStep(direction) {
  const sel = view.state.selection.main;
  const match = nextMatch(view.state, direction > 0 && !sel.empty ? sel.from + 1 : sel.from, direction);
  if (!match) return;
  searchFrom = match.from;
  showMatch(view, match);
}

/* ---------- special characters ---------- */

const MOST_CHARS = 24;

function openChars() {
  closeSearch();
  $("chars").hidden = false;
  $("chars-open").setAttribute("aria-expanded", "true");
  drawChars();
}

function closeChars() {
  if ($("chars").hidden) return false;
  $("chars").hidden = true;
  $("chars-open").setAttribute("aria-expanded", "false");
  return true;
}

const charButton = (c, run) => el("button", { type: "button", textContent: c, onclick: () => run(c) });

// The order changes only when the bar opens, so that a character tapped twice stays under the finger.
function drawChars() {
  const shown = [...usedChars, ...FIRST_CHARACTERS.filter((c) => !usedChars.includes(c))].slice(0, MOST_CHARS);
  $("chars-recent").replaceChildren(...shown.map((c) => charButton(c, insertChar)));
  $("chars-recent").scrollLeft = 0;
}

function insertChar(c) {
  usedChars = [c, ...usedChars.filter((x) => x !== c)].slice(0, MOST_CHARS);
  const { from, to } = view.state.selection.main;
  const type = () => view.state.update({ ...view.state.replaceSelection(c), userEvent: "input.type", scrollIntoView: true });
  if (!view.state.facet(EditorView.inputHandler).some((handle) => handle(view, from, to, c, type))) view.dispatch(type());
  view.focus();
  remember();
}

function openGlyphs() {
  view.contentDOM.blur();
  if (!$("glyph-list").children.length) {
    const sections = CHARACTERS.map(([name, list]) => el("section", {}, el("h3", { textContent: name }),
      el("div", {}, ...list.map((c) => charButton(c, (x) => { closeGlyphs(); insertChar(x); drawChars(); })))));
    $("glyph-list").append(...sections);
    $("glyph-groups").append(...sections.map((section, i) => el("button", {
      type: "button", textContent: CHARACTERS[i][0], onclick: () => { $("glyph-list").scrollTop = section.offsetTop; },
    })));
    const mark = () => {
      const { scrollTop, clientHeight, scrollHeight } = $("glyph-list");
      const now = scrollTop + clientHeight >= scrollHeight - 2 ? sections.length - 1 : sections.filter((x) => x.offsetTop <= scrollTop + 40).length - 1;
      [...$("glyph-groups").children].forEach((b, i) => {
        if (b.getAttribute("aria-current") === String(i === now)) return;
        b.setAttribute("aria-current", String(i === now));
        if (i === now) $("glyph-groups").scrollLeft = b.offsetLeft - 60;
      });
    };
    $("glyph-list").onscroll = mark;
    setTimeout(mark);
  }
  $("glyphs").hidden = false;
  scrim(true);
}

function closeGlyphs() {
  if ($("glyphs").hidden) return false;
  $("glyphs").hidden = true;
  scrim(false);
  return true;
}

/* ---------- links ---------- */

// The icons beside a line with a link: open it, or make it point to a file.
function linkActions(state) {
  const { head, empty } = state.selection.main, link = empty && linkAt(state, head), typing = targetBeingTyped(state);
  const raw = state.field(rawLine) === state.doc.lineAt(head).from, out = [];
  if (link && link.url.startsWith("#")) {
    const heading = headingFor(state.doc, link.url.slice(1));
    out.push({ icon: "jump", label: `Go to ${heading?.title || link.url}`, run: () => followLink(link.url) });
  } else if (link?.url) {
    const id = driveId(link.url), web = isWeb(link.url) && !id;
    const name = id ? drive.copies.get(id)?.name || recents.find((r) => r.uri === `gdrive:${id}`)?.name || "the Google Drive file"
      : web ? link.url.replace(/^(https?:\/\/|mailto:|tel:)/i, "") : baseName(link.url);
    out.push({ icon: web ? "out" : "file", label: `Open ${name}`, run: () => followLink(link.url) });
  }
  if (link && !link.bare ? raw || !link.url : typing && !isWeb(typing.query)) {
    out.push({ icon: "link", label: "Link to a file or heading", run: chooseLinkTarget });
  }
  return out;
}

async function chooseLinkTarget() {
  const tab = active, typed = targetBeingTyped(view.state)?.query || "", q = baseName(typed).toLowerCase();
  const headings = allHeadings(view.state.doc).filter((h) => h.link);
  const others = recents.filter((r) => r.uri !== tab.uri);
  const close = others.filter((r) => q && r.name.toLowerCase().includes(q));
  const files = (close.length ? close : others).slice(0, 4);
  const startedHeading = typed.startsWith("#") && !linkAt(view.state, view.state.selection.main.head);
  let choice = startedHeading && headings.length ? "heading" : await question("Where should the link go?", "", [
    ["phone", "A file on this phone", "row", "folder"], ["drive", "A Google Drive file", "row", "cloud"],
    ...(headings.length ? [["heading", "A heading in this file", "row", "heading"]] : []),
    ...files.map((r, i) => [String(i), r.name, "row", "file"]), ["", "Cancel"],
  ]);
  let target = null;
  if (choice === "heading") {
    choice = await question("Link to a heading", "", [
      ...headings.map((h, i) => [String(i), h.title, `row level-${h.level}`]), ["", "Cancel"],
    ]);
    const h = choice && headings[Number(choice)];
    if (h) target = { url: `#${h.link}`, name: h.title };
  } else {
    let file = null;
    if (choice === "phone") file = await call("pickOpen", tab.uri || "");
    else if (choice === "drive") file = await browse("link").then((f) => f && { uri: `gdrive:${f.id}`, name: f.name });
    else if (choice) file = files[Number(choice)];
    if (file?.uri) target = { url: linkTo(file.uri, tab.uri), name: file.name.replace(/\.[^.]+$/, ""), file };
  }
  if (active !== tab) return;
  if (!target) return view.focus();
  insertLink(target.url, target.name);
  if (target.file) noteRecent(target.file);
}

// Puts the address in the link at the cursor, and the name as its text if it has none.
function insertLink(url, name) {
  const { state } = view, { head } = state.selection.main, link = linkAt(state, head), typed = targetBeingTyped(state);
  let from, to, labelAt, hasLabel, after, close = "";
  if (link && !link.bare) {
    ({ urlFrom: from, urlTo: to, to: after } = link);
    labelAt = state.sliceDoc(link.from, from).indexOf("[") + link.from + 1;
    hasLabel = state.sliceDoc(labelAt, labelAt + 1) !== "]";
  } else if (typed) {
    ({ from, to, labelAt } = typed);
    hasLabel = !!typed.label;
    close = typed.closed ? "" : ")";
    after = to + (typed.closed ? 1 : 0);
  } else return;
  const changes = state.changes([
    ...(hasLabel ? [] : [{ from: labelAt, insert: name.replace(/[[\]]/g, "") }]),
    { from, to, insert: url + close },
  ]);
  view.dispatch({
    changes, selection: { anchor: changes.mapPos(after, 1) },
    userEvent: "input.complete", scrollIntoView: true,
  });
  view.focus();
}

async function followLink(url) {
  if (driveId(url)) { await openDrive(driveId(url)); return; }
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

function goToHeading(link) {
  const h = headingFor(view.state.doc, link);
  if (!h) return toast("No heading with that name in this file.");
  view.dispatch({ selection: { anchor: h.to }, effects: EditorView.scrollIntoView(h.from, { y: "start", yMargin: 16 }) });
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

function recentNote(r) {
  const copy = drive.copies.get(driveId(r.uri)), late = copy && (copy.problem || drive.isWaiting(copy));
  return late ? el("small", { className: "alarm", textContent: "Google Drive, not synced yet" })
    : el("small", { textContent: `${placeOf(r.uri)}, ${day(r.at)}` });
}

function openMenu() {
  view.contentDOM.blur();
  $("recent").replaceChildren(...(recents.length
    ? recents.map((r) => el("li", {}, el("button", { type: "button", onclick: () => openUri(r.uri, r.name) },
      el("b", { textContent: r.name }),
      recentNote(r))))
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
function question(title, text, choices, content) {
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
      ...(content || [el("h2", { id: "sheet-title", textContent: title }), text && el("p", { textContent: text })]).filter(Boolean),
      ...choices.map(([value, label, look, image]) => el("button", { type: "button", className: look === true ? "main" : look || "", onclick: () => answer(value) },
        image && icon(image), el("span", { textContent: label }))));
    $("sheet").querySelector("h2").id = "sheet-title";
    $("sheet").hidden = false;
    scrim(true);
    ($("sheet").querySelector("button.main") || $("sheet").querySelector("button")).focus({ preventScroll: true });
  });
}

let toastTimer;
function toast(text, time = 4000) {
  $("toast").textContent = text;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").hidden = true; }, time);
}

/* ---------- remembering open files, unsaved text included ---------- */

function noteCollapsed(tab) {
  if (!tab.uri || !isMarkdown(tab.name)) return;
  const keys = collapsedKeys(stateOf(tab));
  if (keys.join("\n") === (collapsed[tab.uri] || []).join("\n")) return;
  delete collapsed[tab.uri]; // and back at the end, as the newest
  if (keys.length) collapsed[tab.uri] = keys;
}

let rememberTimer = 0;
function remember() {
  if (!rememberTimer) rememberTimer = setTimeout(flush, 600);
}
function flush() {
  clearTimeout(rememberTimer);
  rememberTimer = 0;
  if (!view || !active) return;
  for (const t of tabs) {
    const copy = copyOf(t);
    if (copy && copy.text !== textOf(t)) drive.keep(copy);
  }
  tabs.forEach(noteCollapsed);
  collapsed = Object.fromEntries(Object.entries(collapsed).slice(-1000));
  host.saveSession(JSON.stringify({
    v: 1, active: tabs.indexOf(active), recents, collapsed, chars: usedChars,
    tabs: tabs.map((t) => (copyOf(t) ? { uri: t.uri, name: t.name, cursor: stateOf(t).selection.main.head } : {
      uri: t.uri, name: t.name, charset: t.charset, eol: t.eol, cursor: stateOf(t).selection.main.head,
      text: textOf(t), saved: isChanged(t) ? t.saved.toString() : undefined,
      folds: t.uri ? undefined : collapsedKeys(stateOf(t)),
    })),
  }));
}

// Rock goes to the background: nothing waits for a pause any more.
function leave() {
  flush();
  tabs.forEach(autosave);
}

// Files changed elsewhere while Rock was away are read again, unless they have changes here.
async function refresh() {
  syncDrive();
  for (const tab of [...tabs]) {
    if (tab.problem === "denied") tab.problem = ""; // perhaps it works now
    if (tab.uri && !copyOf(tab) && isChanged(tab)) { await autosave(tab); continue; }
    if (!tab.uri || copyOf(tab) || tab.saving) continue;
    const disk = await call("read", tab.uri);
    if (disk.error || isChanged(tab) || !tabs.includes(tab)) continue;
    const { text, eol } = fromDisk(disk.text);
    if (!toText(text).eq(tab.saved)) { replaceText(tab, text); tab.eol = eol; }
  }
  drawTabs();
}

/* ---------- Google Drive copies and tabs ---------- */

let replacing = false;

const syncDrive = () => drive.syncAll(new Set(tabs.map((t) => copyOf(t)?.id).filter(Boolean)));

Object.assign(drive.hooks, {
  text: (copy) => { const tab = driveTab(copy.id); return tab && textOf(tab); },
  replace(copy, text) {
    const tab = driveTab(copy.id);
    if (!tab) return;
    replacing = true;
    replaceText(tab, text);
    replacing = false;
  },
  renamed(copy) {
    const tab = driveTab(copy.id);
    if (tab) rename(tab, copy.name);
    recents = recents.map((r) => (r.uri === `gdrive:${copy.id}` ? { ...r, name: copy.name } : r));
  },
  changed() {
    for (const tab of tabs) {
      const copy = copyOf(tab);
      if (copy) tab.saved = toText(copy.base);
    }
    if (view) { drawTabs(); remember(); }
  },
});

// Copies are kept while their file is open, among the recent files, or has something to sync.
function tidyCopies() {
  for (const copy of [...drive.copies.values()]) {
    if (!driveTab(copy.id) && !drive.isWaiting(copy) && !recents.some((r) => r.uri === `gdrive:${copy.id}`)) drive.forget(copy.id);
  }
}

/* ---------- start ---------- */

function start() {
  setTheme(host.isDark());
  let session = null;
  try { session = JSON.parse(host.loadSession() || "null"); } catch { /* start fresh */ }
  drive.loadCopies();
  if (session) {
    recents = session.recents || [];
    collapsed = session.collapsed || {};
    usedChars = session.chars || [];
    for (const t of session.tabs || []) {
      const id = t.uri?.startsWith("gdrive:") && t.uri.slice(7), copy = id && drive.copies.get(id);
      if (copy) addTab({ ...t, name: copy.name, text: copy.text, saved: copy.base });
      else if (!id) addTab(t);
    }
    tidyCopies();
  } else {
    addTab({ name: "Welcome", text: WELCOME });
  }
  if (!tabs.length) addTab({ name: untitled() });
  view = new EditorView({ parent: $("editor"), state: tabs[0].state });
  show(tabs[session?.active] || tabs[0]);

  $("menu-open").onclick = openMenu;
  $("open-file").prepend(icon("folder"));
  $("open-drive").prepend(icon("cloud"));
  $("open-drive").onclick = chooseDrive;
  startBrowser();
  $("open-file").onclick = () => { closeMenu(); pickAndOpen(); };
  $("new-file").onclick = newFile;
  for (const [id, name, run] of [
    ["undo", "undo", () => undo(view)], ["redo", "redo", () => redo(view)],
    ["search", "search", () => closeSearch() || openSearch()],
    ["chars-open", "omega", () => closeChars() || openChars()], ["chars-all", "", openGlyphs],
    ["save", "", () => save(active)], ["save-as", "saveas", () => saveAs(active)],
    ["find-prev", "up", () => searchStep(-1)], ["find-next", "down", () => searchStep(1)], ["find-close", "close", closeSearch],
  ]) {
    if (name) $(id).append(icon(name));
    $(id).onclick = run;
    $(id).onmousedown = (e) => e.preventDefault(); // keeps the keyboard open
  }
  $("chars-recent").onmousedown = (e) => e.preventDefault();
  $("find-text").oninput = searchText;
  $("find-text").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); searchStep(e.shiftKey ? -1 : 1); } };
  // Widths measured before the font arrived are wrong: measure and draw again.
  document.fonts.load("100px Hanken").then(() => { forgetWidths(); view.setState(view.state); drawBar(); }).catch(() => {});
  $("scrim").onclick = () => (answer ? answer("") : closeGlyphs() || closeMenu());
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") back(); });
  // When the keyboard opens over the cursor, or over the match of a search, show it again. Only then:
  // someone who scrolled away from the cursor is reading something else.
  let height = $("editor").clientHeight;
  new ResizeObserver(() => {
    const was = height, top = $("editor").getBoundingClientRect().top;
    height = $("editor").clientHeight;
    if (height >= was || (!view.hasFocus && $("find").hidden)) return;
    const { head } = view.state.selection.main, at = view.coordsAtPos(head);
    if (at && at.bottom > top && at.top < top + was) view.dispatch({ effects: EditorView.scrollIntoView(head, { yMargin: 28 }) });
  }).observe($("editor"));
  document.addEventListener("visibilitychange", () => (document.hidden ? leave() : refresh()));
  if (session) refresh();
  host.ready();
}

function setTheme(dark) { document.documentElement.dataset.theme = dark ? "dark" : "light"; }

// The phone's back button: true when Rock used it.
function back() {
  if (answer) { answer(""); return true; }
  if (browserBack()) return true;
  if (closeMenu()) return true;
  if (closeGlyphs()) return true;
  if (closeSearch() || closeChars()) return true;
  if (view.state.field(rawLine, false) >= 0) { view.dispatch({ effects: setRawLine.of(-1) }); return true; }
  return false;
}

Object.assign(window.Rock, { back, flush: leave, setTheme, open: openUri, online: syncDrive });
start();
