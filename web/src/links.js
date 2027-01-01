// Link targets: web addresses, paths relative to the current file, and Android document addresses.
import { syntaxTree } from "@codemirror/language";

const STORAGE = "com.android.externalstorage.documents";

export const isWeb = (url) => /^(https?|mailto|tel):/i.test(url) || /^www\./i.test(url);

// A file in Google Drive is "gdrive:ID" inside Rock, and its web address in a link, so that the link
// also works in a browser.
export const driveId = (url) => /^gdrive:([\w-]+)$/.exec(url || "")?.[1]
  || /^https:\/\/drive\.google\.com\/(?:file\/(?:u\/\d+\/)?d\/|open\?(?:[^#]*&)?id=)([\w-]+)/.exec(url || "")?.[1] || "";

const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

// "content://…/document/primary%3ANotes%2Fa.md" -> { volume: "primary", path: "Notes/a.md" }
export function storagePath(uri) {
  const m = /^content:\/\/([^/]+)\/(?:tree\/[^/]+\/)?document\/(.+)$/.exec(uri || "");
  if (!m || m[1] !== STORAGE) return null;
  const id = decode(m[2]), colon = id.indexOf(":");
  return colon < 0 ? null : { volume: id.slice(0, colon), path: id.slice(colon + 1) };
}

const storageUri = (volume, path) => `content://${STORAGE}/document/${encodeURIComponent(`${volume}:${path}`)}`;

const escapeParens = (s) => s.replace(/\(/g, "%28").replace(/\)/g, "%29");

// The text to write between ( and ) for a link from one file to another.
// Files in the phone's storage get a normal relative path, so the link also works on a computer.
export function linkTo(target, fromUri) {
  if (driveId(target)) return `https://drive.google.com/file/d/${driveId(target)}/view`;
  const to = storagePath(target), from = storagePath(fromUri);
  if (!to || !from || to.volume !== from.volume) return escapeParens(target);
  const a = from.path.split("/").slice(0, -1), b = to.path.split("/");
  let same = 0;
  while (same < a.length && same < b.length - 1 && a[same] === b[same]) same++;
  const parts = [...a.slice(same).map(() => ".."), ...b.slice(same).map(encodeURIComponent)];
  return escapeParens(parts.join("/"));
}

// The document address a link target points to, or null when it can't be worked out.
export function resolveLink(url, fromUri) {
  const bare = url.replace(/^<|>$/g, "").replace(/#[^#]*$/, "");
  if (/^content:/i.test(bare)) {
    const m = /^(content:\/\/[^/]+\/(?:tree\/[^/]+\/)?document\/)(.+)$/.exec(bare);
    return m ? m[1] + encodeURIComponent(decode(m[2])) : bare;
  }
  const from = storagePath(fromUri);
  const absolute = /^(?:file:\/\/)?\/(?:sdcard|storage\/emulated\/0)\/(.+)$/.exec(bare);
  if (absolute) return storageUri("primary", decode(absolute[1]));
  if (!from) return null;
  const out = from.path.split("/").slice(0, -1);
  for (const part of decode(bare).split("/")) {
    if (part === "..") out.pop();
    else if (part && part !== ".") out.push(part);
  }
  return storageUri(from.volume, out.join("/"));
}

export const baseName = (url) => {
  const s = storagePath(url);
  return (s ? s.path : decode(url.replace(/[?#].*$/, ""))).split("/").pop() || url;
};

// A short place name for a file, such as "Documents/Notes".
export function placeOf(uri) {
  if (!uri) return "Not saved yet";
  if (driveId(uri)) return "Google Drive";
  const s = storagePath(uri);
  if (s) return s.path.split("/").slice(0, -1).join("/") || (s.volume === "primary" ? "Phone storage" : "SD card");
  const host = /^content:\/\/([^/]+)/.exec(uri)?.[1] || "";
  if (/downloads/.test(host)) return "Downloads";
  if (/google\.android\.apps\.docs/.test(host)) return "Google Drive";
  if (/skydrive|onedrive/.test(host)) return "OneDrive";
  if (/dropbox/.test(host)) return "Dropbox";
  return "Shared file";
}

// The link the cursor touches: its range, its url, and where the url is. "bare" is an address without [text].
export function linkAt(state, pos) {
  for (const side of [-1, 1]) {
    for (let n = syntaxTree(state).resolveInner(pos, side); n; n = n.parent) {
      if (n.name === "URL" && !/^(Link|Image|LinkReference|Autolink)$/.test(n.parent?.name)) {
        return { url: state.sliceDoc(n.from, n.to), from: n.from, to: n.to, bare: true };
      }
      if (!/^(Link|Image|Autolink)$/.test(n.name)) continue;
      const url = n.getChild("URL"), paren = n.getChildren("LinkMark").find((m) => state.sliceDoc(m.from, m.to) === "(");
      if (!url && !paren) continue;
      const urlFrom = url ? url.from : paren.to, urlTo = url ? url.to : paren.to;
      return { url: state.sliceDoc(urlFrom, urlTo), from: n.from, to: n.to, urlFrom, urlTo, bare: n.name === "Autolink" };
    }
  }
  return null;
}

// The link target being typed at the cursor, as in "[my notes](pla|".
export function targetBeingTyped(state) {
  const { head, empty } = state.selection.main;
  if (!empty) return null;
  const line = state.doc.lineAt(head), before = line.text.slice(0, head - line.from);
  const m = /\[([^[\]]*)\]\(([^()\s]*)$/.exec(before);
  if (!m) return null;
  const rest = /^[^()\s]*/.exec(line.text.slice(head - line.from))[0];
  const from = head - m[2].length, to = head + rest.length;
  return {
    label: m[1], query: m[2], from, to,
    labelAt: line.from + m.index + 1,
    closed: line.text[to - line.from] === ")",
  };
}
