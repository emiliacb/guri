/** A new recovery code, on every screen: it asks for the password, and giving up the old one says first what is lost. */
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import { convert } from "../../src/locks.js";
import { newKey } from "../../src/sealed.js";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { PASSWORD, createGateway, until } from "../setup.js";
import { DOWN, ESCAPE, createTerminal } from "../terminal.js";

const LOST = "nobody can ever read it again";
const CODE = /(?:[0-9a-f]{4}-){9}[0-9a-f]{4}/;
const guri = createGateway();
const browser = createBrowser(guri);
const desktop = createDesktop(guri);
const terminal = createTerminal(guri);
let isLost = false;
let before;
const rec = () => guri.locks.rowOf("emilia").rec;

beforeAll(async () => {
  guri.create("sales", "emilia");
  await browser.open();
  await browser.login();
  await desktop.open();
  await desktop.login();
  await terminal.open();
  convert(guri, newKey(), join(guri.dir, "chat.before.db"), () => {
    guri.locks.unlock("emilia", guri.unlocked.get("emilia").key);
    guri.locks.code("emilia");
  });
  guri.locks.needsCode = () => isLost;
  guri.onSettings();
}, 60_000);

afterAll(async () => {
  terminal.screen.kill();
  desktop.stop();
  await browser.close();
});

beforeEach(async () => {
  await Bun.sleep(1_100); // what the gateway waits after a wrong password
  before = rec();
});

/** The person can say that they lost the code, or not anymore. */
function lose(value) {
  isLost = value;
  guri.onSettings();
}

for (const [name, width] of [["the page", 1300], ["a phone", 390]]) test(`on ${name}`, async () => {
  const { cdp, click, gone, has, value, write } = browser;
  lose(false);
  await cdp("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: width < 500 });
  await value('location.hash = "#/settings/profile"');
  await has("#page .setting", "Recovery code");
  await click("#page .setting button", "Get a code");
  await has(".dialog", "Your password");
  await write("not mine");
  await has(".dialog .problem", "Wrong");
  expect(rec()).toBe(before);
  await Bun.sleep(1_100);
  await value('document.querySelector(".dialog input").select()');
  await write(PASSWORD);
  await has(".dialog code", "-");
  expect(await value('document.querySelector(".dialog code").textContent')).toMatch(CODE);
  expect(rec()).not.toBe(before);
  await click(".dialog button", "Done");
  await gone(".dialog");

  lose(true);
  await has("#page .setting", "I lost the old recovery code");
  await click("#page .setting button", "Get a code");
  await has(".dialog", LOST);
  await has(".dialog", "Your password");
  before = rec();
  await click(".dialog button", "Cancel");
  await gone(".dialog");
  expect(rec()).toBe(before);
}, 30_000);

test("in the window", async () => {
  const { hear, key, press, sees, shown, write } = desktop;
  lose(false);
  await hear({ act: ["settings"] });
  await press("Get a code: Recovery code");
  await sees("Your password");
  await write(PASSWORD);
  await key("enter");
  await until(() => CODE.test(shown()), () => shown());
  expect(rec()).not.toBe(before);
  await press("cancel");

  lose(true);
  await press("Get a code: I lost the old recovery code");
  await sees(LOST);
  await sees("Your password");
  before = rec();
  await press("cancel");
  expect(rec()).toBe(before);
}, 30_000);

test("in the terminal", async () => {
  const { chooses, chosen, press, sees, shown } = terminal;
  const reach = async (title) => { for (let i = 0; i < 20 && !chosen().includes(title); i++) await press(DOWN); await chooses(title); };
  lose(false);
  await press("/settings profile\r");
  await sees("How others see you here");
  await reach("Recovery code");
  await press("\r");
  await sees("Your password");
  await press(`${PASSWORD}\r`);
  await until(() => CODE.test(shown()), () => shown());
  expect(rec()).not.toBe(before);
  await press("\r");

  lose(true);
  await reach("I lost the old recovery code");
  before = rec();
  await press("\r");
  await sees("Your password");
  await press(`${PASSWORD}\r`);
  await sees(LOST);
  expect(rec()).toBe(before);
  await press(ESCAPE);
  expect(rec()).toBe(before);
}, 30_000);
