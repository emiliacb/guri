/** Where new messages go, which a person chooses once for all their screens. */
import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri, ["--disable-frame-rate-limit", "--disable-gpu-vsync"]); // each touch waits for a frame
const desktop = createDesktop(guri);
const terminal = createTerminal(guri);
const { cdp, gone, has, isHome, tap } = browser;
const place = () => browser.value('document.querySelector("#where .place").textContent'); // also while it is behind the field

for (const name of ["sales", "design"]) guri.create(name, "emilia");
setDefaultTimeout(20_000);
afterAll(async () => {
  terminal.screen?.kill();
  desktop.stop();
  await browser.close();
});

test("it is chosen in the options of the start of a phone, and the terminal has it too", async () => {
  await browser.open();
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 780, deviceScaleFactor: 2, mobile: true });
  await browser.login();
  await has("#start");
  expect(await place()).toBe("Choose a place");
  await tap("#header .more");
  await has(".sheet .item i", "Choose each time");
  await tap(".sheet .item", "New messages go to");
  await has(".dialog .option", "Choose each time");
  await tap(".dialog .option", "#sales");
  await gone(".dialog");
  await until(async () => await place() === "sales", "it goes to sales");
  expect(await isHome()).toBe(true);
  await tap("#header .more");
  await has(".sheet .item i", "sales");
  await terminal.open();
  await terminal.sees("#sales ▾");
});

test("in the terminal it is chosen again with the options of its start", async () => {
  await terminal.click(" … ");
  await terminal.sees("New messages go to");
  await terminal.click("New messages go to");
  await terminal.sees("Choose each time");
  await terminal.click("Choose each time");
  await terminal.sees("Choose a place ▾");
  await until(async () => await place() === "Choose a place", "the page has it too");
});

test("in the window too, with its button and with the keys", async () => {
  await desktop.open();
  await desktop.login();
  await desktop.sees("Choose a place");
  await desktop.press("channel options");
  await desktop.sees("New messages go to…");
  await desktop.key("escape");
  await desktop.key("ctrl+o");
  await desktop.sees("New messages go to…");
  await desktop.key("down");
  await desktop.key("enter");
  await desktop.sees("Choose each time");
  await desktop.write("design");
  await desktop.key("enter");
  await until(() => desktop.app.titleOf(desktop.app.goesTo()) === "#design", "it goes to design");
  await until(async () => await place() === "design", "the page has it too");
});

test("nothing failed in the page", () => expect(browser.errors).toEqual([]));
