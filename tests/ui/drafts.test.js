/** The yes to a plugin that waits, and taking it away, with the mouse in the page and with the keys in the terminal. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const page = createBrowser(guri);
const terminal = createTerminal(guri);
const [draft, own] = ["drafts", "plugins"].map((folder) => join(guri.dir, folder, "weather"));

setDefaultTimeout(20_000);
beforeAll(async () => {
  guri.create("sales", "emilia");
  mkdirSync(draft, { recursive: true });
  writeFileSync(join(draft, "weather.js"), "export const read = () => ({ rows: [] });");
  writeFileSync(join(draft, "plugin.json"), JSON.stringify({ about: { title: "Weather", help: "The weather of each city" }, "GET /weather": { function: "read", by: "person", help: "the weather", view: "Weather" } }));
  await terminal.open();
  await page.open();
  await page.login();
}, 30_000);
afterAll(async () => {
  terminal.screen.kill();
  await page.close();
});

test("in the page", async () => {
  await page.write("/settings plugins");
  await page.click("button", "Use it");
  await page.has(".dialog", "GET /weather");
  expect(existsSync(own)).toBe(false);
  await page.click(".dialog button", "Use it");
  await until(() => existsSync(own), "it is used");
  await page.has("h2, h3", "Made for this guri");
  await until(() => page.value('document.querySelector("#left .tabs").textContent.includes("Weather")'), "its tab is there");
  await until(() => page.value('!document.querySelector(".dialog")'), "it does not ask anymore");
  await until(async () => { // the page goes to its top when the option that was pressed is gone
    await page.click("section .setting:last-child button", "Take it away");
    await Bun.sleep(100);
    return page.value('Boolean(document.querySelector(".dialog"))');
  }, "it asks before");
  await page.click(".dialog button", "Take it away");
  await until(() => existsSync(draft) && !existsSync(own), "it waits again");
  await page.has("button", "Use it");
  expect(page.errors).toEqual([]);
});

test("in the terminal", async () => {
  await terminal.press("/settings plugins\r");
  await terminal.sees("[Use it]");
  await terminal.press("\r");
  await terminal.sees("GET /weather");
  await terminal.press("\r");
  await until(() => existsSync(own), "it is used");
});
