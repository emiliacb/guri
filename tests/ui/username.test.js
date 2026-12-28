/** A person changes their user name in the settings of the page, of a phone, of the terminal and of the window, and every screen that is open goes on with the new one. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { findProgram } from "../../plugins/desktop/window.js";
import { serve } from "../../src/server.js";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { close as closeGuri, createGateway, openGuri, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

let guri = createGateway();
const browser = createBrowser(guri);
const terminal = createTerminal(guri);
const draws = process.env.SHOTS && findProgram(); // the window without a screen
const desktop = createDesktop(guri, undefined, draws ? ["1300", "700"] : undefined);
const { cdp, click, has, still, value } = browser;

setDefaultTimeout(60_000);
/** What the process that watches does. */
const watch = () => {
  guri.restart = async () => {
    const { dir } = guri;
    await guri.close();
    closeGuri(guri);
    const next = openGuri(dir);
    next.close = serve(next);
    guri = next;
    watch();
  };
};
async function shots(name) {
  for (const theme of process.env.SHOTS ? ["dark", "light"] : []) {
    await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
    await still();
    await Bun.write(`${process.env.SHOTS}/username-${name}-${theme}.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64"));
  }
}
const isCalled = (name) => until(() => guri.agent(name) && !guri.stopped, `somebody is called ${name}`, 20_000);
/** Every screen says it as written now, without asking for anything. */
async function allSee(name) {
  let page;
  await until(async () => (page = await value('document.querySelector("#thread")?.innerText') ?? "").toLowerCase().includes(`@${name} sends it`), () => `${name} in ${page}`, 20_000);
  await until(() => terminal.seen().toLowerCase().includes(`@${name} sends it`), () => terminal.seen(), 20_000);
  await until(() => desktop.shown().toLowerCase().includes(`@${name}`), () => desktop.shown(), 20_000);
}
const openSales = async () => {
  await value('location.hash = ""');
  await click("#left .channel .open", "sales");
};

beforeAll(async () => {
  watch();
  const channel = guri.create("sales", "emilia");
  guri.dispatch({ channel, author: "ana", content: { text: "@emilia sends it" } });
  await terminal.open();
  await browser.open();
  await browser.login();
  await desktop.open();
  await desktop.login();
  await openSales();
  await terminal.press("#sales\r");
  await desktop.press("#sales");
  await allSee("emilia");
});
afterAll(async () => {
  terminal.screen?.kill();
  desktop.stop?.();
  await browser.close();
  closeGuri(guri);
});

/** In the page, on a phone or not. */
async function change(to, name) {
  await value('location.hash = "#/settings/profile"');
  await has("#page", "User name");
  await shots(`${name}-settings`);
  await click("#page .setting button", "Change");
  await has(".dialog input");
  await click(".dialog input");
  await cdp("Input.insertText", { text: to });
  await shots(`${name}-dialog`);
  await click(".dialog button", "Change");
  await isCalled(to);
}

test("in the page", async () => {
  await change("mila", "page");
  await until(() => value('document.querySelector("#page")?.textContent.toLowerCase().includes("you are @mila")'), "the settings say it", 20_000);
  await openSales();
  await allSee("mila");
  expect(await value('document.querySelector("#left").textContent.toLowerCase().includes("emilia")')).toBe(false);
  expect(await value('document.querySelector("#left .me .avatar").who')).toBe("mila");
  await shots("page");
  expect(browser.errors).toEqual([]);
});

test("on a phone", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await change("lia", "phone");
  await cdp("Emulation.clearDeviceMetricsOverride");
  await openSales();
  await allSee("lia");
});

test("in the terminal", async () => {
  await terminal.press("/settings profile\r");
  await terminal.sees("User name");
  await terminal.press("\r");
  await terminal.sees("Your new user name");
  if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/username-terminal.txt`, terminal.shown());
  await terminal.press("noa\r");
  await terminal.sees("guri opens again");
  await terminal.press("\r");
  await isCalled("noa");
  await terminal.sees("You are @Noa");
  for (let i = 0; i < 4 && terminal.shown().startsWith(" Settings"); i++) {
    await terminal.press("\x1b");
    await Bun.sleep(100); // two together are another key
  }
  await allSee("noa");
});

test("in the window", async () => {
  await desktop.press("Settings");
  await desktop.sees("User name");
  for (const theme of draws ? ["dark", "light"] : []) {
    await desktop.ask({ do: theme });
    await Bun.sleep(500); // what it opens comes little by little
    await desktop.ask({ picture: `${process.env.SHOTS}/username-window-${theme}.png` });
  }
  await desktop.press("Change: User name");
  await desktop.sees("Your new user name");
  await desktop.write("emi");
  await desktop.press("save");
  await isCalled("emi");
  await desktop.sees("You are @Emi");
});
