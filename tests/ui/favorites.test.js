/** A routine, a file, a folder and a channel in Favorites: they go there with the mouse and with their menu, open from there what they open where they are, and go out. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { at, openBoat, turnOn } from "../boat.js";
import { createBrowser } from "../browser.js";
import { serve } from "../../src/server.js";
import { addRoutine, newPort, until } from "../setup.js";

const boat = openBoat();
const guri = turnOn(boat);
guri.create("sales", "emilia");
guri.saveConfig(guri.config = { ...guri.config, server: { listen: `127.0.0.1:${newPort()}` } });
guri.close = serve(guri);
const browser = createBrowser(guri);
const { click, gone, has, mouse, still, value } = browser;
const who = { ...at(guri), host: "boat" };
const kept = () => guri.config.sidebars?.emilia?.favorites ?? [];

setDefaultTimeout(30_000);
beforeAll(async () => {
  await guri.call("bash/run", { command: "echo 'twelve sales' > report.txt" }, who);
  await guri.call("file/share", { path: "report.txt" }, who);
  await guri.call("POST /files/folders", { name: "invoices" }, { person: "emilia" });
  await addRoutine(guri);
  await browser.open();
  await browser.login();
}, 60_000);
afterAll(async () => {
  await browser.close();
  guri.close();
  boat.close();
});

const FAVORITES = ".part-of:has([aria-label='Favorites'])";
const CENTER = "#center .entry";
const downloaded = () => join(browser.downloads, "report.txt");
/** Each one with the link where it is, if it is not in the sidebar, its row there, and what is seen when it opens. */
const THINGS = [
  { name: "check the mail", link: "Routines", row: ".listing .row", opens: () => has("#beside", "check the mail") },
  { name: "report.txt", link: "Files", row: CENTER, opens: () => until(() => existsSync(downloaded()), "it is downloaded") },
  { name: "invoices", link: "Files", row: CENTER, opens: () => has("#center h1", "invoices") },
  { name: "sales", row: "#left .row", opens: () => browser.opens("sales") },
];

const middleOf = (selector, text) => value(`(({ x, y, width, height }) => ({ x: x + Math.min(60, width / 2), y: y + height / 2 }))([...document.querySelectorAll(${JSON.stringify(selector)})].find((one) => one.checkVisibility() && one.textContent.includes(${JSON.stringify(text)})).getBoundingClientRect())`);
/** Takes a row with the mouse to a place, which can come only while something is carried. */
async function carry(row, name, to, title) {
  await has(row, name);
  await still();
  const start = await middleOf(row, name);
  await mouse("mousePressed", start);
  await mouse("mouseMoved", { ...start, y: start.y - 8 });
  await has(to, title);
  await Bun.sleep(400); // the parts go to their places
  const there = await middleOf(to, title);
  await mouse("mouseMoved", there);
  await mouse("mouseMoved", { ...there, y: there.y + 2 });
  await mouse("mouseReleased", there);
}
async function choose(row, name, option) {
  await has(row, name);
  await still();
  const place = await middleOf(row, name);
  for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, place, "right");
  await click(".menu .item", option);
}

async function opensFrom({ name, opens }) {
  rmSync(downloaded(), { force: true });
  await click("#left .view-link", "Board");
  await click(`${FAVORITES} .row .open`, name);
  await opens();
}

test.each(THINGS)("$name goes to Favorites with the mouse, opens from there and is taken out with the mouse", async (thing) => {
  const { name, link, row } = thing;
  if (link) await click("#left .view-link", link);
  await carry(row, name, ".part-top", "Favorites");
  await has(`${FAVORITES} .row`, name);
  expect(kept()).toHaveLength(1);
  await opensFrom(thing);
  await carry(`${FAVORITES} .row`, name, ".part-top", "Direct messages");
  await gone(`${FAVORITES} .row`, name);
  expect(kept()).toEqual([]);
});

test.each(THINGS)("$name goes to Favorites with its menu, opens from there and is taken out with the menu", async (thing) => {
  const { name, link, row } = thing;
  if (link) await click("#left .view-link", link);
  await choose(row, name, "Add to favorites");
  await has(`${FAVORITES} .row`, name);
  await opensFrom(thing);
  await choose(`${FAVORITES} .row`, name, "Remove from favorites");
  await gone(`${FAVORITES} .row`, name);
  expect(kept()).toEqual([]);
});

test("they have one order, are there when the page is opened again, and one whose thing is gone is not seen", async () => {
  await click("#left .view-link", "Files");
  for (const name of ["report.txt", "invoices"]) await choose(CENTER, name, "Add to favorites");
  await has(`${FAVORITES} .row`, "invoices");
  const names = () => value(`[...document.querySelectorAll("${FAVORITES} .row .name")].map((one) => one.textContent).join()`);
  const isOrder = (wanted) => until(async () => await names() === wanted, async () => `${wanted}, and not ${await names()}`);
  await isOrder("report.txt,invoices");
  await carry(`${FAVORITES} .row`, "invoices", `${FAVORITES} .part-top`, "Favorites");
  await isOrder("invoices,report.txt");
  await browser.cdp("Page.reload");
  await has("#left .row", "sales");
  await has(`${FAVORITES} .row`, "report.txt");
  await isOrder("invoices,report.txt");
  await guri.call("DELETE /files/folders/:id", { id: Number(kept()[0].split(" ").at(-1)) }, { person: "emilia" });
  await isOrder("report.txt");
  expect(kept()).toHaveLength(2);
  expect(browser.errors).toEqual([]);
});
