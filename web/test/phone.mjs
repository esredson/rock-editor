// Opens the built editor in Chrome as if on an Android phone, with a stand-in for the Android side.
import { chromium } from "playwright-core";
import { readFile } from "node:fs/promises";

const www = new URL("../../app/src/main/assets/www/", import.meta.url).pathname;
const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", woff2: "font/woff2" };
export const S = "content://com.android.externalstorage.documents/document/primary%3A";

const fakeHost = ({ session, files, dark }) => {
  const h = (window.fake = { files, picks: [], external: [], session, readOnly: false });
  const reply = (id, r) => setTimeout(() => window.Rock.answer(id, r), 5);
  const nameOf = (uri) => decodeURIComponent(uri).split(/[/:]/).pop();
  window.RockHost = {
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
  await context.addInitScript(fakeHost, { session: options.session || "", files: options.files || {}, dark: !!options.dark });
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
    doc: async () => { await page.evaluate(() => window.Rock.flush()); return page.evaluate(() => { const s = JSON.parse(window.fake.session); return s.tabs[s.active].text; }); },
    tab: () => page.locator(".tab.on [role=tab]").innerText(),
    // Android delivers typing a moment later than a desktop browser does.
    type: async (t) => { await page.keyboard.type(t); await page.waitForTimeout(80); },
    key: async (k) => { await page.keyboard.press(k); await page.waitForTimeout(80); },
    // Taps the end of the visible text of a line.
    tapEnd: async (text) => {
      const box = await line(text).evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); const all = [...r.getClientRects()].filter((x) => x.width > 0); const b = all[all.length - 1]; return { x: b.right, y: (b.top + b.bottom) / 2 }; });
      await page.touchscreen.tap(box.x - 1, box.y);
      await page.waitForTimeout(80);
    },
  };
}
