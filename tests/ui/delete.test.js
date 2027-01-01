/** A person deletes a message of theirs from its menu, in the page, on a phone, in the window and in the terminal. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { findProgram } from "../../plugins/desktop/window.js";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";
import { UP, createTerminal } from "../terminal.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, open, opens, press, still, value, write } = createBrowser(guri);
const terminal = createTerminal(guri);
const draws = process.env.SHOTS && findProgram(); // the window without a screen
const desktop = createDesktop(guri, undefined, draws ? ["1300", "700"] : undefined);
const SURE = "This message goes away for everybody";
let channel;

setDefaultTimeout(60_000);
const say = (author, text) => guri.dispatch({ channel, author, content: { text } }).id;
const isDeleted = (id) => until(() => guri.find("m.id = ?", id)[0].content.deleted, "it is deleted");
async function shots(name) {
  for (const theme of process.env.SHOTS ? ["dark", "light"] : []) {
    await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
    await still();
    await Bun.write(`${process.env.SHOTS}/${name}-${theme}.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64"));
  }
}

async function windowShots(name) {
  for (const theme of draws ? ["dark", "light"] : []) {
    await desktop.ask({ do: theme });
    await Bun.sleep(500); // what it opens comes little by little
    await desktop.ask({ picture: `${process.env.SHOTS}/${name}-${theme}.png` });
  }
}

beforeAll(async () => {
  channel = guri.create("sales", "emilia");
  guri.join("sales", "ana");
  say("ana", "The price of the boat is ten");
  await open();
  await login();
  await write("#sales");
  await opens("#sales");
}, 60_000);
afterAll(() => {
  terminal.screen?.kill();
  desktop.stop?.();
  return close();
});

test("in the page only what one wrote has Delete in its menu, and it asks before", async () => {
  await click(".message .text", "The price of the boat is ten");
  await click(".message:hover .more");
  await has(".menu .item", "Quote");
  await gone(".menu .item", "Delete");
  await press("Escape");
  await gone(".menu");

  const id = say("emilia", "I would pay nine");
  await click(".message .text", "I would pay nine");
  await click(".message:hover .more");
  await has(".menu .item", "Delete");
  await shots("page-menu");
  await click(".menu .item", "Delete");
  await has("body", SURE);
  await shots("page-sure");
  await press("Escape");
  expect(guri.find("m.id = ?", id)[0].content.text).toBe("I would pay nine");
  await click(".message .text", "I would pay nine");
  await click(".message:hover .more");
  await click(".menu .item", "Delete");
  await has("body", SURE);
  await press("ArrowUp");
  await press("Enter", "\r");
  await isDeleted(id);
  await gone(".message", "I would pay nine");
  await has(".message", "The price of the boat is ten");
  expect(errors).toEqual([]);
});

test("on a phone it is the same menu", async () => {
  const id = say("emilia", "I would pay eight");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await has(".message .text", "I would pay eight");
  await still();
  await value('[...document.querySelectorAll(".message")].at(-1).querySelector(".more").click()');
  await has(".menu .item", "Delete");
  await shots("phone-menu");
  await value('[...document.querySelectorAll(".menu .item")].find((one) => one.textContent.includes("Delete")).click()');
  await has("body", SURE);
  await shots("phone-sure");
  await click("button", "Delete");
  await isDeleted(id);
  await gone(".message", "I would pay eight");
});

test("in the window it is in the menu of the message too", async () => {
  await desktop.open();
  await desktop.login();
  await desktop.press("#sales");
  const id = say("emilia", "I would pay seven");
  await desktop.sees("I would pay seven");
  await desktop.press(`more message ${id}`);
  await desktop.press("Edit");
  await until(() => desktop.focus() === "edit");
  await desktop.key("escape");
  await desktop.press(`more message ${id}`);
  await desktop.press("Quote");
  await until(() => desktop.app.state.quoting?.id === id);
  expect(desktop.focus()).toBe("draft");
  await desktop.key("escape");
  await desktop.press(`more message ${id}`);
  await desktop.sees("Delete");
  await windowShots("window-menu");
  await desktop.press("Delete");
  await desktop.sees(SURE);
  await windowShots("window-sure");
  await desktop.press("Delete");
  await isDeleted(id);
  await until(() => !desktop.shown().includes("I would pay seven"));
});

test("in the terminal it has a key, and what the mouse can press", async () => {
  const id = say("emilia", "I would pay six");
  await terminal.open();
  await terminal.press("#sales\r");
  await terminal.sees("I would pay six");
  await terminal.press("\x18", "x");
  await terminal.sees(SURE);
  if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/terminal-sure.txt`, terminal.shown());
  await terminal.press(UP, "\r");
  await isDeleted(id);
  await until(() => !terminal.seen().includes("I would pay six"));
});
