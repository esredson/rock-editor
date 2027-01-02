// Opens the built editor in Chrome as if on an Android phone, with a stand-in for the Android side.
import { chromium } from "playwright-core";
import { readFile } from "node:fs/promises";

const www = new URL("../../app/src/main/assets/www/", import.meta.url).pathname;
const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", woff2: "font/woff2" };
export const S = "content://com.android.externalstorage.documents/document/primary%3A";

// A small Google Drive: d.files[id] = { name, mimeType, parents, text, ... }
const fakeDrive = (d) => {
  const EMPTY = "d41d8cd98f00b204e9800998ecf8427e";
  const md5 = (t) => (t ? "sum" + [...t].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) : EMPTY);
  const info = (id) => { const f = d.files[id]; return { id, mimeType: "text/markdown", ...f, text: undefined, ...(f.mimeType?.includes("google-apps") ? {} : { md5Checksum: md5(f.text), size: String((f.text || "").length) }), webViewLink: "https://docs.google.com/" + id, modifiedTime: "2026-12-01T10:00:00Z" }; };
  const fail = (status, reason, message = reason) => ({ status, body: JSON.stringify({ error: { message, errors: [{ reason }] } }) });
  const ok = (o) => ({ status: 200, body: JSON.stringify(o) });
  return (r) => {
    d.log.push(`${r.method} ${r.path.split("?")[0]}`);
    if (d.offline) return { error: "offline" };
    if (d.setup) return { error: "setup", detail: "10: developer error" };
    if (!d.connected) { if (!r.interactive || d.refuse) return { error: "auth" }; d.connected = true; }
    const url = new URL(r.path, "https://x"), q = url.searchParams, id = url.pathname.split("/").pop();
    if (d.failOnce) { const f = d.failOnce; d.failOnce = null; return fail(...f); }
    if (url.pathname.endsWith("/about")) return ok({ user: { emailAddress: "me@example.com" } });
    if (url.pathname.endsWith("/generateIds")) return ok({ ids: ["new" + ++d.ids] });
    if (r.method === "POST") {
      const b = JSON.parse(r.body);
      if (d.files[b.id]) return fail(409, "fileIdInUse", "A file already exists with the provided ID.");
      d.files[b.id] = { name: b.name, mimeType: b.mimeType, parents: b.parents, text: "" };
      if (d.loseAnswer) { d.loseAnswer = false; return { error: "offline" }; }
      return ok({ id: b.id });
    }
    if (url.pathname.endsWith("/files")) {
      const words = q.get("q"), parent = /^'(.+)' in parents/.exec(words)?.[1], name = /^name contains '(.*)' and/.exec(words)?.[1];
      const found = Object.keys(d.files).filter((k) => { const f = d.files[k]; return !f.trashed && (parent ? (f.parents || ["root"]).includes(parent) : name ? f.name.toLowerCase().includes(name.toLowerCase()) : f.shared); });
      const at = Number(q.get("pageToken") || 0), size = d.pageSize || 100;
      return ok({ files: found.slice(at, at + size).map(info), nextPageToken: found[at + size] ? String(at + size) : undefined });
    }
    if (!d.files[id]) return fail(404, "notFound");
    if (r.method === "PATCH") { d.files[id].text = r.body; return { ...ok({ md5Checksum: md5(r.body) }), charset: r.charset }; }
    if (r.raw) return { status: 200, text: d.files[id].text, charset: "UTF-8" };
    return ok(info(id));
  };
};

const fakeHost = ({ session, files, dark, drive, copies, serve }) => {
  const h = (window.fake = { files, picks: [], external: [], session, readOnly: false, copies, copied: "" });
  h.drive = { files: {}, connected: true, log: [], ids: 0, ...drive };
  const answerDrive = new Function("return " + serve)()(h.drive);
  const reply = (id, r) => setTimeout(() => window.Rock.answer(id, r), 5);
  const nameOf = (uri) => decodeURIComponent(uri).split(/[/:]/).pop();
  window.RockHost = {
    drive: (id, r) => setTimeout(() => window.Rock.answer(id, answerDrive(JSON.parse(r))), h.drive.delay || 5),
    disconnect: (id) => { h.drive.connected = false; reply(id, {}); },
    copies: () => JSON.stringify(Object.values(h.copies)), saveCopy: (id, json) => { h.copies[id] = json; return true; }, deleteCopy: (id) => { delete h.copies[id]; },
    identity: () => JSON.stringify({ name: "com.esredson.rockeditor", sha1: "AA:BB:CC" }), copyText: (t) => { h.copied = t; },
    isDark: () => dark, loadSession: () => h.session, saveSession: (s) => { h.session = s; }, ready() {},
    openExternal: (uri, mime) => h.external.push([uri, mime]),
    pickOpen: (id, near) => { h.near = near; const uri = h.picks.shift(); reply(id, uri ? { uri, name: nameOf(uri) } : {}); },
    pickSave: (id, name) => { h.suggested = name; const uri = h.picks.shift(); reply(id, uri ? { uri, name: nameOf(uri) } : {}); },
    info: (id, uri) => reply(id, uri in h.files ? { name: nameOf(uri), mime: /\.pdf$/.test(uri) ? "application/pdf" : "text/markdown" } : { error: "gone" }),
    read: (id, uri) => reply(id, uri in h.files ? { text: h.files[uri], charset: "UTF-8" } : { error: "gone" }),
    write: (id, uri, text) => { if (h.readOnly) return reply(id, { error: "denied" }); h.files[uri] = text; reply(id, { charset: "UTF-8" }); },
  };
};

