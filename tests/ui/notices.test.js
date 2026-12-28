/** A notice is one quiet line with no name, in the three screens, with the hour of who reads. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri);
const terminal = createTerminal(guri);
const desktop = createDesktop(guri);
const SAID = "guri reached its 5-hour limit. It can go on at "; // the hour is the one of each screen

beforeAll(async () => {
  const channel = guri.create("sales", "emilia");
  const resets = Date.now() + 60_000;
  guri.dispatch({ channel, author: "guri", content: { text: "guri reached its 5-hour limit", system: true, failed: true, resets } });
  await terminal.open();
  await browser.open();
  await browser.login();
  await desktop.open();
  await desktop.login();
}, 30_000);
afterAll(async () => {
  terminal.screen.kill();
  desktop.stop();
  await browser.close();
});

test("in the browser it has no name and no face, and its time is not seen without the mouse", async () => {
  await browser.write("#sales");
  await browser.has(".message.system", SAID);
  expect(await browser.value('[...document.querySelectorAll(".message.system :is(.who, .side .face)")].some((one) => one.checkVisibility({ visibilityProperty: true }))')).toBe(false);
  expect(await browser.value('document.querySelector(".message.system .side time").checkVisibility({ visibilityProperty: true })')).toBe(false);
});

test("in the terminal the same", async () => {
  await terminal.press("#sales\r");
  await terminal.sees(SAID);
  expect(terminal.seen()).not.toContain("system");
});

test("in the window the same", async () => {
  await desktop.press("#sales");
  await desktop.sees(SAID);
  await until(() => desktop.said("title") === "#sales");
  expect(desktop.nodes().some(({ key }) => key?.startsWith("name ") || key?.startsWith("face "))).toBe(false);
});
