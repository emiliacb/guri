/** The owner makes another person the owner, on every screen: it says what they lose, and asks for the password. */
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { PASSWORD, createGateway, until } from "../setup.js";
import { DOWN, UP, createTerminal } from "../terminal.js";

const LOSES = "only ana can give";
const guri = createGateway();
const browser = createBrowser(guri);
const desktop = createDesktop(guri);
const terminal = createTerminal(guri);

beforeAll(async () => {
  guri.create("sales", "emilia"); // what the terminal waits for
  await browser.open();
  await browser.login();
  await desktop.open();
  await desktop.login();
  await terminal.open();
}, 60_000);
afterAll(async () => {
  terminal.screen.kill();
  desktop.stop();
  await browser.close();
});
beforeEach(() => { if (guri.owner() !== "emilia") guri.people.handOver("emilia"); });
const passed = () => until(() => guri.owner() === "ana", "ana is the owner");

for (const [name, width] of [["the page", 1300], ["a phone", 390]]) test(`on ${name}`, async () => {
  const { cdp, click, gone, has, value, write } = browser;
  await cdp("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: width < 500 });
  await value('location.hash = "#/settings/@ana"');
  await click("#page .setting button", "Transfer");
  await has(".dialog", LOSES);
  await write(PASSWORD);
  await passed();
  await gone("#page .setting", "Make them the owner");
  await value('location.hash = "#/settings/@emilia"');
  await has("#page .setting", "Admin");
}, 30_000);

test("in the window", async () => {
  const { hear, key, press, sees, write } = desktop;
  await hear({ act: ["settings"] });
  await press("Team");
  await press("ana");
  await press("Transfer: Make them the owner");
  await sees(LOSES);
  await write(PASSWORD);
  await key("enter");
  await passed();
}, 30_000);

test("in the terminal", async () => {
  const { chooses, chosen, press, sees } = terminal;
  await press("/settings @ana\r");
  await sees("Give a new password");
  for (let i = 0; i < 20 && !chosen().includes("Make them the owner"); i++) await press(DOWN);
  await chooses("Make them the owner");
  await press("\r");
  await sees("Your password");
  await press(`${PASSWORD}\r`);
  await sees(LOSES);
  expect(guri.owner()).toBe("emilia");
  await press(`${UP}\r`);
  await passed();
}, 30_000);
