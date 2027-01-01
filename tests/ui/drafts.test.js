/** The yes to a plugin that waits, and taking it away, with the mouse in the page, with the keys in the terminal and in the window. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";
import { DOWN, createTerminal } from "../terminal.js";

const guri = createGateway();
const page = createBrowser(guri);
const terminal = createTerminal(guri);
const desktop = createDesktop(guri);
const [draft, own, used] = ["drafts", "plugins", "used"].map((folder) => join(guri.dir, folder, "weather"));

const isUsed = (version) => existsSync(join(own, "version")) && readFileSync(join(own, "version"), "utf8") === version;

function propose(version) {
  mkdirSync(draft, { recursive: true });
  writeFileSync(join(draft, "version"), version);
  writeFileSync(join(draft, "weather.js"), "export const read = () => ({ rows: [] });");
  writeFileSync(join(draft, "plugin.json"), JSON.stringify({ about: { title: "Weather", help: "The weather of each city" }, "GET /weather": { function: "read", by: "member", help: "the weather", view: "Weather" } }));
  guri.onSettings();
}

setDefaultTimeout(60_000);
const TRIED = 20_000; // guri tries each one in a process apart before it uses it
beforeAll(async () => {
  guri.create("sales", "emilia");
  propose("1");
  await page.open();
  await page.login();
  await terminal.open();
  await desktop.open();
  await desktop.login();
}, 60_000);
afterAll(async () => {
  terminal.screen.kill();
  desktop.stop();
  await page.close();
});

test("in the page", async () => {
  await page.write("/settings plugins");
  await page.click("button", "Use it");
  await page.has(".dialog", "Its code runs");
  expect(existsSync(own)).toBe(false);
  await page.value("globalThis.isBefore = true");
  await page.click(".dialog button", "Use it");
  await until(() => existsSync(own), "it is used", TRIED);
  await until(() => page.value("!globalThis.isBefore"), "the page opens again, as with each change of a plugin", TRIED);
  await until(() => page.value('document.querySelector("#left").textContent.includes("Weather")'), "it is in the sidebar");
  await page.click('[aria-label="Options of Weather"]');
  await page.click(".setting button", "Take it away");
  await page.value("globalThis.isBefore = true");
  await page.click(".dialog button", "Take it away");
  await until(() => existsSync(used) && !existsSync(own), "it is kept");
  await until(() => page.value("!globalThis.isBefore"), "the page opens again", TRIED);
  await page.has("button", "Go back to it");
  expect(await page.value('document.body.textContent.includes("Waiting for your yes")')).toBe(false);
  await page.click("button", "Go back to it");
  await page.click(".dialog button", "Go back to it");
  await until(() => existsSync(own) && !existsSync(used), "it is used again", TRIED);
  propose("2");
  await Bun.sleep(1_000); // the terminal opens again too
  expect(page.errors).toEqual([]);
});

test("in the terminal, which has to be tall enough to read all of it", async () => {
  await terminal.press("/settings plugins\r");
  await until(() => terminal.shown().includes("[Use it]"), "the settings", TRIED);
  await terminal.screen.terminal.resize(80, 12);
  await terminal.press("\r", "\r"); // Use it, and not Refuse
  await terminal.sees("make the terminal taller");
  await terminal.press("\r");
  await Bun.sleep(500);
  expect(existsSync(draft)).toBe(true);
  await terminal.press(DOWN, "\r"); // Cancel works
  await terminal.sees("[Use it]");
  await terminal.screen.terminal.resize(80, 30);
  await terminal.press("\r", "\r");
  await terminal.sees("Its code runs");
  await terminal.press("\r");
  await until(() => isUsed("2") && !existsSync(draft), "it is used, and does not wait", TRIED);
  await until(() => terminal.shown().includes("What guri has besides its core"), "the settings", TRIED); // it opened again, at the start of the list
  for (let i = 0; i < 60 && !terminal.shown().includes("[Go back to it]"); i++) await terminal.press(DOWN);
  await terminal.click("[Go back to it]");
  await terminal.sees("Its code runs");
  await terminal.press("\r");
  await until(() => isUsed("1"), "the one from before is used", TRIED);
});

test("in the window", async () => {
  propose("3");
  await desktop.press("Settings");
  await desktop.press("section plugins");
  await desktop.sees("Waiting for your yes");
  await desktop.press("Use it: Weather");
  await desktop.press("save");
  await until(() => isUsed("3"), "it is used", TRIED);
  await until(() => desktop.shown().includes("Used before") && !desktop.shown().includes("Waiting for your yes"), "nothing waits");
  await desktop.press("Go back to it: Weather");
  await desktop.press("save");
  await until(() => isUsed("1"), "the one from before is used", TRIED);
});