export async function phone(options = {}) {
  const browser = await chromium.launch({ executablePath: process.env.CHROME, channel: process.env.CHROME ? undefined : "chrome" });
  const context = await browser.newContext({
    viewport: { width: options.width || 393, height: options.height || 780 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true,
    userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
  });
  await context.addInitScript(fakeHost, { session: options.session || "", files: options.files || {}, dark: !!options.dark, drive: options.drive || {}, copies: options.copies || {}, serve: fakeDrive.toString() });
  await context.route("https://appassets.androidplatform.net/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace("/www/", "");
    route.fulfill({ body: await readFile(www + path), contentType: TYPES[path.split(".").pop()] });
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("https://appassets.androidplatform.net/www/index.html");
  await page.waitForSelector(".cm-line");
  const line = (text) => page.locator(".cm-line", { hasText: text }).first();
  return {
    page, errors, line, close: () => browser.close(),
    fake: (fn, arg) => page.evaluate(fn, arg),
    doc: async () => { await page.evaluate(() => window.Rock.flush()); return page.evaluate(() => { const s = JSON.parse(window.fake.session); const t = s.tabs[s.active]; return t.text ?? JSON.parse(window.fake.copies[t.uri.slice(7)]).text; }); },
    sync: () => page.locator("#save").getAttribute("data-sync"),
    synced: (state) => page.waitForFunction((s) => document.querySelector("#save").dataset.sync === s, state, { timeout: 8000 }),
    remote: (id) => page.evaluate((i) => fake.drive.files[i]?.text, id),
    tab: () => page.locator(".tab.on [role=tab]").innerText(),
    // Android delivers typing a moment later than a desktop browser does.
    type: async (t) => { await page.keyboard.type(t); await page.waitForTimeout(80); },
    key: async (k) => { await page.keyboard.press(k); await page.waitForTimeout(80); },
    tool: (label) => page.locator(`.line-tools button[aria-label^="${label}"]`),
    fold: (label) => page.locator(`.fold-buttons button[aria-label="${label}"]`),
    // Holds the sign of an item, or the button of a heading ("#..."), and drags it above or below another line.
    drag: async (what, where, target, { dx = 0, hold = 350, drop = true } = {}) => {
      const cdp = await page.context().newCDPSession(page);
      const points = await page.evaluate(([what, where, target]) => {
        const lineOf = (t) => [...document.querySelectorAll(".cm-line")].find((l) => l.innerText.replace(/^(•|\d+[.)])/, "").trim().startsWith(t));
        const middle = (b) => ({ x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 });
        const button = what.startsWith("#") && [...document.querySelectorAll(".fold-buttons button")].find((b) => b.ariaLabel.replace(/^\w+ /, "") === what.slice(1));
        const from = middle((button || lineOf(what).querySelector(".r-marker")).getBoundingClientRect());
        if (!button) from.x -= 3;
        const t = target === null ? { top: 0, bottom: 0 } : lineOf(target).getBoundingClientRect();
        return { from, y: where === "above" ? t.top + 2 : where === "below" ? t.bottom - 2 : where };
      }, [what, where, target]);
      const touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
      const { from, y } = points;
      await touch("touchStart", from.x, from.y);
      await page.waitForTimeout(hold);
      for (let i = 1; i <= 6; i++) { await touch("touchMove", from.x + (dx * i) / 6, from.y + ((y - from.y) * i) / 6); await page.waitForTimeout(16); }
      if (drop) await touch("touchEnd");
      await page.waitForTimeout(80);
      return { end: () => touch("touchEnd") };
    },
    place: () => page.locator("#place").innerText(),
    lines: () => page.evaluate(() => [...document.querySelectorAll(".cm-line")].map((l) => l.innerText.replace(/\n$/, ""))),
    // Taps the end of the visible text of a line.
    tapEnd: async (text) => {
      await page.waitForTimeout(100); // any scrolling has ended
      await line(text).evaluate((el) => el.scrollIntoView({ block: "nearest" }));
      const box = await line(text).evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); const all = [...r.getClientRects()].filter((x) => x.width > 0); const b = all[all.length - 1]; return { x: b.right, y: (b.top + b.bottom) / 2 }; });
      await page.touchscreen.tap(box.x - 1, box.y);
      await page.waitForTimeout(80);
    },
  };
}
