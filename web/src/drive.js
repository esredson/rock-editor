// Google Drive: requests, the copies kept on the phone, and keeping both in step.
//
// Every Drive file opened in Rock has a copy on the phone. All editing happens in the copy, so it
// never waits for the internet. A copy knows the text both sides last agreed on ("base"):
//   copy differs from base        -> there are changes to send
//   Drive differs from base       -> there are changes to fetch
//   both differ, in different ways -> a conflict, and the person chooses
import { ask, host } from "./host.js";
import { fromDisk, toDisk } from "./text.js";
import { isTextFile } from "./languages.js";

const EMPTY_MD5 = "d41d8cd98f00b204e9800998ecf8427e";
const FIELDS = "id,name,mimeType,md5Checksum,modifiedTime,size,trashed,webViewLink,capabilities(canEdit),shortcutDetails(targetId,targetMimeType)";
export const FOLDER = "application/vnd.google-apps.folder";
const SHORTCUT = "application/vnd.google-apps.shortcut";

export class DriveError extends Error {
  constructor(code, detail = "") { super(`${code} ${detail}`); this.code = code; this.detail = detail; }
}

/* ---------- requests ---------- */

const all = "supportsAllDrives=true";

function reasonFor(status, body) {
  let error = {};
  try { error = JSON.parse(body).error || {}; } catch { /* not JSON */ }
  const reason = `${error.errors?.[0]?.reason || ""} ${(error.details || []).map((d) => d.reason || "").join(" ")}`;
  const code =
    /accessNotConfigured|SERVICE_DISABLED/.test(reason) ? "api-off" :
    /insufficientPermissions|SCOPE_INSUFFICIENT/.test(reason) ? "auth" :
    /storageQuotaExceeded/.test(reason) ? "full" :
    status === 429 || status >= 500 || /[rR]ateLimitExceeded/.test(reason) ? "busy" :
    status === 403 ? "readonly" : status === 404 ? "gone" : "failed";
  return new DriveError(code, error.message || `HTTP ${status}`);
}

async function request(method, path, more = {}) {
  const answer = await ask("drive", JSON.stringify({ method, path, ...more }));
  if (answer.error) throw new DriveError(answer.error, answer.detail);
  if (answer.status >= 400) throw reasonFor(answer.status, answer.body);
  return more.raw ? answer : { ...JSON.parse(answer.body || "{}"), charset: answer.charset };
}

// Shortcuts stand for the file they point to.
const simplify = (f) => {
  const target = f.mimeType === SHORTCUT && f.shortcutDetails;
  const mime = target ? target.targetMimeType : f.mimeType;
  return {
    id: target ? target.targetId : f.id, name: f.name, mime,
    folder: mime === FOLDER,
    text: !/^application\/vnd\.google-apps/.test(mime) && isTextFile(f.name, mime),
    modified: f.modifiedTime, link: f.webViewLink,
  };
};

const getInfo = (id, interactive) => request("GET", `/drive/v3/files/${id}?${all}&fields=${encodeURIComponent(FIELDS)}`, { interactive });
const getText = (id) => request("GET", `/drive/v3/files/${id}?alt=media&${all}`, { raw: true });

export const describe = async (id, interactive) => simplify(await getInfo(id, interactive));

// place: { folder: id }, { shared: true } or { search: "words" }
export async function list(place, pageToken, interactive) {
  const quote = (s) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
  const what = place.search ? `name contains ${quote(place.search)}` : place.shared ? "sharedWithMe" : `${quote(place.folder)} in parents`;
  const query = new URLSearchParams({
    q: `${what} and trashed = false`, orderBy: "folder,name_natural", pageSize: "100",
    fields: `nextPageToken,files(${FIELDS})`, supportsAllDrives: "true", includeItemsFromAllDrives: "true",
  });
  if (pageToken) query.set("pageToken", pageToken);
  const page = await request("GET", `/drive/v3/files?${query}`, { interactive });
  return { files: (page.files || []).map(simplify), next: page.nextPageToken };
}

export const account = async () => (await request("GET", "/drive/v3/about?fields=user(emailAddress)")).user?.emailAddress || "";
export const newId = async (interactive) => (await request("GET", "/drive/v3/files/generateIds?count=1", { interactive })).ids[0];

/* ---------- copies on the phone ---------- */

export const copies = new Map();

// Set by main.js: text(copy), replace(copy, text), renamed(copy), changed()
export const hooks = {};

const textOf = (copy) => hooks.text(copy) ?? copy.text;
export const isWaiting = (copy) => textOf(copy) !== copy.base;
export const stateOf = (copy) => (copy.running ? "syncing" : copy.problem ? "failed" : isWaiting(copy) ? "waiting" : "synced");

export function loadCopies() {
  let stored = [];
  try { stored = JSON.parse(host.copies()); } catch { /* none */ }
  for (const json of stored) {
    try { const copy = JSON.parse(json); copies.set(copy.id, copy); } catch { /* skip a broken one */ }
  }
}

export function keep(copy) {
  copy.text = textOf(copy);
  const { id, name, mime, md5, base, text, charset, eol, problem, detail } = copy;
  return host.saveCopy(id, JSON.stringify({ id, name, mime, md5, base, text, charset, eol, problem, detail }));
}

export function forget(id) {
  const copy = copies.get(id);
  clearTimeout(copy?.timer);
  copies.delete(id);
  host.deleteCopy(id);
}

