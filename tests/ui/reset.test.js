/** Start from zero: every screen that is open goes to the start by itself. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { serve } from "../../src/server.js";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { close as closeGuri, createGateway, openGuri, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri);
const desktop = createDesktop(guri);
const terminal = createTerminal(guri);
const { cdp, click, errors, login, open, opens, value } = browser;
let next;

guri.restart = async () => {
  await guri.close();
  closeGuri(guri);
  await Bun.sleep(2_500); // as long as another process takes to open, so the screens see that it went away
  next = openGuri(guri.dir);
  next.close = serve(next);
};

beforeAll(async () => {
  guri.create("sales", "emilia");
  guri.send("the plan is ready", { channel: guri.channelId("sales"), author: "emilia" });
  await terminal.open();
  await open();
  await login();
  await desktop.open();
  await desktop.login();
  await click("#left .channel .open", "sales");
  await opens("#sales");
  await terminal.click("#sales");
  await terminal.sees("the plan is ready");
  await desktop.press("#sales");
  await desktop.sees("the plan is ready");
  await terminal.press("half of a terminal");
  await desktop.write("half of a window");
}, 60_000);
afterAll(async () => {
  terminal.screen.kill();
  desktop.stop();
  await browser.close();
  next?.close();
  if (next) closeGuri(next);
});

test("the web asks for the name, and then every screen is at the start", async () => {
  await value('location.hash = "#/settings/advanced"');
  await click("#page button", "Start from zero");
  await click(".dialog input");
  await cdp("Input.insertText", { text: "emilia" });
  await click(".dialog button", "Start from zero");
  await terminal.sees("Connecting again…");
  await desktop.sees("Connecting again…");
  await until(() => next, "the gateway opened again", 10_000);
  await until(() => value('Boolean(document.querySelector(".home")) && !location.hash'), "the web is at the start", 10_000);
  await until(() => !terminal.seen().includes("the plan is ready") && terminal.seen().includes("guri"), () => terminal.seen(), 10_000);
  await desktop.isHome();
  await until(() => !desktop.shown().includes("sales") && !desktop.shown().includes("stopped"), () => desktop.shown(), 10_000);
  expect(await value('document.body.textContent.includes("sales")')).toBe(false);
  await until(() => !terminal.seen().includes("Connecting again") && !desktop.shown().includes("Connecting again"), () => terminal.seen() + desktop.shown(), 10_000);
  expect(terminal.seen()).not.toMatch(/sales|stopped|half of/);
  expect(desktop.text("draft")).toBe("");
  expect(errors).toEqual([]);
}, 60_000);
