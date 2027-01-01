// Google Drive inside Rock: a screen to walk through folders and choose a file, or a place to save.
import { $, el, icon } from "./dom.js";
import { ask, host } from "./host.js";
import { PROBLEMS, account, createFile, list, newId } from "./drive.js";

let done = null, mode, path, turn = 0, names = new Set(), draft = null, searchTimer;

const ROOT = { folder: "root", name: "My Drive" }, SHARED = { shared: true, name: "Shared with me" };
const here = () => path[path.length - 1];

// mode "open": text files only. mode "link": any file. mode "save": a folder and a name.
// Resolves with the chosen file, with the copy of the new file, or null.
export function browse(how, save) {
  close(null);
  mode = how;
  path = [ROOT];
  draft = save ? { ...save, id: null } : null;
  $("drive").dataset.mode = mode;
  $("drive-search").value = "";
  $("drive-name").value = save?.name || "";
  $("drive").hidden = false;
  load();
  return new Promise((resolve) => { done = resolve; });
}

function close(result) {
  turn++;
  clearTimeout(searchTimer);
  $("drive").hidden = true;
  const finish = done;
  done = null;
  finish?.(result);
}

// The back button: up one folder, then out. True when it was used here.
export function browserBack() {
  if ($("drive").hidden) return false;
  if ($("drive-search").value) { $("drive-search").value = ""; path = [ROOT]; load(); }
  else if (path.length > 1) { path.pop(); load(); }
  else close(null);
  return true;
}

function drawHead() {
  const searching = !!$("drive-search").value.trim();
  $("drive-title").textContent = searching ? "Search" : path.length > 1 ? here().name : mode === "save" ? "Save to Google Drive" : "Google Drive";
  $("drive-roots").hidden = searching || path.length > 1;
  for (const b of $("drive-roots").children) b.setAttribute("aria-pressed", String((b.id === "drive-shared") === !!path[0].shared));
  $("drive-save").hidden = mode !== "save";
  $("drive-save-here").disabled = !!here().shared;
}

async function load({ interactive = false, more = "" } = {}) {
  const mine = ++turn, box = $("drive-list"), words = $("drive-search").value.trim();
  drawHead();
  notice("");
  if (!more) {
    names = new Set();
    box.replaceChildren(el("p", { className: "wait", textContent: "Loading…" }));
  } else box.lastChild.disabled = true;
  try {
    const page = await list(words ? { search: words } : here(), more, interactive);
    if (mine !== turn) return;
    if (more) box.lastChild.remove(); else box.replaceChildren();
    box.append(...page.files.map(row));
    if (!box.children.length) box.append(el("p", { className: "wait", textContent: words ? "No files with that name." : "This folder is empty." }));
    if (page.next) box.append(el("button", { type: "button", className: "more", textContent: "Show more", onclick: () => load({ more: page.next }) }));
    else if (path.length === 1 && !words && mode === "open") drawAccount(mine);
  } catch (e) {
    if (mine === turn) box.replaceChildren(...trouble(e));
  }
}

