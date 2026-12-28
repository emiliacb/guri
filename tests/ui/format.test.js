/** The bars that give a format to what is written: the one of a page, and the short one over what is selected in a message. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { findProgram } from "../../plugins/desktop/window.js";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, open, opens, press, settled, unfold, value, write } = createBrowser(guri);
const type = (text) => cdp("Input.insertText", { text });
const MAC = process.platform === "darwin";
/** A letter with the key that an app of this computer uses for its own, and what it does there without a bar. */
const main = async (key) => {
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key, code: `Key${key.toUpperCase()}`, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0), modifiers: MAC ? 4 : 2 });
  await settled();
};
const draft = () => value('document.querySelector("#field").value');
const put = (text, from, to = from) => value(`(() => { const field = document.querySelector("#field"); field.focus(); field.value = ${JSON.stringify(text)}; field.setSelectionRange(${from}, ${to}); })()`);
const selected = () => value("getSelection().toString()");
const sidebar = () => value('document.querySelector("#left").checkVisibility()');
const on = (bar) => value(`[...document.querySelectorAll("${bar} [aria-pressed=true]")].map((one) => one.ariaLabel)`);
const written = () => value('[...document.querySelectorAll(".writer > .rubric > div > div")].map((line) => line.textContent).join("\\n")');
const boxOf = (selector) => value(`(({ left, top, right, bottom }) => ({ left, top, right, bottom }))(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`);
const mode = async (name) => {
  await click("#header .more");
  await click(".menu .item", name);
  await gone(".menu");
};
const selectAll = () => cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Unidentified", commands: ["selectAll"] });

setDefaultTimeout(20_000);
beforeAll(async () => {
  guri.create("sales", "emilia");
  await open();
  await login();
  await write("#sales");
  await opens("#sales");
  await until(() => value('document.querySelector("#field")?.isContentEditable'), "the field is of Rubric");
}, 30_000);
afterAll(close);

test("the short bar is only over what is selected in a message", async () => {
  await put("water the pots", 6);
  await settled();
  await gone(".selected-bar");
  await put("water the pots", 6, 9);
  await has(".selected-bar");
  expect((await boxOf(".selected-bar")).bottom).toBeLessThan((await boxOf("#field")).top + 12);
  await click(".selected-bar [aria-label=Bold]");
  expect([await draft(), await selected(), await on(".selected-bar")]).toEqual(["water **the** pots", "the", ["Bold"]]);
  await click(".selected-bar [aria-label=Bold]");
  expect(await draft()).toBe("water the pots");
  await press("ArrowRight");
  await gone(".selected-bar");
});

test("the short bar is only where something is seen selected, and next to the field for the keyboard", async () => {
  const isSeen = () => value('Boolean(document.querySelector(".selected-bar")?.checkVisibility({ visibilityProperty: true }))');
  await put("water\n\nthe pots", 5, 6); // only a line break
  await settled();
  expect(await isSeen()).toBe(false);
  await put("water the pots", 6, 9);
  await until(isSeen, "the bar");
  await press("Tab");
  expect([await value("document.activeElement.ariaLabel"), await isSeen()]).toEqual(["Bold", true]);
  await press("Tab");
  await gone(".selected-bar");
  expect(await value('Boolean(document.activeElement.closest("#box .send"))')).toBe(true);
});

test("the rest is in a menu, which gives the keys and the selection back, and is undone at once", async () => {
  await put("water the pots", 6, 9);
  await click(".selected-bar [aria-haspopup]");
  await has(".menu .item", "Preview of a link");
  await has(".selected-bar");
  await click(".menu .item", "Strike");
  await until(async () => await draft() === "water ~~the~~ pots", "it has the format");
  await gone(".menu");
  expect([await selected(), await value("document.activeElement.id")]).toEqual(["the", "field"]);
  await has(".selected-bar");
  await main("z");
  expect(await draft()).toBe("water the pots");
  await click(".selected-bar [aria-haspopup]");
  await press("Escape");
  await gone(".menu");
  expect([await selected(), await value("document.activeElement.id")]).toEqual(["the", "field"]);
});

