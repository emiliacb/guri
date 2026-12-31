/** The owner restarts guri from each screen, and all of them say that it went away and that it is back. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { serve } from "../../src/server.js";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { close as closeGuri, createGateway, openGuri, until } from "../setup.js";
import { UP, createTerminal } from "../terminal.js";

let guri = createGateway();
const browser = createBrowser(guri);
const terminal = createTerminal(guri);
const desktop = createDesktop(guri);
const { cdp, click, has, value } = browser;
let restarts = 0;
let wrong; // why it could not open again
let opens; // the next gateway waits for it, so each screen has time to say that there is none

setDefaultTimeout(60_000);
/** What the process that watches does. */
function watch() {
  guri.check = async () => {
    await Bun.sleep(1_000);
    return wrong;
  };
  guri.restart = async () => {
    const { dir } = guri;
    await guri.close();
    closeGuri(guri);
    await opens.promise;
    guri = openGuri(dir);
    guri.close = serve(guri);
    watch();
    restarts++;
  };
}
const inPage = (text) => until(() => value(`document.body.textContent.includes(${JSON.stringify(text)})`), `the page says ${text}`, 15_000);
const everywhere = (text) => Promise.all([
  inPage(text),
  until(() => terminal.seen().includes(text), () => terminal.seen(), 15_000),
  until(() => desktop.shown().includes(text), () => desktop.shown(), 15_000),
]);
async function shot(name) {
  for (const theme of process.env.SHOTS ? ["dark", "light"] : []) {
    await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
    await Bun.sleep(300);
    await Bun.write(`${process.env.SHOTS}/restart-${name}-${theme}.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64"));
  }
}
/** Restarts with `ask`, and sees it in the three screens. */
async function restarted(ask) {
  const before = restarts;
  opens = Promise.withResolvers();
  await ask();
  await everywhere("Connecting again…");
  await shot("away");
  opens.resolve();
  await everywhere("guri is open again");
  expect(restarts).toBe(before + 1);
}

beforeAll(async () => {
  watch();
  guri.create("sales", "emilia");
  await terminal.open();
  await browser.open();
  await browser.login();
  await desktop.open();
  await desktop.login();
  await value('window.old = true, location.hash = "#/settings/advanced"');
  await has("#page", "Restart guri");
});
afterAll(async () => {
  terminal.screen?.kill();
  desktop.stop?.();
  await browser.close();
  closeGuri(guri);
});

test("in the page, which is not loaded again", async () => {
  await shot("settings");
  wrong = "the plugin zed: no moon";
  await click("#page button", "Restart");
  await has(".dialog", "Answers in progress are not lost");
  await shot("asks");
  await click(".dialog button", "Restart");
  await shot("checks");
  await inPage("nothing was restarted, because guri would not open again: the plugin zed: no moon");
  await shot("wrong");
  expect([guri.stopped, restarts]).toEqual([false, 0]);

  wrong = undefined;
  await restarted(async () => {
    await click("#page button", "Restart");
    await click(".dialog button", "Restart");
  });
  await shot("back");
  expect(await value("window.old")).toBe(true);
  expect(browser.errors).toEqual([]);
});

test("in the terminal", async () => {
  await terminal.press("/settings advanced\r");
  await terminal.sees("Restart guri");
  await terminal.press(UP, UP);
  await terminal.chooses("Restart guri");
  await restarted(async () => {
    await terminal.press("\r");
    await terminal.sees("Answers in progress are not lost");
    await terminal.press("\r");
  });
});

test("in the window", async () => {
  await desktop.press("Settings");
  await desktop.press("section advanced");
  await desktop.sees("Restart guri");
  await desktop.press("Restart: Restart guri");
  await desktop.sees("Answers in progress are not lost");
  await restarted(() => desktop.press("save"));
});
