import assert from "node:assert/strict";
import { phone, S } from "./phone.mjs";

const tests = {
  async "a line shows its markdown only in markdown mode"() {
    const p = await phone({ files: {}, session: session("## My header here\n\nPlain") });
    const text = () => p.page.locator(".cm-line").first().innerText();
    assert.equal(await text(), "My header here");
    assert.equal(await p.page.locator(".line-tools").isVisible(), false);
    await p.tapEnd("My header");
    await p.tool("Edit").tap();
    assert.equal(await text(), "## My header here");
    await p.tapEnd("Plain");
    assert.equal(await text(), "My header here");
    assert.equal(await p.page.locator(".line-tools").isVisible(), false);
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
  async "typed markdown is formatted at once, without entering markdown mode"() {
    const p = await phone({ session: session("") });
    const first = async () => (await p.lines())[0];
    await p.page.locator(".cm-content").tap();
    await p.type("#");
    assert.equal(await first(), "#"); // still visible: it isn't a heading yet
    await p.type("# Hi **yo");
    assert.equal(await first(), "Hi **yo");
    await p.type("u**");
    assert.equal(await first(), "Hi you");
    await p.type(" [a](b.md) `c` x");
    assert.equal(await first(), "Hi you a c x");
    assert.equal(await p.page.locator(".r-raw").count(), 0);
    await p.key("Enter");
    await p.key("Enter");
    await p.type("-");
    assert.equal((await p.lines())[2], "-");
    await p.type(" ");
    assert.equal((await p.lines())[2], "•");
    await p.type("a");
    await p.key("Enter");
    await p.type("b");
    await p.key("Enter");
    await p.key("Enter");
    await p.type("```js");
    await p.key("Enter");
    await p.type("let a = 1;");
    const text = "## Hi **you** [a](b.md) `c` x\n\n- a\n- b\n```js\nlet a = 1;\n```";
    assert.equal(await p.doc(), text);
    await p.key("ArrowDown");
    await p.type("after");
    assert.equal(await p.doc(), text + "\nafter");
    assert.equal(await p.page.locator(".r-raw").count(), 0);
    await p.tool("Edit").waitFor({ state: "hidden" });
    return p;
  },
  async "a dash typed under some text doesn't make it a heading"() {
    const p = await phone({ session: session("text") });
    await p.tapEnd("text");
    await p.key("Enter");
    await p.type("- ");
    assert.equal(await p.page.locator(".r-h").count(), 0);
    await p.type("item");
    assert.deepEqual(await p.lines(), ["text", "•item"]);
    return p;
  },
  async "completing a link in the middle of its text leaves the cursor after it"() {
    const p = await phone({ session: session("[x(b.md) y") });
    await p.page.locator(".cm-content").tap();
    await p.key("Home");
    await p.key("ArrowRight");
    await p.key("ArrowRight");
    await p.type("]");
    await p.type("!");
    assert.equal(await p.doc(), "[x](b.md)! y");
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
    assert.equal(await p.page.locator(".cm-line").nth(1).innerText(), "x");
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
    await p.page.locator(".r-check").first().tap({ force: true });
    assert.equal(await p.doc(), "- [x] milk\n- [x] eggs");
    return p;
  },
  async "a changed file lights the save icon until it is saved"() {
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
    assert.equal((await p.tab()).replace(/\s/g, ""), "a.md");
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
    await p.tool("Link to a file").tap();
    await p.page.getByText("A file on this phone").tap();
    await p.tool("Open My plan (1).md").waitFor();
    assert.equal(await p.doc(), "x\n[the plan](../Work/My%20plan%20%281%29.md)");
    await p.tool("Open My plan").tap();
    await p.page.waitForFunction(() => document.querySelector(".tab.on").innerText.includes("plan"));
    assert.equal(await p.page.locator(".cm-line").first().innerText(), "The plan");
    assert.equal(await p.page.locator(".tab").count(), 2);
    return p;
  },
  async "a link to a heading in the same file is chosen and followed"() {
    const p = await phone({ session: session("x\n\n# Início & **fim**\n\ntext\n\n## Notes\n\n```\n# code\n```\n\n## Notes\n\nlast") });
    await p.tapEnd("x");
    await p.key("Enter");
    await p.type("[](");
    await p.tool("Link to").tap();
    await p.page.getByText("A heading in this file").tap();
    assert.deepEqual(await p.page.locator("#sheet .row").allInnerTexts(), ["Início & fim", "Notes", "Notes"]);
    await p.page.locator("#sheet .row").first().tap();
    assert.match(await p.doc(), /^x\n\[Início & fim\]\(#início--fim\)\n/);
    await p.tool("Go to Início & fim").tap();
    assert.equal(await p.place(), "4/16");
    // an existing link is changed, here to the second of two equal headings, which is then collapsed away
    await p.tapEnd("x");
    await p.key("ArrowDown");
    await p.key("End");
    await p.tool("Edit").tap();
    await p.tool("Link to").tap();
    await p.page.getByText("A heading in this file").tap();
    await p.page.locator("#sheet .row").nth(2).tap();
    assert.match(await p.doc(), /\]\(#notes-1\)\n/);
    await p.page.locator(".r-h1").tap();
    await p.fold("Collapse Início & fim").tap();
    await p.tapEnd("Início & fim");
    await p.tool("Go to Notes").tap();
    assert.equal(await p.place(), "14/16");
    // with "#" typed, the headings come at once
    await p.tapEnd("last");
    await p.key("Enter");
    await p.type("[see](#");
    await p.tool("Link to").tap();
    await p.page.locator("#sheet .row").nth(1).tap();
    assert.match(await p.doc(), /\n\[see\]\(#notes\)$/);
    return p;
  },
  async "web links open outside, and other files in their own app"() {
    const a = S + "a.md", pdf = S + "b.pdf";
    const p = await phone({ session: session("[site](https://a.b/c)\n[doc](b.pdf)\n[gone](c.md)", { uri: a, name: "a.md" }), files: { [a]: "[site](https://a.b/c)\n[doc](b.pdf)\n[gone](c.md)", [pdf]: "" } });
    await p.tapEnd("site");
    await p.tool("Open a.b/c").tap();
    await p.tapEnd("doc");
    await p.tool("Open b.pdf").tap();
    await p.page.waitForFunction(() => fake.external.length === 2);
    assert.deepEqual(await p.fake(() => fake.external), [["https://a.b/c", ""], [pdf, "application/pdf"]]);
    await p.tapEnd("gone");
    await p.tool("Open c.md").tap();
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
    await p.page.waitForFunction((u) => fake.files[u] === "xyz", a); // and goes to its file
    return p;
  },
  async "local files save themselves after a pause, and when leaving"() {
    const a = S + "a.md";
    const p = await phone({ session: session("x", { uri: a, name: "a.md" }), files: { [a]: "x" } });
    await p.tapEnd("x");
    await p.type("y");
    assert.equal((await p.tab()).replace(/\s/g, ""), "a.md");
    assert.equal(await p.fake((u) => fake.files[u], a), "x");
    await p.page.waitForFunction((u) => fake.files[u] === "xy" && document.querySelector("#save").disabled, a, { timeout: 5000 });
    assert.equal((await p.tab()).trim(), "a.md");
    await p.type("z");
    await p.fake(() => Rock.flush());
    await p.page.waitForFunction((u) => fake.files[u] === "xyz", a, { timeout: 1000 });
    await p.type("!"); // closing the tab asks nothing any more
    await p.page.locator(".close").tap();
    await p.page.waitForFunction(() => document.querySelector(".tab.on").innerText.includes("Untitled"));
    assert.equal(await p.fake((u) => fake.files[u], a), "xyz!");
    assert.equal(await p.page.locator("#sheet").isVisible(), false);
    return p;
  },
  async "a file that can't save itself says so and never overwrites a newer one"() {
    const a = S + "a.md";
    const p = await phone({ session: session("x", { uri: a, name: "a.md" }), files: { [a]: "x" } });
    await p.tapEnd("x");
    await p.type("y");
    await p.fake((u) => { fake.files[u] = "theirs"; }, a);
    await p.page.locator("#save.failed").waitFor();
    assert.match(await p.page.locator("#toast").innerText(), /changed outside Rock/);
    await p.type("z");
    await p.page.waitForTimeout(2500);
    assert.equal(await p.fake((u) => fake.files[u], a), "theirs");
    await p.page.locator("#save").tap();
    await p.page.getByText("Save my version").tap();
    await p.page.waitForFunction((u) => fake.files[u] === "xyz", a);
    await p.fake(() => { fake.readOnly = true; });
    await p.tapEnd("xyz");
    await p.type("1");
    await p.page.locator("#save.failed").waitFor();
    await p.page.locator("#save").tap();
    await p.page.getByText("Can't save a.md").waitFor();
    await p.page.getByText("Cancel").tap();
    await p.page.locator("#save.failed").waitFor();
    assert.equal(await p.doc(), "xyz1");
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

  /* ---------- the bottom bar ---------- */

  async "the bar shows the line, undoes and redoes, and keeps the keyboard"() {
    const p = await phone({ session: session("one\ntwo\nthree") });
    assert.equal(await p.place(), "1/3");
    assert.equal(await p.page.locator("#undo").isDisabled(), true);
    await p.tapEnd("two");
    assert.equal(await p.place(), "2/3");
    await p.type("x");
    await p.page.locator("#undo").tap();
    assert.equal(await p.doc(), "one\ntwo\nthree");
    await p.page.locator("#redo").tap();
    assert.equal(await p.doc(), "one\ntwox\nthree");
    assert.equal(await p.page.evaluate(() => document.activeElement.className.includes("cm-content")), true);
    const [find, bar, editor] = await p.page.evaluate(() => ["#find", "#bar", "#editor"].map((s) => document.querySelector(s).getBoundingClientRect().toJSON()));
    assert.equal(bar.bottom, await p.page.evaluate(() => innerHeight));
    assert.equal(bar.top, editor.bottom);
    assert.equal(find.height, 0);
    return p;
  },
  async "search finds without accents, steps around, and reaches hidden text"() {
    const p = await phone({ session: session("# Pão\n\npao e PÃO\n\n## Under\n\n[site](https://pao.com)\n\nend") });
    await p.page.locator("#search").tap();
    await p.type("pao");
    const count = () => p.page.locator("#find-count").innerText();
    assert.equal(await count(), "1/4");
    assert.equal(await p.page.locator(".r-found").count(), 3); // the fourth is in a hidden address
    const boxes = await p.page.evaluate(() => ["#find", "#bar"].map((s) => document.querySelector(s).getBoundingClientRect().toJSON()));
    assert.equal(boxes[0].bottom, boxes[1].top);
    for (const want of ["2/4", "3/4", "4/4"]) { await p.page.locator("#find-next").tap(); assert.equal(await count(), want); }
    assert.equal(await p.line("site").innerText(), "site"); // its text stands for the address
    assert.equal(await p.page.locator(".r-found-now").innerText(), "site");
    assert.equal(await p.place(), "7/9");
    await p.key("Enter");
    assert.equal(await count(), "1/4");
    await p.page.locator("#find-prev").tap();
    assert.equal(await count(), "4/4");
    await p.page.locator("#find-close").tap();
    await p.type("!"); // writing goes on after the link, and its address is whole
    assert.match(await p.doc(), /\[site\]\(https:\/\/pao\.com\)!\n/);
    await p.page.locator("#search").tap();
    await p.type("pao");
    await p.type("z");
    assert.equal(await count(), "0/0");
    assert.equal(await p.fake(() => Rock.back()), true);
    assert.equal(await p.page.locator("#find").isVisible(), false);
    assert.equal(await p.page.locator(".r-found").count(), 0);
    return p;
  },
  async "save as keeps the first file and goes on in the new one"() {
    const a = S + "a.md", b = S + "b.md";
    const p = await phone({ session: session("x", { uri: a, name: "a.md" }), files: { [a]: "x" } });
    await p.tapEnd("x");
    await p.type("y");
    await p.fake((u) => fake.picks.push(u), b);
    await p.page.locator("#save-as").tap();
    await p.page.getByText("On this phone").tap();
    await p.page.waitForFunction(() => document.querySelector(".tab.on").innerText.includes("b.md"));
    assert.deepEqual(await p.fake(() => Object.values(fake.files)), ["x", "xy"]);
    return p;
  },
  async "save as of a Drive file leaves the first one in Drive and in the menu"() {
    const p = await opened("x");
    await p.synced("synced");
    await p.page.locator("#save-as").tap();
    await p.page.getByText("In Google Drive").tap();
    await p.page.locator("#drive-name").fill("b.md");
    await p.page.locator(".row", { hasText: "a.md" }).waitFor();
    await p.page.locator("#drive-save-here").tap();
    await p.page.waitForFunction(() => document.querySelector(".tab.on").innerText.includes("b.md"));
    await p.synced("synced");
    assert.equal(await p.remote("a"), "x");
    assert.equal(await p.remote("new1"), "x");
    await p.page.locator("#menu-open").tap();
    assert.match(await p.page.locator("#recent").innerText(), /b\.md[^]*a\.md/);
    return p;
  },

  async "special characters come from the bar and the full list"() {
    const p = await phone({ session: session("ab") });
    await p.tapEnd("ab");
    await p.page.locator("#chars-open").tap();
    const [chars, bar] = await p.page.evaluate(() => ["#chars", "#bar"].map((s) => document.querySelector(s).getBoundingClientRect().toJSON()));
    assert.equal(chars.bottom, bar.top);
    await p.page.locator("#chars-recent button", { hasText: "•" }).tap();
    await p.page.locator("#chars-recent button", { hasText: "•" }).tap();
    assert.equal(await p.doc(), "ab••");
    await p.page.locator("#chars-all").tap();
    await p.page.locator("#glyph-groups").getByText("Greek").tap();
    await p.page.waitForFunction(() => document.querySelector("#glyph-groups [aria-current=true]").innerText === "Greek");
    await p.page.locator("#glyph-list").getByRole("button", { name: "λ", exact: true }).tap();
    assert.equal(await p.doc(), "ab••λ");
    assert.equal(await p.page.locator("#glyphs").isVisible(), false);
    assert.equal(await p.page.evaluate(() => document.activeElement.className.includes("cm-content")), true);
    assert.deepEqual((await p.page.locator("#chars-recent button").allInnerTexts()).slice(0, 3), ["λ", "•", "→"]);
    await p.page.locator("#chars-all").tap();
    assert.equal(await p.fake(() => Rock.back()), true);
    assert.equal(await p.page.locator("#glyphs").isVisible(), false);
    await p.page.locator("#search").tap(); // one bar at a time
    assert.equal(await p.page.locator("#chars").isVisible(), false);
    await p.doc();
    const kept = await p.fake(() => fake.session);
    await p.close();
    const q = await phone({ session: kept });
    await q.page.locator("#chars-open").tap();
    assert.equal(await q.page.locator("#chars-recent button").first().innerText(), "λ");
    return q;
  },
  async "the bottom bar fits a narrow phone"() {
    const p = await phone({ width: 340, session: session("x\n".repeat(12345)) });
    const [place, undo] = await p.page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector("#place")); return [r.getBoundingClientRect().right, document.querySelector("#undo").getBoundingClientRect().left]; });
    assert.ok(place <= undo, `${place} ${undo}`);
    assert.ok(await p.page.evaluate(() => document.querySelector("#save-as").getBoundingClientRect().right <= innerWidth));
    return p;
  },

  /* ---------- headings ---------- */

  async "a heading collapses and expands, and nothing hidden gets lost"() {
    const text = "# A\n\na1\n\n## B\n\nb1\n\n```\n# not a heading\n```\n\n# C\n\nc1";
    const p = await phone({ session: session(text) });
    const all = () => p.page.locator(".fold-buttons button").evaluateAll((b) => b.map((x) => x.ariaLabel));
    assert.deepEqual(await all(), ["Collapse A", "Collapse B", "Collapse C"]); // without any cursor
    await p.fold("Collapse A").tap();
    assert.equal(await p.page.evaluate(() => document.activeElement === document.body), true); // no keyboard
    assert.deepEqual(await p.lines(), ["A", "", "C", "", "c1"]);
    await p.fold("Expand A").waitFor();
    assert.deepEqual(await all(), ["Expand A", "Collapse C"]);
    await p.tapEnd("A");
    await p.type("!"); // typing in the heading works as usual
    assert.match(await p.doc(), /^# A!\n\na1/);
    await p.key("Delete"); // would delete what is hidden: expands instead
    assert.equal((await p.lines()).length, 15);
    assert.match(await p.doc(), /^# A!\n\na1/);
    await p.fold("Collapse A!").tap();
    await p.key("ArrowDown");
    assert.equal(await p.place(), "12/15");
    await p.key("Backspace");
    assert.equal((await p.lines()).length, 15);
    assert.equal(await p.doc(), text.replace("# A", "# A!"));
    await p.tapEnd("b1"); // the cursor moves up when its text gets hidden
    await p.fold("Collapse A!").tap();
    assert.equal(await p.place(), "1/15");
    await p.key("Enter"); // a new line under the heading shows what is there
    assert.equal(await p.doc(), text.replace("# A", "# A!\n"));
    assert.equal((await p.lines()).length, 16);
    await p.fold("Collapse C").tap();
    await p.fold("Expand C").tap();
    assert.equal((await p.lines()).length, 16);
    await p.tapEnd("c1");
    assert.equal(await p.page.locator(".line-tools").isVisible(), false);
    return p;
  },
  async "the cursor passes over collapsed text"() {
    const p = await phone({ session: session("# A\n\na1\n\n# C\n\nc1") });
    await p.tapEnd("A");
    await p.key("End");
    await p.fold("Collapse A").tap();
    await p.key("ArrowRight");
    assert.equal(await p.place(), "4/7");
    await p.key("ArrowLeft");
    assert.equal(await p.place(), "1/7");
    await p.type("x");
    assert.match(await p.doc(), /^# Ax\n\na1/);
    return p;
  },
  async "collapsed headings are remembered for each file"() {
    const a = S + "a.md", b = S + "b.md", text = "# A\n\na1\n\n# A\n\na2\n\n## D\n\nd1";
    const one = await phone({ session: session(text, { uri: a, name: "a.md" }), files: { [a]: text, [b]: text } });
    await one.fold("Collapse A").nth(1).tap();
    assert.deepEqual(await one.lines(), ["A", "", "a1", "", "A"]);
    await one.page.locator(".close").tap(); // also when its tab is closed
    await one.fake((u) => fake.picks.push(u), b);
    await openMenu(one, "#open-file");
    await one.page.waitForFunction(() => document.querySelector(".tab.on").innerText.includes("b.md"));
    assert.equal((await one.lines()).length, 11);
    await one.doc();
    const kept = await one.fake(() => fake.session);
    await one.close();
    // changed elsewhere in the meantime: the same heading is found again
    const p = await phone({ session: kept, files: { [a]: "new first line\n\n" + text, [b]: text } });
    await p.fake((u) => fake.picks.push(u), a);
    await openMenu(p, "#open-file");
    await p.page.waitForFunction(() => document.querySelector(".tab.on").innerText.includes("a.md"));
    assert.deepEqual(await p.lines(), ["new first line", "", "A", "", "a1", "", "A"]);
    return p;
  },
  async "search expands a collapsed heading when the text is under it"() {
    const p = await phone({ session: session("# A\n\nfind me\n\n# C") });
    await p.tapEnd("A");
    await p.fold("Collapse A").tap();
    await p.page.locator("#search").tap();
    await p.type("find");
    assert.equal((await p.lines()).length, 5);
    await p.page.locator("#find-close").tap();
    await p.type("!"); // replaces nothing
    assert.match(await p.doc(), /\nfind! me\n/);
    return p;
  },

  async "a separator line under some text makes no heading of it"() {
    const p = await phone({ session: session("one\ntwo\n===\n\nthree\n---\n\nfour") });
    assert.equal(await p.page.locator(".r-h").count(), 0);
    assert.equal(await p.page.locator(".r-hr").count(), 1);
    return p;
  },
  async "Enter before bold text or a link takes its hidden signs along"() {
    for (const [text, want] of [["**bold** x", "\n**bold** x"], ["- **bold** x", "- \n- **bold** x"], ["1. bold\n2. b", "1. \n2. bold\n3. b"], ["- [ ] bold", "- [ ] \n- [ ] bold"], ["## **bold** x", "\n## **bold** x"], ["[bold](a.md)", "\n[bold](a.md)"], ["***bold***", "\n***bold***"]]) {
      const p = await phone({ session: session("a\n\n" + text) });
      await p.tapEnd("bold");
      await p.key("Home");
      await p.key("Enter");
      assert.equal(await p.doc(), "a\n\n" + want);
      await p.close();
    }
    return phone({ session: session("a") });
  },
  async "collapsing never scrolls to a cursor that is out of sight"() {
    const text = "# Top\n\ncursor\n\n" + Array.from({ length: 12 }, (_, i) => `## H${i}\n\n` + "text\n".repeat(8)).join("\n");
    const p = await phone({ session: session(text) });
    const at = (name) => p.page.evaluate((n) => [...document.querySelectorAll(".r-h")].find((h) => h.innerText === n)?.getBoundingClientRect().top, name);
    const tap = async (name) => { const b = await p.fold(name).boundingBox(); await p.page.touchscreen.tap(b.x + 20, b.y + 20); await p.page.waitForTimeout(150); };
    await p.tapEnd("cursor");
    await p.page.evaluate(() => { document.querySelector(".cm-scroller").scrollTop = 1500; });
    await p.page.waitForTimeout(200);
    const name = await p.page.evaluate(() => [...document.querySelectorAll(".r-h")].map((h) => [h.innerText, h.getBoundingClientRect().top]).find(([, y]) => y > 120)[0]);
    const before = await at(name);
    await tap("Collapse " + name);
    assert.ok(Math.abs((await at(name)) - before) < 2);
    assert.equal(await p.page.evaluate(() => document.activeElement === document.body), true); // so no keyboard opens
    await tap("Expand " + name);
    assert.ok(Math.abs((await at(name)) - before) < 2);
    // also when the keyboard opens for another reason, with the cursor out of sight
    await p.page.evaluate(() => document.querySelector(".cm-content").focus({ preventScroll: true }));
    await p.page.evaluate(() => { document.querySelector(".cm-scroller").scrollTop = 1500; });
    await p.page.setViewportSize({ width: 393, height: 480 });
    await p.page.waitForTimeout(200);
    assert.ok(await p.page.evaluate(() => document.querySelector(".cm-scroller").scrollTop) > 1400);
    return p;
  },
  async "Android finds the text itself where a line begins"() {
    const p = await phone({ session: session("plain\n- item one\n- [ ] task\n  - [x] under\n- **bold** x\n- [link](a.md) x\n- `code` x\n- *em* x\n\n10. num\n\n**bold** y\n\n## Head") });
    const bad = await p.page.evaluate(() => [...document.querySelectorAll(".cm-line")].flatMap((line) => {
      const walk = document.createTreeWalker(line, 4);
      let text;
      while ((text = walk.nextNode()) && text.parentElement.closest(".r-marker"));
      if (!text) return [];
      const r = document.createRange();
      r.setStart(text, 0); r.setEnd(text, 1);
      const b = r.getBoundingClientRect();
      // The invisible images are where the cursor is drawn: they have to stay at the text.
      const astray = [...line.querySelectorAll(".cm-widgetBuffer")].filter((i) => i.compareDocumentPosition(text) & 4 && !i.nextElementSibling?.matches(".r-marker") && Math.abs(i.getBoundingClientRect().left - b.left) > 1);
      if (astray.length) return [`${line.innerText}: image ${astray[0].getBoundingClientRect().left - b.left}`];
      const gap = line.querySelector(".r-marker") ? [-5] : [];
      return [...gap, -1, -0.6, 0, 1].filter((d) => {
        const at = document.caretRangeFromPoint(b.left + d, b.bottom - 2);
        return !document.elementFromPoint(b.left + d, b.bottom - 2).isContentEditable || at.startContainer !== text || at.startOffset;
      }).map((d) => `${line.innerText} ${d}`);
    }));
    assert.deepEqual(bad, []);
    return p;
  },

  /* ---------- dragging ---------- */

  async "list items are dragged, with what is under them"() {
    const cases = [
      // text, what, where, target, how far to the right, result
      ["- a\n- b\n- c", "c", "above", "a", 0, "- c\n- a\n- b"],
      ["- a\n- b\n- c", "a", "below", "c", 0, "- b\n- c\n- a"],
      ["- a\n- b\n- c\n\nend", "a", "below", "c", 0, "- b\n- c\n- a\n\nend"],
      ["- a\n  - a1\n  - a2\n- b\n- c", "a", "below", "b", 0, "- b\n- a\n  - a1\n  - a2\n- c"],
      ["- a\n  - a1\n  - a2\n- b", "b", "above", "a2", 0, "- a\n  - a1\n  - b\n  - a2"],
      ["- a\n  - a1\n  - a2\n- b", "a1", "below", "b", 0, "- a\n  - a2\n- b\n- a1"],
      ["- a\n  - a1\n- b\n- c", "c", "below", "a1", 0, "- a\n  - a1\n- c\n- b"],
      ["- a\n  - a1\n- b\n- c", "c", "below", "a1", 30, "- a\n  - a1\n  - c\n- b"], // to the right: one level deeper
      ["- a\n  - a1\n  - a2", "a2", "below", "a2", -30, "- a\n  - a1\n- a2"], // in place, one level up
      ["1. a\n2. b\n3. c", "c", "above", "a", 0, "1. c\n2. a\n3. b"],
      ["5. a\n6. b\n7. c", "a", "below", "c", 0, "5. b\n6. c\n7. a"],
      ["1. a\n1. b\n1. c", "a", "below", "c", 0, "1. b\n1. c\n1. a"],
      ["1. a\n2. b\n\ntext\n\n- x\n- y", "y", "above", "b", 0, "1. a\n2. y\n3. b\n\ntext\n\n- x"],
      ["1. a\n2. b\n3. c\n\ntext\n\n- x\n- y", "a", "below", "y", 0, "1. b\n2. c\n\ntext\n\n- x\n- y\n- a"],
      ["- a\n\n- b\n\n- c\n\nend", "c", "above", "a", 0, "- c\n\n- a\n\n- b\n\nend"],
      ["- a\n\n- b\n\n- c\n\nend", "a", "below", "c", 0, "- b\n\n- c\n\n- a\n\nend"],
      ["- [ ] a\n- [x] b\n- [ ] c", "b", "below", "c", 0, "- [ ] a\n- [ ] c\n- [x] b"],
      ["> - a\n> - b\n> - c", "c", "above", "a", 0, "> - c\n> - a\n> - b"],
      ["- a\n  more of a\n- b", "a", "below", "b", 0, "- b\n- a\n  more of a"],
      ["- a\n- b\n- c", "b", "below", "b", 0, "- a\n- b\n- c"], // put back
      ["- only\n\ntext", "only", "below", "text", 0, "- only\n\ntext"],
      ["- x\n\ntext\n\n- a\n- b", "x", "above", "b", 0, "\ntext\n\n- a\n- x\n- b"],
      ["- a\n- b\n", "a", "below", "b", 0, "- b\n- a\n"],
    ];
    const wrong = [];
    for (const [text, what, where, target, dx, want] of cases) {
      const p = await phone({ session: session(text) });
      await p.drag(what, where, target, { dx });
      const got = await p.doc();
      if (got !== want) wrong.push({ text, what, where, target, dx, want, got });
      if (got !== text) {
        await p.page.locator("#undo").tap(); // one step takes it all back
        if ((await p.doc()) !== text) wrong.push({ undo: text, got: await p.doc() });
      }
      assert.equal(await p.page.locator(".drag-ghost, .drag-mark, .drag-shade").count(), 0);
      assert.deepEqual(p.errors, []);
      await p.close();
    }
    assert.deepEqual(wrong, []);
    return phone({ session: session("") });
  },
  async "headings are dragged with their sections"() {
    const doc = "# A\n\na\n\n## A1\n\na1\n\n## A2\n\na2\n\n# B\n\nb\n\n# C\n\nc";
    const cases = [
      [doc, "#C", "above", "A", "# C\n\nc\n\n# A\n\na\n\n## A1\n\na1\n\n## A2\n\na2\n\n# B\n\nb"],
      [doc, "#A", "above", "C", "# B\n\nb\n\n# A\n\na\n\n## A1\n\na1\n\n## A2\n\na2\n\n# C\n\nc"],
      [doc, "#A", "below", "c", "# B\n\nb\n\n# C\n\nc\n\n# A\n\na\n\n## A1\n\na1\n\n## A2\n\na2"],
      [doc, "#A2", "above", "A1", "# A\n\na\n\n## A2\n\na2\n\n## A1\n\na1\n\n# B\n\nb\n\n# C\n\nc"],
      [doc, "#A1", "above", "C", "# A\n\na\n\n## A2\n\na2\n\n# B\n\nb\n\n## A1\n\na1\n\n# C\n\nc"], // into another section
      [doc, "#B", "below", "b", doc],
      ["# A\na\n# B\nb\n", "#B", "above", "A", "# B\nb\n# A\na\n"],
      ["# A\n# B\n\nb", "#A", "below", "b", "# B\n\nb\n# A"], // nothing under it
    ];
    const wrong = [];
    for (const [text, what, where, target, want] of cases) {
      const p = await phone({ session: session(text), height: 1000 });
      await p.drag(what, where, target);
      const got = await p.doc();
      if (got !== want) wrong.push({ text, what, where, target, want, got });
      assert.deepEqual(p.errors, []);
      await p.close();
    }
    assert.deepEqual(wrong, []);
    return phone({ session: session("") });
  },
  async "a collapsed heading is dragged whole, and stays collapsed"() {
    const p = await phone({ session: session("# A\n\na\n\n# B\n\nb\n\n# C\n\nlast") });
    await p.tapEnd("last");
    await p.fold("Collapse A").tap();
    await p.fold("Collapse B").tap();
    await p.drag("#A", "above", "C");
    assert.equal(await p.doc(), "# B\n\nb\n\n# A\n\na\n\n# C\n\nlast");
    assert.deepEqual(await p.lines(), ["B", "", "A", "", "C", "", "last"]);
    assert.equal(await p.place(), "11/11"); // the cursor is still in its text
    return p;
  },
  async "dragging lifts only after holding, scrolls near the edge, and can be tapped as before"() {
    const p = await phone({ session: session("- [ ] first\n" + Array.from({ length: 60 }, (_, i) => `- item ${i}`).join("\n")) });
    await p.drag("first", "below", "item 3", { hold: 0 }); // moving at once scrolls instead
    assert.match(await p.doc(), /^- \[ \] first\n- item 0/);
    await p.page.evaluate(() => { document.querySelector(".cm-scroller").scrollTop = 0; });
    await p.page.waitForTimeout(200);
    await p.page.locator(".r-check").tap({ force: true });
    assert.match(await p.doc(), /^- \[x\] first/);
    await p.page.locator(".r-bullet").nth(1).tap({ force: true });
    assert.equal(await p.place(), "3/61");
    const touch = await p.drag("first", 715, null, { drop: false });
    await p.page.locator(".drag-ghost").waitFor();
    await p.page.waitForTimeout(1500);
    assert.ok(await p.page.evaluate(() => document.querySelector(".cm-scroller").scrollTop) > 300);
    await touch.end();
    await p.page.waitForTimeout(100);
    const at = (await p.doc()).split("\n").indexOf("- [x] first");
    assert.ok(at > 30, `dropped at ${at}`);
    return p;
  },

  /* ---------- looks ---------- */

  async "wrapped rows keep the indentation of their line"() {
    const long = " word".repeat(30).trim();
    const p = await phone({ session: session([`    \u200b${long}`, `- ${long}`, `  - ${long}`, `> ${long}`, "```", `      ${long}`, `\t\t${long}`, "```", long].join("\n")) });
    await p.page.evaluate(() => document.fonts.ready);
    await p.page.waitForTimeout(200);
    const starts = () => p.page.evaluate(() => [...document.querySelectorAll(".cm-line")].map((line) => {
      const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT), rows = new Map();
      for (let n; (n = walk.nextNode());) for (const m of n.data.matchAll(/word/g)) {
        const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + 4);
        const b = r.getBoundingClientRect(); if (!rows.has(Math.round(b.top))) rows.set(Math.round(b.top), b.left);
      }
      return [...rows.values()];
    }));
    const check = (all) => all.forEach((rows, i) => { if (rows.length) assert.ok(rows.length > 2 && rows.every((x) => Math.abs(x - rows[0]) < 1.5), `line ${i + 1}: ${rows}`); });
    check(await starts());
    await p.page.locator(".cm-line").nth(2).tap(); // also in markdown mode
    await p.tool("Edit").tap();
    await p.page.waitForTimeout(100);
    check(await starts());
    return p;
  },
  async "wrapped rows keep their indentation in code files"() {
    const a = S + "a.js", text = `    ${"word ".repeat(40)}\n\t${"word ".repeat(40)}`;
    const p = await phone({ session: session(text, { uri: a, name: "a.js" }), files: { [a]: text } });
    const same = await p.page.evaluate(() => [...document.querySelectorAll(".cm-line")].map((l) => { const s = getComputedStyle(l); return parseFloat(s.paddingLeft) > 20 && parseFloat(s.paddingLeft) === -parseFloat(s.textIndent); }));
    assert.deepEqual(same, [true, true]);
    return p;
  },
  async "emoji have no colors"() {
    const all = ["😀", "❤️", "☀️", "1️⃣", "🇧🇷", "👨‍👩‍👧", "👍🏽", "✅", "**🚀**", "`⚠️`", "# 🎉", "- ☕", "❤", "✔️"];
    const p = await phone({ session: session(all.join("\n\n") + "\n\nend") });
    await p.page.evaluate(() => document.fonts.load('20px "Rock Emoji"', "😀❤️"));
    await p.page.waitForTimeout(500);
    const wrong = [];
    for (const [i, emoji] of all.entries()) {
      const png = (await p.page.locator(".cm-line").nth(i * 2).screenshot()).toString("base64");
      const { colored, dark } = await p.page.evaluate(async (b) => {
        const img = new Image(); img.src = "data:image/png;base64," + b; await img.decode();
        const c = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height }).getContext("2d");
        c.drawImage(img, 0, 0);
        const d = c.getImageData(0, 0, img.width, img.height).data;
        let colored = 0, dark = 0;
        for (let i = 0; i < d.length; i += 4) { const hi = Math.max(d[i], d[i + 1], d[i + 2]), lo = Math.min(d[i], d[i + 1], d[i + 2]); if (hi - lo > 40) colored++; if (hi < 90) dark++; }
        return { colored, dark };
      }, png);
      if (colored > (emoji.startsWith("- ") ? 150 : 0) || dark < 40) wrong.push(`${emoji} ${colored}/${dark}`);
    }
    assert.deepEqual(wrong, [], `in Chrome ${p.page.context().browser().version()}`);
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
    assert.equal((await p.tab()).replace(/\s/g, ""), "a.md");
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
    await p.tool("Link to a file").tap();
    await p.page.locator("#sheet").getByText("A Google Drive file").tap();
    await p.page.getByText("Plan.md").tap();
    await p.tool("Open Plan.md").waitFor();
    assert.equal(await p.doc(), "x\n[plan](https://drive.google.com/file/d/b/view)");
    await p.tool("Open Plan.md").tap();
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
    const p = await Promise.race([test(), new Promise((_, no) => setTimeout(() => no(new Error("took too long")), 90000))]);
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
