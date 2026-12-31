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
    await p.page.getByText("Choose a file").tap();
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
    await p.page.waitForFunction(() => document.querySelector("#save").disabled);
    assert.equal(await p.tab(), "b.md");
    assert.equal(await p.fake((u) => fake.files[u], b), "xy");
    return p;
  },
};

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
