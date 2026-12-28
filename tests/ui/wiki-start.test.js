/** What the wiki has where no page is open, in all the screens, and the line that ends a page. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";
import { DOWN, createTerminal } from "../terminal.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, open, opens, still, value } = createBrowser(guri);
const hashes = {}; // the address of each page
const LISTS = ["Opened lately", "Edited lately"];
const size = (width, isPhone) => Promise.all([
  cdp("Emulation.setTouchEmulationEnabled", { enabled: isPhone }), cdp("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: isPhone }),
]);
const box = (selector) => value(`(({ top, bottom }) => ({ top, bottom }))(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`);
const leftOf = (selector) => value(`(() => { const range = document.createRange(); range.selectNodeContents(document.querySelector(${JSON.stringify(selector)})); return Math.round(range.getBoundingClientRect().left - document.querySelector("#center").getBoundingClientRect().left); })()`);
const make = (name, text) => guri.call("POST /wiki/pages", { name, text }, { person: "emilia" });
const toLeft = () => guri.call("PATCH /sidebars", { part: "GET /wiki", side: "left", before: null, link: false }, { person: "emilia" });
const toLinks = () => guri.call("PATCH /sidebars", { part: "GET /wiki", side: "left", before: null, link: true }, { person: "emilia" });

setDefaultTimeout(30_000);
beforeAll(async () => {
  guri.create("sales", "emilia");
  await open();
  await login();
  await size(1440, false); // with room for the column
});
afterAll(close);

test("a wiki without pages says so, and makes the first one", async () => {
  await click("#left .open", "Wiki");
  await has("#center h1", "Wiki");
  await has(".note-center", "There are no pages yet.");
  await still();
  expect(await leftOf(".note-center")).toBe(await leftOf(".view-start h1"));
  await click(".note-center button", "New page");
  await has(".naming .small");
  await cdp("Input.insertText", { text: "food" });
  await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  await opens("Food");
});

test("its start has the last pages, is no page, and the navigation has only the tree", async () => {
  await make("museums", "Where to go when it rains, see [[food]]");
  await click("#header .up", "Wiki");
  await has("#center .view-start h1", "Wiki");
  await has("#center .view-start .linked", "by emilia, ");
  expect(await value('[...document.querySelectorAll("#center .view-start .lists h2")].map((one) => one.textContent)')).toEqual(LISTS);
  expect(await value('[...document.querySelectorAll("nav")].map((one) => one.innerText).join()')).not.toContain("lately");
  expect(await value('[...document.querySelectorAll("#header .more, .turns, #center [contenteditable]")].some((one) => one.checkVisibility())')).toBe(false);
  await still();
  const left = await leftOf(".view-start h1");
  await click(".view-start .linked", "Museums");
  await opens("Museums");
  await still();
  expect(await leftOf(".wiki header h1")).toBe(left);
  hashes.museums = await value("location.hash");
});

test("the name of the wiki opens its start, also when it is a list with its title in the sidebar", async () => {
  await toLeft();
  await has("#left .channel .open", "Museums");
  await gone(".column");
  await click("#header .up", "Wiki");
  await has(".view-start h1", "Wiki");
  expect(await value('document.querySelector("#left").innerText')).not.toContain("lately");
  await click(".view-start .linked", "Food");
  await opens("Food");
  hashes.food = await value("location.hash");
  await toLinks();
  await has(".column", "Museums");
});

test("who edited a page is said at its very end, apart from its text and its lists", async () => {
  await guri.call("PATCH /wiki/pages", { channel: guri.channelId("wiki/food"), text: "Fish", from: "0.0" }, { person: "emilia" });
  for (const [width, isPhone] of [[1300, false], [390, true]]) {
    await size(width, isPhone);
    await value(`location.hash = ${JSON.stringify(hashes.food)}`);
    await has(".lists", "Links to this page");
    await has(".about .changed", "Edited and verified by emilia, ");
    await still();
    const [text, lists, about] = [await box(".part .text"), await box(".wiki .lists"), await box(".wiki .about .changed")];
    expect([lists.top - text.bottom >= 24, about.top - lists.bottom >= 24, (await box(".wiki")).bottom - about.bottom >= 12]).toEqual([true, true, true]);
    await value(`location.hash = ${JSON.stringify(hashes.museums)}`);
    await has(".part .text", "Where to go");
    await gone(".lists", "Links to this page");
    await still();
    expect((await box(".wiki .about .changed")).top - (await box(".part .text")).bottom).toBeGreaterThanOrEqual(24);
  }
});

test("on a phone the pages are below the start", async () => {
  await click("#header .up", "Wiki");
  await has(".view-start .linked", "Museums");
  await has(".view-start > h2", "Pages");
  await still();
  const lefts = await value('[...document.querySelectorAll("#center .listing .row.channel:not(.nested) .lead > *")].map((one) => Math.round(one.getBoundingClientRect().left - document.querySelector("#center").getBoundingClientRect().left))');
  for (const left of lefts) expect(Math.abs(left + 3 - await leftOf(".view-start > h2"))).toBeLessThanOrEqual(1); // a picture of 20 pixels has 3 empty ones
  expect(await leftOf(".view-start > h2")).toBe(await leftOf(".view-start .lists h2"));
  const [start, pages] = [await box(".view-start"), await box("#center .listing")];
  expect(pages.top).toBeGreaterThanOrEqual(start.bottom);
  expect(await value('document.querySelector("#center .listing").innerText')).toMatch(/Food[^]*Museums/);
  await size(1300, false);
});

test("in the window the start is the same, and its name in the top bar opens it", async () => {
  const desktop = createDesktop(guri);
  await desktop.open();
  await desktop.login();
  await desktop.press("Wiki");
  await desktop.sees("Edited lately");
  await desktop.press("Food"); // in the first list, or in the navigation
  await desktop.sees("Links to this page");
  await desktop.sees("Edited and verified by emilia, ");
  expect(desktop.shown()).toMatch(/Fish[^]*Links to this page[^]*Edited and verified by emilia, /);
  await toLeft();
  await until(() => !desktop.nodes().some(({ key }) => key === "listing"));
  await desktop.press("up GET /wiki");
  await desktop.sees("Edited lately");
  await toLinks();
  desktop.stop();
});

test("in the terminal too, and below it the pages where there is no room beside", async () => {
  const terminal = createTerminal(guri);
  await terminal.open();
  terminal.rows.clear();
  terminal.screen.terminal.resize(160, 40);
  await terminal.sees("Wiki");
  await terminal.click("Wiki");
  await terminal.sees("Edited lately");
  await terminal.press(DOWN, "\r");
  await terminal.sees("Wiki/");
  terminal.rows.clear();
  terminal.screen.terminal.resize(60, 40);
  await terminal.sees("‹ Wiki/");
  await terminal.click("Wiki/");
  await terminal.sees("Edited lately");
  const rows = terminal.seen().split("\n").map((row) => row.trim());
  const [edited, pages, last] = [rows.findIndex((row) => row.includes("Edited lately")), rows.indexOf("Pages"), rows.findLastIndex((row) => row.includes("Museums"))];
  expect([edited > 0, pages > edited, last > pages]).toEqual([true, true, true]);
  for (const name of ["food", "museums"]) await guri.call("PATCH /channels/:channel", { channel: guri.channelId(`wiki/${name}`), status: "archived" }, { person: "emilia" });
  await terminal.sees("There are no pages yet.");
  await terminal.sees("+ new page");
  await terminal.sees("Archived");
  terminal.screen.kill();
});

test("nothing failed in the page", () => expect(errors).toEqual([]));