test("the keys give a format to what is selected, and without a selection they are of the page", async () => {
  await put("water the pots", 6, 9);
  await main("b");
  await main("i");
  expect([await draft(), await sidebar()]).toEqual(["water ***the*** pots", true]);
  await put("water the pots", 6);
  await main("i");
  expect(await draft()).toBe("water the pots");
  if (!MAC) return;
  await main("b");
  expect(await sidebar()).toBe(false);
  await main("b");
  expect(await sidebar()).toBe(true);
  expect(await draft()).toBe("water the pots");
});

test("where nothing can be written there is no bar, and no key gives a format", async () => {
  await put("water the pots", 6, 9);
  await has(".selected-bar");
  await value('document.querySelector("#field").readOnly = true');
  await value('document.querySelector("#field").format("bold")');
  await value('document.dispatchEvent(new Event("selectionchange"))');
  await gone(".selected-bar");
  await main("b");
  expect(await draft()).toBe("water the pots");
  await put("", 0);
  if (MAC) await main("b"); // it was of the page, which hid the sidebar
});

test("a page has all of them over its title while it is written, and they stay there, but not its title", async () => {
  await guri.call("POST /wiki/pages", { name: "trip" }, { person: "emilia" });
  await unfold("Wiki");
  await click("#left .row .open", "Trip");
  await has(".mode[aria-label=Edit]");
  const isSeen = () => value('document.querySelector(".page-bar").checkVisibility({ visibilityProperty: true })');
  expect(await isSeen()).toBe(false);
  await mode("Live preview");
  await until(isSeen, "the bar is there before the text has the keys");
  await click(".writer > .rubric");
  await type("We take the hotel");
  await selectAll();
  await main("b");
  expect([await written(), await on(".page-bar"), await sidebar()]).toEqual(["**We take the hotel**", ["Bold"], true]);
  await click(".page-bar .kind");
  await click(".menu .item", "Small title");
  await until(async () => await written() === "## **We take the hotel**", "it is a title");
  await gone(".menu");
  expect([await value('document.querySelector(".kind").textContent'), await selected(), await value('document.activeElement.matches(".rubric")')]).toEqual(["Small title", "We take the hotel", true]);
  await mode("Source");
  await click(".writer > .rubric");
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Unidentified", commands: ["moveToEndOfDocument"] });
  for (let i = 0; i < 40; i++) {
    await press("Enter", "\r");
    await type(`line ${i}`);
  }
  await click(".page-bar [aria-label=Tasks]");
  expect(await written()).toEndWith("line 38\n- [ ] line 39");
  await click(".turns .mode");
  await until(() => value('document.querySelector(".turns .mode").ariaLabel === "Edit"'), "it is saved");
  await mode("Preview");
  await mode("Source");
  await click(".page-bar [aria-label=Bold]"); // nobody had the cursor there yet
  await type("last");
  expect(await written()).toEndWith("- [ ] line 39**last**");
  const bar = await boxOf(".page-bar");
  expect(bar.top).toBeGreaterThan(0);
  expect((await boxOf(".wiki h1")).bottom).toBeLessThan(0);
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Unidentified", commands: ["moveToBeginningOfDocument"] });
  await settled();
  expect((await boxOf(".writer > .rubric > div > div")).top).toBeGreaterThanOrEqual((await boxOf(".page-bar")).bottom);
});

test("the arrows go through the bar of a page, and Escape goes back to what is written", async () => {
  await value('document.querySelector(".page-bar .kind").focus()');
  await press("ArrowRight");
  await press("ArrowRight");
  expect(await value('[document.activeElement.ariaLabel, document.querySelectorAll(".page-bar [tabindex=\\"0\\"]").length]')).toEqual(["Italic", 1]);
  await press("Escape");
  expect(await value('document.activeElement.matches(".writer > .rubric")')).toBe(true);
  expect(errors).toEqual([]);
});

