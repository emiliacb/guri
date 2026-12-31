/** What fails while a screen is drawn, with a copy of the screen that fails when a test says it. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { ROOT, addPlugin, createGateway, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const page = createBrowser(guri);
const terminal = createTerminal(guri);
const window = createDesktop(guri);

/** Puts a copy of a screen in the folder of the data, with something more written after a text of its files. */
function copyWith(name, changes) {
  const folder = join(guri.dir, "plugins", name);
  cpSync(join(ROOT, "plugins", name), folder, { recursive: true });
  for (const [file, after, code] of changes) {
    const text = readFileSync(join(folder, file), "utf8");
    if (text.split(after).length !== 2) throw new Error(`${file} does not have ${after} once`);
    writeFileSync(join(folder, file), text.replace(after, () => after + code));
  }
}

setDefaultTimeout(60_000);
beforeAll(async () => {
  copyWith("wui", [
    ["markdown.js", "export function messageNodes(app, { text, images = {}, sticker }, previews, parse = parseMarkdown) {\n", 'if (text.includes("BAD") || (text.includes("ONCE") && !globalThis.failed && (globalThis.failed = true))) throw new Error("bad format");\n'],
    ["thread.js", "  const alone = system && !person;\n", 'if (globalThis.early) throw new Error("bad message");\n'],
    ["sidebar.js", "    update(now) {\n", 'if (globalThis.breaks) throw new Error("no rows");\n'],
  ]);
  copyWith("tui", [
    ["message.js", "again = false, picked = false, titleOf, code) {\n", 'if (said?.includes("BAD")) throw new Error("bad format");\n'],
    ["sidebar.js", "  const isSide = where !== \"column\"; // where a part can go\n", 'if (globalThis.breaks) throw new Error("no rows");\n'],
    ["tui.js", "  function onData(chunk, sends = true) {\n", 'if (String(chunk) === "\\x1c") { globalThis.breaks = !globalThis.breaks; redraw(); throw new Error("bad key"); }\n'],
  ]);
  copyWith("desktop", [
    ["thread.js", "{ asked, chosen, edits, top, busyWith }) {\n", 'if (message.content.text.includes("BAD")) throw new Error("bad format");\n'],
    ["chat.js", "  function drawAll() {\n", 'if (globalThis.breaksWindow) throw new Error("bad window");\n'],
  ]);
  addPlugin(guri.dir, "odd", 'export const odd = () => ({ kind: "board", filters: {} });', { "GET /odd": { function: "odd", by: "member", help: "odd", view: "Odd", kind: "board", place: "center" } });
  guri.readPaths();
  guri.create("sales", "emilia");
  await page.open();
  await page.login();
  await page.write("#sales");
  await page.opens("sales");
});
afterAll(async () => {
  terminal.screen?.kill();
  window.stop?.();
  await page.close();
});

const texts = () => page.value('[...document.querySelectorAll(".message .text")].map((one) => one.innerHTML.replaceAll(\' class=""\', "")).join("|")');

test("in the page, a message that cannot be formatted is its plain text, and the others are formatted", async () => {
  await page.write("**one**");
  await page.write("**BAD** <b>two</b>");
  await page.write("**three**");
  await page.has(".message .text", "three");
  expect(await texts()).toMatch(/<strong>one<\/strong>.*\|\*\*BAD\*\* &lt;b&gt;two&lt;\/b&gt;\|.*<strong>three<\/strong>/);
  expect(await page.value('document.querySelectorAll(".toast").length')).toBe(0);
});

test("what failed once is drawn whole the next time", async () => {
  await page.write("**ONCE**");
  await page.write("next");
  await until(async () => (await texts()).includes("<strong>ONCE</strong>"), "it is formatted");
  expect(await page.value("globalThis.failed")).toBe(true);
});

test("and what was formatted before it failed is formatted again", async () => {
  await page.value("globalThis.early = true");
  guri.create("early", "emilia");
  await until(async () => (await texts()).startsWith("**one**|"), "it is plain");
  await page.value("globalThis.early = false");
  guri.create("late", "emilia");
  await until(async () => (await texts()).startsWith("<p><strong>one</strong></p>|"), "it is formatted");
});

test("a sidebar that fails leaves the conversation, and says it once", async () => {
  await page.value("globalThis.breaks = true");
  guri.create("other", "emilia");
  await page.has(".toast", "Something broke in the sidebars: no rows");
  await page.write("still here"); // which takes the notice away
  await page.has(".message .text", "still here");
  await page.gone(".toast");
  await page.value("globalThis.breaks = false");
  await page.write("back");
  await until(async () => (await page.rows("left")).includes("other"), "the sidebar has the new channel");
  expect(page.errors).toEqual([]);
});

test("the terminal goes on after a message, a sidebar or a key that fails", async () => {
  await terminal.open();
  await terminal.press("#sales\r");
  await terminal.sees("emilia: **BAD** <b>two</b>");
  expect(terminal.shown()).not.toContain("**one**");
  await terminal.press("\x1c");
  await terminal.sees("Something broke in the");
  await until(() => !terminal.listed().includes("#other"), "the sidebar is empty");
  await terminal.press("from here\r");
  await terminal.sees("from here");
  await terminal.press("\x1c");
  await until(() => terminal.listed().includes("#other"), () => `the sidebar in: ${terminal.listed()}`);
});

const ODD = "Something broke here";

test("a view with something wrong leaves the rest in the page and in the terminal", async () => {
  await page.click(".view-link .open", "Odd");
  await page.has("#center", ODD);
  await page.click("#left .row", "sales");
  await page.has(".message .text", "back");
  await terminal.click("Odd");
  await terminal.sees(ODD);
  await terminal.press("\x1b");
  await terminal.press("#sales\r");
  await terminal.sees("from here");
});

test("and the window, also when all of it fails", async () => {
  await window.open();
  await window.login();
  await window.isHome();
  await window.write("#sales");
  await window.key("enter");
  await window.sees("**BAD** <b>two</b>");
  expect(window.shown()).not.toContain("**one**");
  globalThis.breaksWindow = true;
  await window.hear({});
  await window.sees("Something broke in the window: bad window");
  globalThis.breaksWindow = false;
  await window.write("from the window");
  await window.key("enter");
  await window.sees("from the window");
  await window.press("Odd");
  await window.sees(ODD);
  await window.press("#sales");
  await window.sees("from the window");
});
