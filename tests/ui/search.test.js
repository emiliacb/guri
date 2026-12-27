/** One search for everything, over the conversation: in the page, in the terminal and in the window. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { createGateway, until } from "../setup.js";
import { DOWN, ESCAPE, createTerminal } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri);
const terminal = createTerminal(guri);
const desktop = createDesktop(guri);
const { cdp, click, gone, has, press, value } = browser;
const type = (text) => cdp("Input.insertText", { text });

setDefaultTimeout(20_000);
beforeAll(async () => {
  for (const name of ["sales", "river plans"]) guri.create(name, "emilia");
  const say = (text) => guri.dispatch({ channel: guri.channelId("sales"), author: "emilia", content: { text } });
  say("the hotel by the river costs less");
  for (let i = 0; i < 300; i++) say(`message ${i}`);
  await guri.call("POST /wiki/pages", { name: "museums", text: "All of them are near the river" }, { person: "emilia" });
  await terminal.open();
  await browser.open();
  await browser.login();
  await desktop.open();
  await desktop.login();
}, 40_000);
afterAll(async () => {
  terminal.screen.kill();
  await desktop.stop();
  await browser.close();
});

test("the page shows what it finds by kind, and a message opens its conversation there", async () => {
  await click(".find", "Search");
  await has(".places .option", "sales");
  await type("river");
  await has(".places h2", "Messages");
  expect(await value('[...document.querySelectorAll(".places .options > *")].map((one) => one.innerText.replace(/\\s*\\n\\s*/g, " | ").trim())')).toEqual([
    "Channels", "river plans", "Pages", "Museums | Wiki · All of them are near the river", "Messages", "the hotel by the river costs less | #sales · emilia", "Create #river"]);
  for (let i = 0; i < 2; i++) await press("ArrowDown");
  await press("Enter", "\r");
  await until(async () => await value('document.querySelector("#header .last .said")?.textContent') === "sales", "it opens the conversation");
  await gone(".places");
  await until(() => value('(() => { const one = [...document.querySelectorAll("#thread .message")].find((node) => node.textContent.includes("the hotel by the river")); const { top, bottom } = one?.getBoundingClientRect() ?? {}; return top > 52 && bottom < innerHeight; })()'), "the message is on the screen");
});

test("the terminal does the same, with the keys and with the mouse", async () => {
  await terminal.click("⌕ Search");
  await terminal.press("river");
  await terminal.sees("the hotel by the river costs less");
  for (const words of ["Channels", "Pages", "Museums", "#sales · emilia", "Create #river"]) expect(terminal.seen()).toContain(words);
  await terminal.press(DOWN, DOWN);
  await terminal.chooses("the hotel");
  await terminal.press("\r");
  await until(() => !/message 299/.test(terminal.seen()) && /the hotel by the river/.test(terminal.seen()), terminal.seen);
  await terminal.press(ESCAPE, "\x0b", "museums");
  await terminal.sees("All of them");
  await terminal.click("Museums");
  await terminal.sees("Wiki/Museums");
});

test("so does the window", async () => {
  await desktop.press("search");
  await desktop.write("river");
  await desktop.sees("the hotel by the river costs less");
  for (const words of ["Channels", "Pages", "Museums", "#sales · emilia", "Create #river"]) expect(desktop.shown()).toContain(words);
  await desktop.key("down");
  await desktop.key("down");
  await desktop.key("enter");
  await until(() => desktop.said("title") === "#sales");
  await until(() => desktop.said("center"), "it goes to the message");
});

test("nothing failed in the page", () => expect(browser.errors).toEqual([]));
