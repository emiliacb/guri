/** The one button of a page, which writes it and goes back to reading it, and the ways to see it. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addPlugin, createData, createGateway, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const dir = createData();
addPlugin(dir, "far", 'export const run = () => ({ output: "", errors: "", code: 0 });', { "host/far/run": { function: "run", title: "Far server", help: "run it far" } });
const guri = createGateway(dir);
const terminal = createTerminal(guri);
const archive = (path) => guri.call("PATCH /channels/:channel", { channel: path, status: "archived" }, { person: "emilia" });
const { cdp, click, close, errors, gone, has, login, open, press, unfold, value } = createBrowser(guri);

beforeAll(async () => {
  guri.create("sales", "emilia"); // the terminal waits for it
  await guri.call("POST /wiki/pages", { name: "prices", text: "Bread and oil" }, { person: "emilia" });
  for (const name of ["old news", "stale news"]) await guri.call("POST /wiki/pages", { name, text: "Nothing" }, { person: "emilia" });
  await terminal.open(); // one after the other: the gateway makes a second login of the same person wait while the first one is checked
  await open();
  await login();
}, 60_000);
afterAll(async () => {
  terminal.screen.kill();
  await close();
});

test("a page has one button to write it and to read it again, and the ways to see it are with its options", async () => {
  await click(".view-link", "Wiki");
  await unfold("Wiki");
  await click("#left .row .open", "Prices");
  await has(".wiki h1", "Prices");
  await has(".mode[aria-label=Edit]");
  await click(".mode");
  await has(".part.writable .rubric");
  await has(".mode[aria-label=Done]");
  await click("#header .more");
  expect(await value('[...document.querySelectorAll(".menu .item[aria-checked=true]")].map((one) => one.textContent).join()')).toContain("Live preview");
  await press("Escape");
  await gone(".menu");
  await click(".mode");
  await has(".mode[aria-label=Edit]");
  await gone(".part.writable");
  expect(errors).toEqual([]);
});

test("a page does not say where it runs, as a channel does", async () => {
  const menuOf = async (row) => {
    await click("#left .row .open", row);
    await has("#header h1", row);
    await click("#header .more");
    await has(".menu .item", "Notify me of");
    const all = await value('[...document.querySelectorAll(".menu .item")].map((one) => one.textContent)');
    await press("Escape");
    await gone(".menu");
    return all;
  };
  expect(await menuOf("sales")).toContain("Run it in");
  expect(await menuOf("Prices")).not.toContain("Run it in");
});

test("the text of a page stays where it is when the list of its titles opens and closes", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1512, height: 900, deviceScaleFactor: 1, mobile: false });
  await guri.call("POST /wiki/pages", { name: "rivers", text: `# Lisbon\n\n${"By the river. ".repeat(40)}\n\n# Porto\n\nBy train` }, { person: "emilia" });
  await click("#left .row .open", "Rivers");
  await has(".outline-title", "Porto");
  const box = () => value('(({ x, y, width, height }) => [x, y, width, height])(document.querySelector(".part .text").getBoundingClientRect())');
  const open = await box();
  await click(".outline-button");
  await gone(".outline-title");
  expect(await box()).toEqual(open);
  await click(".outline-button");
  await has(".outline-title", "Porto");
  expect(await box()).toEqual(open);
  await cdp("Emulation.clearDeviceMetricsOverride");
});

test("an archived page has no way to write it with its options either", async () => {
  await click("#left .row .open", "Old news");
  await has(".wiki h1", "Old news");
  await archive("wiki/old news");
  await has(".wiki .archived");
  await click("#header .more");
  await has(".menu .item");
  expect(await value('[...document.querySelectorAll(".menu .item")].map((one) => one.textContent).join()')).not.toMatch(/Source|Preview/);
  await press("Escape");
  expect(errors).toEqual([]);
});

test("in the terminal the ways to see a page are with its options, for the mouse too", async () => {
  await terminal.press("#wiki/prices\r");
  await terminal.sees("Bread and oil");
  await terminal.press("\x0f");
  await terminal.sees("Source");
  await terminal.click("Source");
  await terminal.sees("m shows its Preview");
  await terminal.press("\x0f");
  await terminal.click("Preview");
  await terminal.sees("m shows its Source");
  await terminal.press("#wiki/'stale news'\r");
  await terminal.sees("Stale news");
  await archive("wiki/stale news");
  await terminal.sees("This page is archived");
  await terminal.press("\x0f");
  await terminal.sees("Copy the page");
  expect(terminal.seen()).not.toMatch(/Source|Preview/);
});

test("the title of a page that is written gets another name in its place", async () => {
  await guri.call("POST /wiki/pages", { name: "ideas", text: "one" }, { person: "emilia" });
  await click("#left .row .open", "Ideas");
  await has(".wiki h1", "Ideas");
  await click(".mode");
  await has(".mode[aria-label=Done]");
  const retype = async (text) => {
    await value('(() => { const h = document.querySelector(".wiki h1"); h.focus(); getSelection().selectAllChildren(h); })()');
    await cdp("Input.insertText", { text });
  };
  const named = (name, what) => until(() => value(`document.querySelector("#header h1").textContent.includes("${name}")`), what);
  await retype("Plans");
  await press("Enter", "\r");
  await named("Plans", "Enter saves");
  await retype("Trips");
  await value('document.querySelector(".wiki h1").blur()');
  await named("Trips", "leaving it saves");
  await retype("Never");
  await press("Escape");
  await has(".wiki h1", "Trips");
  await retype(" ");
  await press("Enter", "\r");
  await has(".wiki h1", "Trips");
  await named("Trips", "an empty name is not saved");
  expect(errors).toEqual([]);
});

test("a link to a page that is not there looks the same while it is written", async () => {
  await guri.call("POST /wiki/pages", { name: "garden", text: "[[prices]] [[winter plan#March|the plan]] [guide](https://example.com)" }, { person: "emilia" });
  await click("#left .row .open", "Garden");
  await has(".wiki h1", "Garden");
  await has(".page-link.missing", "the plan");
  const looks = (links) => value(`[...document.querySelectorAll("${links}")].map((one) => [one.textContent, one.title, getComputedStyle(one).color])`);
  const read = await looks(".page-link.missing");
  expect(read.map((one) => one.slice(0, 2))).toEqual([["the plan", "There is no page with this name. A click makes it"]]);
  await click(".mode");
  await has(".rubric-missing");
  const written = () => looks(".rubric-missing:not(.rubric-hidden)");
  expect(await written()).toEqual(read);
  await value('document.querySelector(".writer > .rubric").focus()');
  await cdp("Input.insertText", { text: "[[pots]] " });
  await until(async () => (await written()).some(([words]) => words === "pots"), "the new link");
  expect(errors).toEqual([]);
});

test("a cell that a row of a table lacks is written when it is pressed, and keeps the keys", async () => {
  await guri.call("POST /wiki/pages", { name: "beds", text: "| Bed | Plant |\n| --- | --- |\n| North |" }, { person: "emilia" });
  await click("#left .row .open", "Beds");
  await has(".wiki h1", "Beds");
  await click(".mode");
  await has(".rubric-row .rubric-box");
  const [x, y] = await value('(() => { const { x, y } = [...document.querySelectorAll(".rubric-box")].at(-1).getBoundingClientRect(); return [x + 5, y + 5]; })()');
  for (const type of ["mousePressed", "mouseReleased"]) await cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  await until(() => value('[...document.querySelectorAll(".rubric-box")].at(-1).firstChild.nodeName !== "BR"'), "the cell");
  await cdp("Input.insertText", { text: "Beans" });
  await until(() => value('[...document.querySelectorAll(".rubric-box")].at(-1).textContent.trim() === "Beans"'), "the word");
  expect(errors).toEqual([]);
});

test("a new table from the bar shows its cells, and the first one is written", async () => {
  await guri.call("POST /wiki/pages", { name: "pots", text: "" }, { person: "emilia" });
  await click("#left .row .open", "Pots");
  await has(".wiki h1", "Pots");
  await click(".mode");
  await has(".part.writable .rubric");
  await click(".page-bar [aria-label=Table]");
  const cells = () => value('[...document.querySelectorAll(".writer .rubric-box")].map((one) => one.getBoundingClientRect()).filter(({ width, height }) => width > 20 && height > 15).length');
  await until(async () => await cells() === 4, "two rows of two cells");
  await cdp("Input.insertText", { text: "Clay" });
  await until(() => value('document.querySelector(".writer .rubric-box").textContent.trim() === "Clay"'), "the word");
  expect(errors).toEqual([]);
});
