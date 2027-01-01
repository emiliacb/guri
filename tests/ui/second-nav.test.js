/** The column with the places around what is open and the one with the titles of a page: beside the text with room, and over it without. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addRoutine, createGateway } from "../setup.js";

const guri = createGateway();
const page = createBrowser(guri);
const { cdp, click, errors, gone, has, mouse, press, still, value } = page;
const size = (width, mobile = false) => cdp("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile });
const box = (selector) => value(`(({ left, top, right, bottom }) => ({ left, top, right, bottom }))(document.querySelector('${selector}:not([hidden])').getBoundingClientRect())`);
const visit = (hash) => value(`location.hash = ${JSON.stringify(hash)}`);
const TRIP = "#/channels/wiki/lisbon trip";

setDefaultTimeout(60_000);
beforeAll(async () => {
  for (const [name, text] of [["lisbon trip", "We leave on Friday.\n\n# Flights\n\nEarly.\n\n# Hotels\n\nNear the river."], ["recipes", "Bread."]]) await guri.call("POST /wiki/pages", { name, text }, { person: "emilia" });
  await addRoutine(guri);
  await page.open();
  await page.login();
  await size(1728);
});
afterAll(async () => {
  await page.close();
  guri.close();
});

test("one button at the corner of the text hides the column of every view and shows it again, and the bar has none", async () => {
  await visit("/routines");
  await click(".column .open", "mail");
  for (const [hash, row] of [["", "mail"], [TRIP, "Lisbon trip"]]) {
    if (hash) await visit(hash);
    await has(".column .current", row);
    await still();
    const [list, before] = [await box(".column"), await box(".listing-button")];
    expect(before.left - list.right).toBe(19);
    await click(".listing-button[aria-expanded=true]");
    await gone(".column");
    await still();
    const after = await box(".listing-button[aria-expanded=false]");
    expect([after.left - list.left, after.top]).toEqual([19, before.top]);
    await click(".listing-button");
    await has(".column .current", row);
  }
  await still();
  expect((await box(".listing-button")).top).toBe((await box(".outline-button")).top);
  expect(await value('document.querySelectorAll("#header .listing-button").length')).toBe(0);
});

test("the title of On this page folds its column to the icon, the text takes the room, and it is remembered", async () => {
  await still();
  const [icon, text] = [await box(".outline-button"), await box(".wiki article")];
  expect((await box(".outline")).left).toBeGreaterThanOrEqual(text.right);
  await click(".outline-name", "On this page");
  await gone(".outline");
  await still();
  expect(await box(".outline-button")).toEqual(icon);
  expect((await box(".wiki article")).left).toBeGreaterThan(text.left);
  await cdp("Page.reload");
  await has(".outline-button[aria-pressed=false]");
  await gone(".outline");
  await click(".outline-button");
  await has(".outline", "Hotels");
  await still();
  expect((await box(".wiki article")).left).toBe(text.left);
});

test("the edge of the column goes with the mouse, and its width is remembered", async () => {
  const wide = () => value('document.querySelector(".column:not([hidden])").offsetWidth');
  const pull = async (by) => {
    const from = { x: (await box(".column")).right, y: 400 };
    await mouse("mousePressed", from);
    await mouse("mouseMoved", { x: from.x + by, y: 400 });
    await mouse("mouseReleased", { x: from.x + by, y: 400 });
  };
  expect(await wide()).toBe(248);
  await pull(52);
  expect(await wide()).toBe(300);
  await cdp("Page.reload");
  await has(".column .current", "Lisbon trip");
  expect(await wide()).toBe(300);
  await pull(-300);
  expect(await wide()).toBe(200);
  await pull(900);
  expect(await wide()).toBe(420);
  await has(".column:not(.over)");
  await pull(-172);
  expect(await wide()).toBe(248);
});

test("without room both are popups of their buttons, and go away with Escape, a click outside or a choice", async () => {
  for (const [width, mobile] of [[1200, false], [390, true]]) {
    await size(width, mobile);
    await gone(".column");
    await gone(".outline");
    await still();
    const text = await box(".wiki article");
    await click(".listing-button");
    await has(".column.over .current", "Lisbon trip");
    await still();
    expect(await box(".wiki article")).toEqual(text);
    for (const one of [".column.over", ".listing-corner"]) expect(await value(`getComputedStyle(document.querySelector("${one}")).backgroundColor`), one).not.toBe("rgba(0, 0, 0, 0)");
    expect((await box(".column")).top).toBeGreaterThan((await box(".listing-button")).bottom);
    await press("Escape");
    await gone(".column");
    await has(".wiki h1", "Lisbon trip");
    await click(".listing-button");
    await has(".column.over");
    await click(".outline-button");
    await gone(".column");
    await has(".menu .item", "Hotels");
    await press("Escape");
    await gone(".menu");
    await click(".listing-button");
    await click(".column.over .open", "Recipes");
    await has(".wiki h1", "Recipes");
    await gone(".column");
    await visit(TRIP);
    await has(".wiki h1", "Lisbon trip");
  }
  await size(1200);
});

test("the arrows reach the popup, and Escape takes them out of it", async () => {
  await visit(TRIP);
  await click(".listing-button");
  await press("ArrowLeft");
  await has(".column.over .chosen");
  await press("Escape");
  await gone(".column");
  expect(await value('Boolean(document.querySelector("#left .chosen"))')).toBe(false);
  await press("ArrowLeft");
  await has("#left .chosen"); // it was for the text again
  await press("Escape");
});

test("inside a folder the button opens the popup too", async () => {
  await guri.call("POST /files/folders", { name: "photos" }, { person: "emilia" });
  await visit("/files");
  await click(".entry .open, .listing .open", "photos");
  await click(".listing-button");
  await has(".column.over", "photos");
  await press("Escape");
  await gone(".column");
  expect(errors).toEqual([]);
});