test("on a phone all of them are over the title of the page and stay there, and the keys stay in the field", async () => {
  await click(".turns button", "Cancel");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 500, deviceScaleFactor: 2, mobile: true });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await mode("Live preview").catch(() => {});
  await value('document.querySelector(".writer > .rubric").focus()');
  await has(".page-bar");
  const page = (top) => value(`document.querySelector(".of-pages").scrollTop = ${top}`);
  await page(0);
  await until(async () => (await boxOf(".page-bar")).bottom <= (await boxOf(".wiki h1")).top, "it is over the title");
  const { top } = await boxOf(".page-bar");
  expect(top).toBeGreaterThanOrEqual((await boxOf(".turns .mode")).bottom);
  await page(300);
  await until(async () => (await boxOf(".wiki h1")).bottom < top, "the page scrolls");
  expect((await boxOf(".page-bar")).top).toBe(top);
  const reach = async (bar) => {
    for (const name of ["Italic", "Link"]) expect((await boxOf(`${bar} [aria-label=${name}]`)).right).toBeLessThanOrEqual(390);
    await click(`${bar} [aria-label="Preview of a link"]`);
  };
  await reach(".page-bar");
  expect([(await written()).includes("![]()"), await value('document.activeElement.matches(".writer > .rubric")')]).toEqual([true, true]);
  expect(errors).toEqual([]);
});

/** Only the program knows what is selected. */
test.skipIf(!findProgram() || process.platform !== "darwin" || process.arch !== "arm64")("the window has the same bars", async () => {
  const desktop = createDesktop(guri, undefined, ["1100", "700"]);
  const { ask, key, nodes, press: push, sees } = desktop;
  const bar = (name) => nodes().find((node) => node.key === name);
  const says = (field, words) => until(() => typed[field] === words, () => `${words}, and not ${typed[field]}`);
  const typed = {};
  await desktop.open();
  const { hear } = desktop.window();
  desktop.window().hear = (said) => { if (said.typed) typed[said.typed] = said.text; hear(said); };
  await desktop.login();
  await sees("sales");
  await desktop.write("#sales");
  await key("enter");
  await ask({ do: "write", text: "water the pots" });
  expect(bar("short formats")).toBeUndefined();
  await key("alt+shift+left");
  await until(() => bar("short formats"), "the short bar");
  await push("format bold");
  await says("draft", "water the **pots**");
  await until(() => bar("format bold").checked, "bold is on");
  await key("cmd+i");
  await says("draft", "water the ***pots***");
  await push("format more");
  await push("Strike");
  await says("draft", "water the ***~~pots~~***");
  await key("cmd+z");
  await says("draft", "water the ***pots***");
  await key("cmd+b");
  await says("draft", "water the *pots*");
  const taken = () => desktop.said("menu").some(({ keys }) => keys === "cmd+b"); // the menu bar takes a key before the field
  await until(() => !taken(), "the menu bar leaves the key");
  await key("right");
  await until(() => !bar("short formats"), "the short bar is gone");
  await until(taken, "the menu bar has the key again");
  await key("cmd+b");
  await until(() => !desktop.shown().includes("Direct messages"), "without a selection the key is the one of the sidebar");
  await key("cmd+b");
  await sees("Direct messages");
  await push("Trip");
  await until(() => nodes().some(({ label }) => label === "Edit"), "the page is open");
  await push("channel options");
  await push("Live preview");
  await until(() => bar("formats"), "the bar is there before the text has the keys");
  const all = (node) => [node, ...(node.children ?? []).flatMap(all)];
  const bounds = async (name) => all((await ask({ tree: true })).tree).findLast((node) => node.name?.startsWith(name))?.bounds;
  const [left, top] = await bounds("What this line is");
  expect(left + 9).toBe((await bounds("Rename this page"))[0]); // its words have 10 before them, and the bar a border of 1
  const ends = (words) => until(() => typed.note?.split("\n").at(-1) === words, () => `${words}, and not ${typed.note}`);
  await push("format quote"); // nobody had the cursor there yet, so it starts at the end
  await ends("> - [ ] line 39");
  await ask({ do: "write", text: "!" });
  await ends("> - [ ] line 39!");
  expect((await bounds("What this line is"))[1]).toBe(top);
  expect((await bounds("Rename this page"))?.[1] ?? 0).toBeLessThan(top); // it went with the text
  await push("format list");
  await ends("> - line 39!");
  await push("format kind");
  await push("Small title");
  await ask({ do: "write", text: "?" }); // the menu gives the keys back too
  await ends("> ## line 39!?");
  await push("channel options");
  await push("Source");
  const signs = typed.note.split("**").length;
  await key("ctrl+x");
  await key("enter");
  await key("alt+shift+left");
  await key("cmd+b");
  await until(() => typed.note.split("**").length > signs, () => typed.note);
  await push("channel options");
  await push("Preview");
  await until(() => !bar("formats"), "no bar where it is only read");
  desktop.close();
  await desktop.stop();
});