const date = (iso) => (iso ? new Date(iso).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" }) : "");

function row(file) {
  if (!file.folder) names.add(file.name.toLowerCase());
  const usable = file.folder || (mode === "link") || (mode === "open" && file.text);
  const about = file.folder ? "" : mode === "open" && !file.text ? "Not a text file" : date(file.modified);
  return el("button", {
    type: "button", className: file.folder ? "row folder" : "row", disabled: !usable,
    onclick: () => {
      if (!file.folder) return close(file);
      $("drive-search").value = "";
      path.push({ folder: file.id, name: file.name });
      load();
    },
  }, icon(file.folder ? "folder" : "file"), el("span", {}, el("b", { textContent: file.name }), about && el("small", { textContent: about })));
}

async function drawAccount(mine) {
  const email = await account().catch(() => "");
  if (mine !== turn) return;
  $("drive-list").append(el("div", { className: "account" },
    el("span", { textContent: email }),
    el("button", {
      type: "button", textContent: "Disconnect",
      onclick: async () => {
        const result = await ask("disconnect");
        if (mine !== turn) return;
        if (result.error) notice(PROBLEMS[result.error] || PROBLEMS.failed);
        else $("drive-list").replaceChildren(...trouble({ code: "auth" }));
      },
    })));
}

// Explains a problem, with the way out of it.
function trouble(e) {
  const button = (label, onclick) => el("button", { type: "button", className: "main", textContent: label, onclick });
  if (e.code === "auth") {
    return [el("h2", { textContent: "Connect Google Drive" }),
      el("p", { textContent: "Choose your Google account and allow Rock to see and edit your files. Rock talks only to Google Drive." }),
      button("Connect", () => load({ interactive: true }))];
  }
  if (e.code === "setup" || e.code === "api-off") return [...setupHelp(e), button("Try again", () => load({ interactive: true }))];
  return [el("h2", { textContent: "Can't show your files" }),
    el("p", { textContent: e.code === "offline" ? "There is no connection to Google Drive. Files you opened before are in the menu, and you can edit them offline." : PROBLEMS[e.code] || PROBLEMS.failed }),
    e.code !== "offline" && e.detail && el("p", { className: "detail", textContent: e.detail }),
    button("Try again", () => load({ interactive: true }))].filter(Boolean);
}

export function setupHelp(e) {
  if (e.code === "api-off") {
    return [el("h2", { textContent: "Turn on the Google Drive API" }),
      el("p", { textContent: "In Google Cloud, open the API library in your project, find Google Drive API and press Enable. It can take a few minutes to work." })];
  }
  const app = JSON.parse(host.identity());
  const value = (label, text) => {
    const copy = el("button", { type: "button", textContent: "Copy", onclick: () => { host.copyText(text); copy.textContent = "Copied"; } });
    copy.setAttribute("aria-label", `Copy ${label}`);
    return el("div", { className: "value" }, el("div", {}, el("small", { textContent: label }), el("code", { textContent: text })), copy);
  };
  return [el("h2", { textContent: "Finish the Google setup" }),
    el("p", { textContent: "Google doesn't recognize this app yet. Create an Android client in Google Cloud with these two values. The steps are in the project's README." }),
    value("Package name", app.name), value("SHA-1 fingerprint", app.sha1),
    e.detail && el("p", { className: "detail", textContent: `Google answered: ${e.detail}` })];
}

function notice(text) {
  $("drive-notice").textContent = text;
  $("drive-notice").hidden = !text;
}

async function saveHere() {
  let name = $("drive-name").value.trim();
  if (!name) return notice("Give the file a name.");
  if (!/\.[^.\s]+$/.test(name)) name += ".md";
  if (names.has(name.toLowerCase())) return notice(`This folder already has a file called ${name}.`);
  const button = $("drive-save-here"), mine = turn;
  button.disabled = true;
  button.textContent = "Saving…";
  try {
    draft.id ||= await newId(true);
    const copy = await createFile({ id: draft.id, name, parent: here().folder, text: draft.text() });
    if (done) close(copy);
  } catch (e) {
    if (mine !== turn) return;
    if (e.code === "setup" || e.code === "api-off" || e.code === "auth") $("drive-list").replaceChildren(...trouble(e));
    else notice(PROBLEMS[e.code] || PROBLEMS.failed);
  } finally {
    button.disabled = false;
    button.textContent = "Save here";
  }
}

export function startBrowser() {
  $("drive-back").append(icon("back"));
  $("drive-close").append(icon("close"));
  $("drive-back").onclick = browserBack;
  $("drive-close").onclick = () => close(null);
  $("drive-mine").onclick = () => { path = [ROOT]; load(); };
  $("drive-shared").onclick = () => { path = [SHARED]; load(); };
  $("drive-save").onsubmit = (e) => { e.preventDefault(); saveHere(); };
  $("drive-search").oninput = () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { path = [path[0]]; load(); }, 350);
  };
}
