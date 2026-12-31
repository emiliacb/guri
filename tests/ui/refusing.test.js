/** The no to a plugin that waits, in the settings and in the line that its agent leaves in the chat, in the page, on a phone, in the terminal and in the window. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";
import { DOWN, ESCAPE, createTerminal } from "../terminal.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, open, opens, value, write } = createBrowser(guri);
const terminal = createTerminal(guri);
const desktop = createDesktop(guri);
const WAITS = "It waits for your yes";
let channel;

setDefaultTimeout(60_000);
const folderOf = (name) => join(guri.dir, "drafts", name);
const isGone = (name) => until(() => !existsSync(folderOf(name)), `${name} is deleted`);
function draft(name, title) {
  mkdirSync(folderOf(name), { recursive: true });
  writeFileSync(join(folderOf(name), `${name}.js`), "export const read = () => ({ rows: [] });");
  writeFileSync(join(folderOf(name), "plugin.json"), JSON.stringify({ about: { title, help: "For the tests" }, [`GET /${name}`]: { function: "read", by: "member", help: "x" } }));
  guri.onSettings();
}
function proposes(name, title) {
  draft(name, title);
  return guri.dispatch({ channel, author: "guri", content: { text: `made the plugin ${title}`, draft: name, system: true, quiet: true, sent: true } }).id;
}
const shot = async (name) => { if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/${name}.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64")); };

beforeAll(async () => {
  guri.create("sales", "emilia"); // the terminal waits for it
  channel = guri.enter("@guri", "emilia");
  await open();
  await login();
}, 60_000);
afterAll(() => {
  terminal.screen?.kill();
  desktop.stop();
  return close();
});

test("in the settings of the page", async () => {
  draft("weather", "Weather");
  await write("/settings plugins");
  await click(".setting button", "Refuse");
  await has(".dialog", "Its files are deleted");
  await shot("page-refuse-settings");
  expect(existsSync(folderOf("weather"))).toBe(true);
  await click(".dialog button", "Refuse");
  await isGone("weather");
  await gone(".setting button", "Refuse");
});

test("in the chat of the page, and Look at it goes to the settings", async () => {
  proposes("weather", "Weather");
  await value('document.querySelector(".sections [act=leave], .sections button").click()');
  await write("@guri");
  await opens("guri");
  await has(".offer", WAITS);
  await shot("page-refuse-chat");
  await click(".offer-act", "Look at it");
  await has(".setting", "Weather");
  await value('document.querySelector(".sections [act=leave], .sections button").click()');
  await click(".offer-act", "Refuse");
  await shot("page-refuse-sure");
  await click('[role="dialog"] button, .menu button', "Refuse");
  await isGone("weather");
  await has(".offer", "Refused");
  expect(errors).toEqual([]);
});

test("on a phone they are large enough for a finger", async () => {
  proposes("kite", "Kite");
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await has(".offer", WAITS);
  expect(await value('Math.min(...[...document.querySelectorAll(".offer-act")].filter((one) => one.checkVisibility()).flatMap((one) => [one.offsetWidth, one.offsetHeight]))')).toBeGreaterThanOrEqual(44);
  await shot("phone-refuse");
  expect(errors).toEqual([]);
});

test("in the terminal, with the mouse in the chat and with the keys in both", async () => {
  await terminal.open();
  await terminal.press("@guri\r");
  await terminal.sees(WAITS);
  if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/terminal-refuse.txt`, terminal.shown());
  await terminal.click("Refuse", { after: WAITS });
  await terminal.sees("Its files are deleted");
  expect(existsSync(folderOf("kite"))).toBe(true);
  await terminal.press(ESCAPE);
  await terminal.press("\x18", "d");
  await terminal.sees("Its files are deleted");
  await terminal.press("\x1b[A", "\r"); // it starts in Cancel
  await isGone("kite");
  await terminal.sees("Refused");

  proposes("boat", "Boat");
  await terminal.press(ESCAPE);
  await terminal.press("/settings plugins\r");
  await terminal.sees("[Use it] [Refuse]");
  if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/terminal-refuse-settings.txt`, terminal.shown());
  await terminal.click("[Refuse]");
  await terminal.sees("Its files are deleted");
  await terminal.press("\r"); // it starts in Cancel
  await terminal.sees("[Use it] [Refuse]");
  expect([existsSync(folderOf("boat")), existsSync(join(guri.dir, "plugins", "boat"))]).toEqual([true, false]);
  await terminal.click("[Use it]");
  await terminal.sees("Its code runs");
  await terminal.press(ESCAPE);
  await terminal.sees("[Use it] [Refuse]");
  await terminal.press("\r", DOWN, "\r"); // the keys choose which one first
  await terminal.sees("Its files are deleted");
  await terminal.press("\x1b[A", "\r");
  await isGone("boat");
});

test("in the window", async () => {
  const id = proposes("lamp", "Lamp");
  await desktop.open();
  await desktop.login();
  await desktop.press(`row ${channel}`);
  await desktop.sees(WAITS);
  await desktop.press(`Refuse ${id}`);
  await desktop.sees("Its files are deleted");
  await desktop.press("Refuse");
  await isGone("lamp");
  await desktop.sees("Refused");
});
