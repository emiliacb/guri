/** The yes to a plugin that waits, and taking it away, with the mouse in the page and with the keys in the terminal. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";
import { DOWN, createTerminal } from "../terminal.js";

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
  await page.open();
  await page.login();
  await terminal.open();
}, 30_000);
afterAll(async () => {
  terminal.screen.kill();
  await page.close();
});

test("in the page", async () => {
  await page.write("/settings plugins");
  await page.click("button", "Use it");
  await page.has(".dialog", "Its code runs");
  expect(existsSync(own)).toBe(false);
  await page.value("globalThis.isBefore = true");
  await page.click(".dialog button", "Use it");
  await until(() => existsSync(own), "it is used");
  await until(() => page.value("!globalThis.isBefore"), "the page opens again, as with each change of a plugin");
  await page.has("h2, h3", "Made for this guri");
  await until(() => page.value('document.querySelector("#left .tabs").textContent.includes("Weather")'), "its tab is there");
  await page.click("section .setting:last-child button", "Take it away");
  await page.click(".dialog button", "Take it away");
  await until(() => existsSync(draft) && !existsSync(own), "it waits again");
  await page.has("button", "Use it");
  await Bun.sleep(1_000); // the terminal opens again too
  expect(page.errors).toEqual([]);
});

test("in the terminal, which has to be tall enough to read all of it", async () => {
  await terminal.press("/settings plugins\r");
  await terminal.sees("[Use it]");
  await terminal.screen.terminal.resize(80, 12);
  await terminal.press("\r");
  await terminal.sees("make the terminal taller");
  await terminal.press("\r");
  await Bun.sleep(500);
  expect(existsSync(own)).toBe(false);
  await terminal.press(DOWN, "\r"); // Cancel works
  await terminal.sees("[Use it]");
  await terminal.screen.terminal.resize(80, 30);
  await terminal.press("\r");
  await terminal.sees("Its code runs");
  await terminal.press("\r");
  await until(() => existsSync(own), "it is used");
});
