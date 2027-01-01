import assert from "node:assert/strict";
import { phone, S } from "./phone.mjs";

const tests = {
  async "a line shows its markdown only in markdown mode"() {
    const p = await phone({ files: {}, session: session("## My header here\n\nPlain") });
    const text = () => p.page.locator(".cm-line").first().innerText();
    assert.equal(await text(), "My header here");
    assert.equal(await p.page.locator(".edit-line").isVisible(), false);
    await p.tapEnd("My header");
    await p.page.locator(".edit-line").tap();
    assert.equal(await text(), "## My header here");
    await p.tapEnd("Plain");
    assert.equal(await text(), "My header here");
    assert.equal(await p.page.locator(".edit-line").isVisible(), false);
    return p;
  },
  async "typing and deleting in a rendered line keeps the markdown whole"() {
    const p = await phone({ session: session("## Title\n\nsome **bold** and [link](https://a.b) end\n\n- one") });
    await p.tapEnd("Title");
    await p.type("s!");
    await p.key("Backspace");
    assert.match(await p.doc(), /^## Titles\n/);
    await p.key("Home");
    await p.type("My ");
    assert.match(await p.doc(), /^## My Titles\n/);
    await p.key("Home");
    await p.key("Enter");
    assert.match(await p.doc(), /^\n## My Titles\n/);
    await p.key("Backspace");
    assert.match(await p.doc(), /^\nMy Titles\n/);
    return p;
  },
  async "deleting all of a bold word removes its signs"() {
    const p = await phone({ session: session("a **bo**") });
    await p.tapEnd("bo");
    await p.key("End");
    for (const want of ["a **b**", "a ", "a"]) { await p.key("Backspace"); assert.equal(await p.doc(), want); }
    return p;
  },
  async "markdown stays visible while it is typed"() {
    const p = await phone({ session: session("") });
    await p.page.locator(".cm-content").tap();
    await p.type("# Hi **you**");
    assert.equal(await p.page.locator(".cm-line").first().innerText(), "# Hi **you**");
    await p.key("Enter");
    assert.equal(await p.page.locator(".cm-line").first().innerText(), "Hi you");
    await p.type("- a");
    await p.key("Enter");
    await p.type("b");
    await p.key("Enter");
    await p.key("Enter");
    await p.type("```js");
    await p.key("Enter");
    await p.type("let a = 1;");
    assert.equal(await p.doc(), "# Hi **you**\n- a\n- b\n```js\nlet a = 1;\n```");
    await p.key("ArrowDown");
    await p.type("after");
    assert.equal(await p.doc(), "# Hi **you**\n- a\n- b\n```js\nlet a = 1;\n```\nafter");
    return p;
  },
  async "a phone keyboard composes words inside formatted text"() {
    const p = await phone({ session: session("## A **big** day") });
    await p.tapEnd("day");
    const cdp = await p.page.context().newCDPSession(p.page);
    for (const t of [" ", " n", " no", " now"]) await cdp.send("Input.imeSetComposition", { text: t, selectionStart: t.length, selectionEnd: t.length });
    await cdp.send("Input.insertText", { text: " now" });
    await p.page.waitForTimeout(150);
    assert.equal(await p.doc(), "## A **big** day now");
    await p.key("Enter");
    for (const t of ["*", "*x", "*x*"]) await cdp.send("Input.imeSetComposition", { text: t, selectionStart: t.length, selectionEnd: t.length });
    await cdp.send("Input.insertText", { text: "*x*" });
    await p.page.waitForTimeout(150);
    assert.equal(await p.doc(), "## A **big** day now\n*x*");
    assert.equal(await p.page.locator(".cm-line").nth(1).innerText(), "*x*");
    return p;
  },
  async "tapping a file in the menu, tabs and headings all switch place"() {
    const a = S + "a.md", b = S + "b.js";
    const p = await phone({ session: JSON.stringify({ v: 1, active: 0, recents: [{ uri: b, name: "b.js", at: 1 }], tabs: [{ uri: a, name: "a.md", text: "a", eol: "\n" }] }), files: { [a]: "a changed", [b]: "let x = 1" } });
    await p.page.waitForFunction(() => document.querySelector(".cm-content").innerText === "a changed");
    assert.equal(await p.tab(), "a.md");
    await p.page.locator("#menu-open").tap();
    await p.page.locator("#recent button").tap();
    await p.page.waitForFunction(() => document.querySelector(".tab.on").innerText.includes("b.js"));
    assert.equal(await p.page.locator(".plain .c-key").innerText(), "let");
    await p.page.locator(".tab").first().locator("[role=tab]").tap();
    assert.equal(await p.doc(), "a changed");
    return p;
  },
  async "checkboxes tick"() {
    const p = await phone({ session: session("- [ ] milk\n- [x] eggs") });
    await p.page.locator(".r-check").first().tap();
    assert.equal(await p.doc(), "- [x] milk\n- [x] eggs");
    return p;
  },
  async "a changed file shows * until it is saved"() {
    const uri = S + "Notes%2Fa.md";
    const p = await phone({ files: { [uri]: "one\r\ntwo" } });
    await p.fake((u) => fake.picks.push(u), uri);
    await p.page.locator("#menu-open").tap();
    await p.page.locator("#open-file").tap();
    await p.page.waitForFunction(() => document.querySelector(".tab.on").innerText.includes("a.md"));
    assert.equal(await p.tab(), "a.md");
    assert.equal(await p.page.locator("#save").isDisabled(), true);
    await p.tapEnd("two");
    await p.type("!");
    assert.equal((await p.tab()).replace(/\s/g, ""), "a.md*");
    await p.page.locator("#save").tap();
    await p.page.waitForFunction(() => document.querySelector("#save").disabled);
    assert.equal(await p.tab(), "a.md");
    assert.equal(await p.fake((u) => fake.files[u], uri), "one\r\ntwo!");
    await p.page.locator("#menu-open").tap();
    assert.match(await p.page.locator("#recent").innerText(), /a\.md\s+Notes, today/);
    return p;
  },
  async "a new file is named after its first line when saved"() {
    const p = await phone({ session: session("# Shopping: list\nmilk", { name: "Untitled" }) });
    await p.fake((u) => fake.picks.push(u), S + "Shopping%20list.md");
    await p.tapEnd("milk");
    await p.type("x");
    await p.page.locator("#save").tap();
    await p.page.getByText("On this phone").tap();
    await p.page.waitForFunction(() => document.querySelector("#save").disabled);
    assert.equal(await p.fake(() => fake.suggested), "Shopping list.md");
    assert.equal(await p.tab(), "Shopping list.md");
    return p;
  },
  async "a link to a file is chosen, written as a path and followed"() {
    const a = S + "Notes%2Fa.md", b = S + "Work%2FMy%20plan%20(1).md";
    const p = await phone({ session: session("x", { uri: a, name: "a.md" }), files: { [a]: "x", [b]: "# The plan" } });
    await p.fake((u) => fake.picks.push(u), b);
    await p.tapEnd("x");
    await p.key("Enter");
    await p.type("[the plan](");
    await p.page.locator("#link-bar").getByText("Local file").tap();
    await p.page.waitForFunction(() => document.querySelector("#link-bar").innerText.includes("Open file"));
    assert.equal(await p.doc(), "x\n[the plan](../Work/My%20plan%20%281%29.md)");
    await p.page.getByText("Open file").tap();
    await p.page.waitForFunction(() => document.querySelector(".tab.on").innerText.includes("plan"));
    assert.equal(await p.page.locator(".cm-line").first().innerText(), "The plan");
    assert.equal(await p.page.locator(".tab").count(), 2);
    return p;
  },
  async "web links open outside, and other files in their own app"() {
    const a = S + "a.md", pdf = S + "b.pdf";
    const p = await phone({ session: session("[site](https://a.b/c)\n[doc](b.pdf)\n[gone](c.md)", { uri: a, name: "a.md" }), files: { [a]: "[site](https://a.b/c)\n[doc](b.pdf)\n[gone](c.md)", [pdf]: "" } });
    await p.tapEnd("site");
    await p.page.getByText("Open link").tap();
    await p.tapEnd("doc");
    await p.page.getByText("Open file").tap();
    await p.page.waitForFunction(() => fake.external.length === 2);
    assert.deepEqual(await p.fake(() => fake.external), [["https://a.b/c", ""], [pdf, "application/pdf"]]);
    await p.tapEnd("gone");
    await p.page.getByText("Open file").tap();
    await p.page.getByText("Find c.md").waitFor();
    return p;
  },
  async "closing a changed file asks first, and back cancels"() {
    const p = await phone({ session: session("x") });
    await p.tapEnd("x");
    await p.type("y");
    await p.page.locator(".close").tap();
    assert.match(await p.page.locator("#sheet").innerText(), /Save changes to Note\?/);
    assert.equal(await p.fake(() => Rock.back()), true);
    assert.equal(await p.doc(), "xy");
    await p.page.locator(".close").tap();
    await p.page.getByRole("button", { name: "Don't save" }).tap();
    await p.page.waitForFunction(() => document.querySelector(".tab.on").innerText.includes("Untitled"));
    assert.equal(await p.fake(() => Rock.back()), false);
    return p;
  },
  async "unsaved text comes back after the app is closed"() {
    const a = S + "a.md";
    const one = await phone({ session: session("x", { uri: a, name: "a.md" }), files: { [a]: "x" } });
    await one.tapEnd("x");
    await one.type("yz");
    await one.doc();
    const kept = await one.fake(() => fake.session);
    await one.close();
    const p = await phone({ session: kept, files: { [a]: "x" } });
    assert.equal(await p.doc(), "xyz");
    assert.equal((await p.tab()).replace(/\s/g, ""), "a.md*");
    return p;
  },
  async "a file changed elsewhere is not overwritten silently"() {
    const a = S + "a.md";
    const p = await phone({ session: session("x", { uri: a, name: "a.md" }), files: { [a]: "x" } });
    await p.tapEnd("x");
    await p.type("y");
    await p.fake((u) => { fake.files[u] = "theirs"; }, a);
    await p.page.locator("#save").tap();
    await p.page.getByText("a.md changed outside Rock").waitFor();
    assert.equal(await p.fake((u) => fake.files[u], a), "theirs");
    await p.page.getByText("Load the other version").tap();
    await p.page.waitForFunction(() => document.querySelector("#save").disabled);
    assert.equal(await p.doc(), "theirs");
    return p;
  },
  async "a file that can't be written is offered as a new file"() {
    const a = S + "a.md", b = S + "b.md";
    const p = await phone({ session: session("x", { uri: a, name: "a.md" }), files: { [a]: "x" } });
    await p.tapEnd("x");
    await p.type("y");
    await p.fake((u) => { fake.readOnly = true; fake.picks.push(u); }, b);
    await p.page.locator("#save").tap();
    await p.page.getByText("Can't save a.md").waitFor();
    await p.fake(() => { fake.readOnly = false; });
    await p.page.getByText("Save as a new file").tap();
    await p.page.getByText("On this phone").tap();
    await p.page.waitForFunction(() => document.querySelector("#save").disabled);
    assert.equal(await p.tab(), "b.md");
    assert.equal(await p.fake((u) => fake.files[u], b), "xy");
    return p;
  },

  /* ---------- Google Drive ---------- */

  async "a Drive file is found in its folder, edited and synced"() {
    const p = await phone({ session: session(""), drive: { files: { f1: folder("Notes"), a: { name: "a.md", parents: ["f1"], text: "one\r\ntwo" }, pic: { name: "cat.png", mimeType: "image/png", parents: ["f1"] } } } });
    await openMenu(p, "#open-drive");
    await p.page.getByText("me@example.com").waitFor();
    await p.page.getByText("Notes").tap();
    await p.page.getByText("a.md").waitFor();
    assert.equal(await p.page.locator(".row", { hasText: "cat.png" }).isDisabled(), true);
    await p.page.getByText("a.md").tap();
    await p.synced("synced");
    assert.equal((await p.tab()).trim(), "a.md");
    await p.tapEnd("two");
    await p.type("!");
    assert.equal(await p.sync(), "waiting");
    assert.equal((await p.tab()).replace(/\s/g, ""), "a.md*");
    await p.synced("synced"); // by itself, after a pause
    assert.equal(await p.remote("a"), "one\r\ntwo!");
    assert.equal((await p.tab()).trim(), "a.md");
    return p;
  },
  async "editing goes on offline, fails visibly, and syncs when tried again"() {
    const p = await opened("x");
    await p.fake(() => { fake.drive.offline = true; });
    await p.tapEnd("x");
    await p.type("yz");
    await p.page.locator("#save").tap();
    await p.synced("failed");
    assert.match(await p.page.locator("#toast").innerText(), /safe on this phone/);
    assert.equal(await p.page.evaluate(() => getComputedStyle(document.querySelector("#save"), "::after").content), '"!"');
    await p.type("1");
    assert.equal(await p.doc(), "xyz1");
    const kept = await p.fake(() => ({ session: fake.session, copies: fake.copies }));
    await p.fake(() => { fake.drive.offline = false; });
    await p.page.locator("#save").tap();
    await p.synced("synced");
    assert.equal(await p.remote("a"), "xyz1");
    await p.close();
    // closed while offline: the text is still there, and syncs at the next start
    const q = await phone({ ...kept, drive: { files: { a: { name: "a.md", text: "x" } } } });
    assert.equal(await q.doc(), "xyz1");
    await q.synced("synced");
    assert.equal(await q.remote("a"), "xyz1");
    return q;
  },
  async "waiting changes sync as soon as the internet is back"() {
    const p = await opened("x", { offline: true });
    await p.synced("failed");
    await p.tapEnd("x");
    await p.type("y");
    await p.fake(() => { fake.drive.offline = false; Rock.online(); });
    await p.synced("synced");
    assert.equal(await p.remote("a"), "xy");
    return p;
  },
  async "a change made elsewhere arrives, and keeps the cursor in place"() {
    const p = await opened("one\ntwo");
    await p.synced("synced");
    await p.tapEnd("two");
    await p.fake(() => { fake.drive.files.a.text = "zero\none\ntwo"; });
    await p.page.locator("#save").tap();
    await p.page.waitForFunction(() => document.querySelector(".cm-content").innerText.startsWith("zero"));
    await p.type("!");
    assert.equal(await p.doc(), "zero\none\ntwo!");
    return p;
  },
  async "changes on both sides ask which to keep"() {
    for (const [button, want] of [["Keep the version on this phone", "xmine"], ["Take the version in Google Drive", "theirs"]]) {
      const p = await opened("x");
      await p.synced("synced");
      await p.tapEnd("x");
      await p.fake(() => { fake.drive.files.a.text = "theirs"; });
      await p.type("mine");
      await p.synced("failed");
      assert.equal(await p.remote("a"), "theirs");
      assert.equal(await p.doc(), "xmine");
      await p.page.locator("#save").tap();
      await p.page.getByText(button).tap();
      await p.synced("synced");
      assert.equal(await p.doc(), want);
      assert.equal(await p.remote("a"), want);
      assert.deepEqual(p.errors, []);
      if (want === "theirs") return p;
      await p.close();
    }
  },
  async "text typed while syncing is not lost"() {
    const p = await opened("x", { delay: 500 });
    await p.synced("synced");
    await p.tapEnd("x");
    await p.type("a");
    await p.page.locator("#save").tap();
    await p.page.waitForTimeout(700);
    await p.type("b");
    await p.page.waitForTimeout(1200);
    assert.equal(await p.doc(), "xab");
    await p.synced("synced");
    assert.equal(await p.remote("a"), "xab");
    return p;
  },
  async "a new file is saved in a Drive folder, once, even if an answer is lost"() {
    const p = await phone({ session: session("# Plan\nmilk", { name: "Untitled" }), drive: { loseAnswer: true, files: { f1: folder("Work"), b: { name: "Old.md", parents: ["f1"], text: "" } } } });
    await p.tapEnd("milk");
    await p.type("x");
    await p.page.locator("#save").tap();
    await p.page.getByText("In Google Drive").tap();
    await p.page.getByText("Work").tap();
    await p.page.getByText("Old.md").waitFor();
    await p.page.locator("#drive-name").fill("old");
    await p.page.locator("#drive-save-here").tap();
    assert.match(await p.page.locator("#drive-notice").innerText(), /already has a file called old\.md/);
    await p.page.locator("#drive-name").fill("Plan");
    await p.page.locator("#drive-save-here").tap();
    await p.page.getByText("No connection to Google Drive").waitFor();
    await p.page.locator("#drive-save-here").tap();
    await p.synced("synced");
    assert.equal((await p.tab()).trim(), "Plan.md");
    assert.deepEqual(await p.fake(() => Object.values(fake.drive.files).filter((f) => f.name === "Plan.md")), [{ name: "Plan.md", mimeType: "text/markdown", parents: ["f1"], text: "# Plan\nmilkx" }]);
    return p;
  },
  async "a link to a Drive file is chosen and followed"() {
    const p = await phone({ session: session("x"), drive: { files: { b: { name: "Plan.md", text: "# The plan" }, pic: { name: "cat.png", mimeType: "image/png" } } } });
    await p.tapEnd("x");
    await p.key("Enter");
    await p.type("[plan](");
    await p.page.locator("#link-bar").getByText("Google Drive").tap();
    await p.page.getByText("Plan.md").tap();
    await p.page.locator("#link-bar").getByText("Open file").waitFor();
    assert.equal(await p.doc(), "x\n[plan](https://drive.google.com/file/d/b/view)");
    assert.match(await p.page.locator("#link-bar").innerText(), /Plan\.md/);
    await p.page.getByText("Open file").tap();
    await p.synced("synced");
    assert.equal(await p.page.locator(".cm-line").first().innerText(), "The plan");
    return p;
  },
  async "connecting, refusing and disconnecting"() {
    const p = await phone({ drive: { connected: false, refuse: true, files: { a: { name: "a.md", text: "x" } } } });
    await openMenu(p, "#open-drive");
    await p.page.getByRole("button", { name: "Connect" }).tap();
    await p.page.getByText("Connect Google Drive").waitFor();
    await p.fake(() => { fake.drive.refuse = false; });
    await p.page.getByRole("button", { name: "Connect" }).tap();
    await p.page.getByText("a.md").waitFor();
    await p.page.getByRole("button", { name: "Disconnect" }).tap();
    await p.page.getByText("Connect Google Drive").waitFor();
    assert.equal(await p.fake(() => Rock.back()), true);
    assert.equal(await p.page.locator("#drive").isVisible(), false);
    return p;
  },
  async "an unfinished Google setup shows what to fill in"() {
    const p = await phone({ drive: { setup: true } });
    await openMenu(p, "#open-drive");
    await p.page.getByText("AA:BB:CC").waitFor();
    await p.page.getByRole("button", { name: "Copy SHA-1 fingerprint" }).tap();
    assert.equal(await p.fake(() => fake.copied), "AA:BB:CC");
    return p;
  },
  async "search, long folders and shared files"() {
    const files = { s: { name: "From Ana.md", shared: true, parents: ["hers"], text: "" } };
    for (let i = 1; i <= 5; i++) files["n" + i] = { name: `Note ${i}.md`, text: "" };
    const p = await phone({ drive: { pageSize: 3, files } });
    await openMenu(p, "#open-drive");
    await p.page.getByText("Show more").tap();
    await p.page.getByText("Note 5.md").waitFor();
    assert.equal(await p.page.locator(".row").count(), 5);
    await p.page.getByText("Shared with me").tap();
    await p.page.getByText("From Ana.md").waitFor();
    await p.page.locator("#drive-search").fill("note 4");
    await p.page.getByText("Note 4.md").waitFor();
    await p.page.waitForFunction(() => document.querySelectorAll(".row").length === 1);
    return p;
  },
  async "a deleted or view-only Drive file can be saved as a new file"() {
    const p = await opened("x");
    await p.synced("synced");
    await p.tapEnd("x");
    await p.type("y");
    await p.fake(() => { fake.drive.files.a.trashed = true; });
    await p.page.locator("#save").tap();
    await p.page.getByText("Can't sync a.md").waitFor();
    await p.fake((u) => fake.picks.push(u), S + "a.md");
    await p.page.getByText("Save as a new file").tap();
    await p.page.getByText("On this phone").tap();
    await p.page.waitForFunction(() => document.querySelector("#save").disabled);
    assert.equal(await p.fake((u) => fake.files[u], S + "a.md"), "xy");
    assert.deepEqual(await p.fake(() => Object.keys(fake.copies)), []);
    return p;
  },
  async "a Drive tab closed with changes keeps them"() {
    const p = await opened("x");
    await p.synced("synced");
    await p.fake(() => { fake.drive.offline = true; });
    await p.tapEnd("x");
    await p.type("y");
    await p.page.locator(".close").tap();
    await p.page.getByText("isn't synced yet").waitFor();
    await p.page.locator("#menu-open").tap();
    assert.match(await p.page.locator("#recent").innerText(), /not synced yet/);
    await p.page.locator("#recent button").tap();
    assert.equal(await p.doc(), "xy");
    return p;
  },
};

const folder = (name) => ({ name, mimeType: "application/vnd.google-apps.folder" });

// The app with one Drive file open.
function opened(text, drive = {}) {
  const sum = (t) => "sum" + [...t].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  return phone({
    session: JSON.stringify({ v: 1, active: 0, recents: [{ uri: "gdrive:a", name: "a.md", at: 1 }], tabs: [{ uri: "gdrive:a", name: "a.md", cursor: 0 }] }),
    copies: { a: JSON.stringify({ id: "a", name: "a.md", mime: "text/markdown", md5: sum(text), base: text, text, charset: "UTF-8", eol: "\n" }) },
    drive: { files: { a: { name: "a.md", text } }, ...drive },
  });
}

async function openMenu(p, button) {
  await p.page.locator("#menu-open").tap();
  await p.page.locator(button).tap();
}

function session(text, tab = {}) {
  return JSON.stringify({ v: 1, active: 0, recents: [], tabs: [{ uri: null, name: "Note", charset: "UTF-8", eol: "\n", text, ...tab }] });
}

let failed = 0;
for (const [name, test] of Object.entries(tests)) {
  if (process.argv[2] && !name.includes(process.argv[2])) continue;
  try {
    const p = await Promise.race([test(), new Promise((_, no) => setTimeout(() => no(new Error("took too long")), 25000))]);
    const errors = p.errors;
    await p.close();
    assert.deepEqual(errors, []);
    console.log("ok   " + name);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}\n     ${e.stack.split("\n").slice(0, 12).join("\n     ")}`);
  }
}
process.exit(failed ? 1 : 0);