// The copy of a file: the one on the phone, or a new one from Drive.
export async function fetchCopy(id, interactive) {
  if (copies.has(id)) return copies.get(id);
  const info = await getInfo(id, interactive);
  if (info.trashed) throw new DriveError("gone");
  const file = simplify(info);
  if (!file.text) return { other: file };
  const raw = Number(info.size) ? await getText(id) : { text: "", charset: "UTF-8" };
  if (copies.has(id)) return copies.get(id);
  const { text, eol } = fromDisk(raw.text);
  const copy = { id, name: info.name, mime: info.mimeType, md5: info.md5Checksum || EMPTY_MD5, base: text, text, charset: raw.charset, eol };
  copies.set(id, copy);
  keep(copy);
  return copy;
}

// A new, still empty file in Drive, with the text waiting in its copy. The id is made beforehand,
// so trying again after a lost answer doesn't create the file twice.
export async function createFile({ id, name, parent, text }) {
  const mime = /\.(md|markdown)$/i.test(name) ? "text/markdown" : "text/plain";
  try {
    await request("POST", `/drive/v3/files?${all}&fields=id`, { body: JSON.stringify({ id, name, parents: [parent], mimeType: mime }) });
  } catch (e) {
    if (!/already exists/i.test(e.detail)) throw e;
  }
  const copy = { id, name, mime, md5: EMPTY_MD5, base: "", text, charset: "UTF-8", eol: "\n" };
  copies.set(id, copy);
  keep(copy);
  return copy;
}

/* ---------- syncing ---------- */

const AFTER_TYPING = 3000, AT_MOST = 20000;
const RETRY = [15000, 30000, 60000, 120000, 300000];

function later(copy, wait) {
  clearTimeout(copy.timer);
  copy.timer = setTimeout(() => sync(copy.id), wait);
}

// Called after every edit: syncs once the person pauses.
export function edited(copy) {
  if (copy.problem === "conflict" || copy.problem === "gone" || copy.problem === "readonly") return;
  copy.since ||= Date.now();
  later(copy, Math.max(0, Math.min(AFTER_TYPING, copy.since + AT_MOST - Date.now())));
}

export function sync(id, options = {}) {
  const copy = copies.get(id);
  if (!copy) return Promise.resolve();
  if (copy.running) { copy.again = true; return copy.running; }
  clearTimeout(copy.timer);
  copy.since = 0;
  copy.running = bothWays(copy, options)
    .then(() => { copy.problem = null; copy.detail = ""; copy.tries = 0; },
      (e) => { copy.problem = e.code || "failed"; copy.detail = e.detail || String(e.message); })
    .then(() => {
      copy.running = null;
      if (copies.get(id) !== copy) return;
      keep(copy);
      hooks.changed();
      if (copy.problem === "offline" || copy.problem === "busy") {
        later(copy, RETRY[Math.min(copy.tries || 0, RETRY.length - 1)]);
        copy.tries = (copy.tries || 0) + 1;
      } else if (!copy.problem && (copy.again || isWaiting(copy))) {
        edited(copy);
      }
      copy.again = false;
    });
  hooks.changed();
  return copy.running;
}

async function bothWays(copy, { interactive = false, keepMine = false, takeTheirs = false }) {
  const info = await getInfo(copy.id, interactive);
  if (info.trashed) throw new DriveError("gone");
  if (info.name !== copy.name) { copy.name = info.name; hooks.renamed(copy); }

  const md5 = info.md5Checksum || EMPTY_MD5;
  if (md5 !== copy.md5 || takeTheirs) {
    const raw = Number(info.size) ? await getText(copy.id) : { text: "", charset: copy.charset };
    const { text, eol } = fromDisk(raw.text), mine = textOf(copy);
    if (takeTheirs || text === mine || mine === copy.base) {
      Object.assign(copy, { base: text, text, charset: raw.charset, eol });
      hooks.replace(copy, text);
    } else if (text !== copy.base && !keepMine) {
      throw new DriveError("conflict");
    }
    copy.md5 = md5;
  }

  const mine = textOf(copy);
  if (mine === copy.base) return;
  if (info.capabilities?.canEdit === false) throw new DriveError("readonly");
  const sent = await request("PATCH", `/upload/drive/v3/files/${copy.id}?uploadType=media&${all}&fields=md5Checksum`, {
    body: toDisk(mine, copy.eol), charset: copy.charset, type: copy.mime || "text/plain",
  });
  Object.assign(copy, { base: mine, md5: sent.md5Checksum || EMPTY_MD5, charset: sent.charset || copy.charset });
}

export function syncAll(ids) {
  for (const copy of copies.values()) {
    if (ids.has(copy.id) || (isWaiting(copy) && copy.problem !== "conflict")) sync(copy.id);
  }
}

// What went wrong, in words for the person.
export const PROBLEMS = {
  offline: "No connection to Google Drive. Your text is safe on this phone.",
  busy: "Google Drive is busy. Rock will try again soon.",
  auth: "Rock isn't connected to your Google account.",
  full: "Your Google Drive is full.",
  size: "This file is too big to open here.",
  binary: "This isn't a text file.",
  gone: "This file was deleted in Google Drive, or is no longer shared with you.",
  readonly: "You can only view this file in Google Drive.",
  conflict: "This file also changed in Google Drive.",
  "api-off": "The Google Drive API is turned off in your Google Cloud project.",
  setup: "Google doesn't recognize this app yet.",
  failed: "Google Drive didn't accept this.",
};
