/** The + of the field in the page, in the window and in the terminal: what guri has there, and what a plugin adds. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { addPlugin, createGateway, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri);
const desktop = createDesktop(guri);
const terminal = createTerminal(guri);
const { click, errors, has, login, open, opens, value } = browser;
const written = () => value('document.querySelector("#field").value');
/** A letter with Alt, or with Ctrl and Shift, which is the main key in the Chrome of a test that says that it is not a Mac. */
const combine = (letter, held) => value(`document.querySelector("#field").dispatchEvent(new KeyboardEvent("keydown", { key: "${letter}", code: "Key${letter.toUpperCase()}", bubbles: true, cancelable: true, ...${JSON.stringify(held)} }))`);

setDefaultTimeout(20_000);
beforeAll(async () => {
  addPlugin(guri.dir, "dice", "export const roll = ({ channel }) => channel ? `rolled in ${channel}\\nwith luck` : 'rolled nowhere'; export const none = () => {}; export const pressed = () => 'one\\r\\ntwo\\r\\x03\\x04 three';", {
    "POST /dice/rolls": { function: "roll", by: "member", help: "roll a die", plus: "Roll a die", icon: "target", shortcut: "alt+j" },
    "POST /dice/taken": { function: "none", by: "member", help: "with the keys of the search", plus: "Taken keys", shortcut: "main+k" },
    "POST /dice/owned": { function: "none", by: "owner", help: "for the owner", plus: "Of the owner" },
    "POST /dice/pressed": { function: "pressed", by: "member", help: "a text with control characters", plus: "Pressed keys" },
  });
  guri.readPaths();
  guri.create("sales", "emilia");
  await terminal.open();
  await open();
  await login();
  await desktop.open();
  await desktop.login();
  await desktop.isHome();
}, 40_000);
afterAll(async () => {
  terminal.screen?.kill();
  await desktop.stop?.();
  await browser.close();
});

/** The icons and the texts of a node of the window. */
const partsOf = ({ t, name, s, in: inside = [] }) => t === "icon" ? [name] : [s, ...inside.flatMap(partsOf)];
const inSales = () => `rolled in ${guri.channelId("sales")}\nwith luck`;

test("who cannot reach a path does not have it in the +", () => {
  guri.join("sales", "ana");
  expect([guri.additions("emilia"), guri.additions("ana")].map((all) => all.map(({ title }) => title))).toEqual([["Roll a die", "Taken keys", "Of the owner", "Pressed keys"], ["Roll a die", "Taken keys", "Pressed keys"]]);
});

test("in the page the menu has the same list, with icons and keys, and what the plugin says is written in the field", async () => {
  await click('[aria-label="Add"]');
  await has(".menu .item", "Roll a die");
  const items = await value('[...document.querySelectorAll(".menu .item")].map((one) => [one.querySelector("span").textContent, one.querySelector(".icon")?.style.getPropertyValue("--icon").match(/(\\w+)\\.svg/)[1] ?? "", one.querySelector("small").textContent].join("|"))');
  expect(items.map((one) => one.replace(/(Ctrl\+Shift\+|⌘⇧)[AE]/, "keys").replace(/Alt\+J|⌥J/, "keys"))).toEqual(["Images|image|keys", "Stickers|sticker|", "Write by voice|microphone|keys", "Roll a die|target|keys", "Taken keys||", "Of the owner||", "Pressed keys||"]);
  await click(".menu .item", "Roll a die");
  await until(async () => await written() === "rolled nowhere", "it is written");
  await value('document.querySelector("#field").value = ""');
  await click("#left .channel .open", "sales");
  await opens("#sales");
  await combine("j", { altKey: true });
  await until(async () => await written() === inSales(), "the shortcut writes it too");
  await value('document.querySelector("#field").value = ""; window.picked = 0; HTMLInputElement.prototype.click = function () { if (this.type === "file") window.picked++; }');
  const isMac = await value('navigator.platform.startsWith("Mac")');
  await combine("a", { shiftKey: true, [isMac ? "metaKey" : "ctrlKey"]: true });
  expect(await value("window.picked")).toBe(1);
  expect(errors).toEqual([]);
});

test("in the window too", async () => {
  await desktop.press("add");
  await desktop.sees("Roll a die");
  const items = desktop.nodes().filter(({ role }) => role === "menuitem").map((one) => partsOf(one).filter(Boolean));
  expect(items).toEqual([["image", "Images", "⌘⇧A"], ["sticker", "Stickers"], ["microphone", "Write by voice", "⌘⇧E"], ["target", "Roll a die", "⌥J"], ["Taken keys"], ["Of the owner"], ["Pressed keys"]]);
  await desktop.press("Roll a die");
  await until(() => desktop.text("draft") === "rolled nowhere", "it is written");
  await desktop.key("alt+j");
  await until(() => desktop.text("draft") === "rolled nowhererolled nowhere", "the shortcut writes it too");
  await desktop.key("main+shift+a");
  expect(desktop.said("pick").do).toEqual(["attach"]);
});

test("in the terminal too, where a text of two lines is not sent", async () => {
  await terminal.press("#sales\r");
  await until(() => terminal.seen().split("\n").at(-1).includes("#sales"), terminal.seen);
  await terminal.click("+  Text");
  await terminal.sees("Roll a die");
  const row = (text) => terminal.seen().split("\n").find((one) => one.includes(text));
  expect(["Image from the clipboard", "Stickers", "Roll a die", "Taken keys"].map((title) => /Ctrl\+V|Alt\+J|Ctrl\+K/.exec(row(title).split(title)[1])?.[0])).toEqual(["Ctrl+V", undefined, "Alt+J", undefined]);
  await terminal.click("Roll a die");
  await terminal.sees("with luck");
  await terminal.press("\x15", "\x15", "\x15");
  await until(() => !terminal.seen().includes("with luck"), terminal.seen);
  await terminal.press("\x1bj");
  await terminal.sees("with luck");
  expect(guri.find("m.content ->> '$.text' LIKE 'rolled%'")).toEqual([]);
});

test("in the terminal the control characters of what the plugin says press no key", async () => {
  await terminal.press("\x15", "\x15", "\x15");
  await until(() => !terminal.seen().includes("with luck"), terminal.seen);
  await terminal.click("+  Text");
  await terminal.sees("Pressed keys");
  await terminal.click("Pressed keys");
  await terminal.sees("two three");
  expect(guri.find("m.content ->> '$.text' LIKE 'one%'")).toEqual([]);
});
