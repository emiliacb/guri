/** The keys that do the same from anywhere on the page. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { setKeys } from "../../src/config.js";
import { addChats, createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, mouse, open, opens, press, still, value, write } = createBrowser(guri);
const [ALT, SHIFT] = [1, 8];
const MAIN = process.platform === "darwin" ? 4 : 2; // Cmd or Ctrl
const CODES = { ArrowUp: 38, ArrowDown: 40, k: 75, b: 66 };
const type = (text) => cdp("Input.insertText", { text });
const draft = () => value('document.querySelector("#field").value');
const chats = {};

async function hold(modifiers, key) {
  for (const type of ["rawKeyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key, code: key.length > 1 ? key : `Key${key.toUpperCase()}`, windowsVirtualKeyCode: CODES[key], modifiers });
  await Bun.sleep(60);
}

setDefaultTimeout(20_000);
beforeAll(async () => {
  for (const path of ["sales", "trips"]) guri.create(path, "emilia");
  addChats(guri, chats);
  await open();
  await login();
  await write("#sales");
  await opens("#sales");
}, 30_000);
afterAll(close);

test("The main key and K open the search from the text and from the settings", async () => {
  await type("a draft");
  await hold(MAIN, "k");
  await has(".places .option", "trips");
  await press("Escape");
  await gone(".places .option");
  await value('location.hash = "#/settings"');
  await has("#page h1");
  await hold(MAIN, "k");
  await has(".places .option", "trips");
  expect(await value("document.activeElement.className")).toBe("small");
  await press("Escape");
  await gone(".places .option");
  expect([await draft(), await value("document.activeElement.id")]).toEqual(["a draft", "field"]);
});

test("Alt with an arrow goes to the conversation above or below with what is being written, and with Shift to one that waits", async () => {
  await hold(ALT, "ArrowDown");
  await opens("#terminal");
  await hold(ALT, "ArrowDown");
  await opens("#trips");
  await hold(ALT, "ArrowUp");
  await opens("#terminal");
  chats["guri/emilia/prices"] = { by: "guri", agent: "guri", from: guri.channelId("sales"), state: "needs", step: "", since: Date.now(), waits: [], result: "" };
  guri.channelId("guri/emilia/prices");
  guri.onChange();
  await has("#right .job", "prices");
  await hold(ALT | SHIFT, "ArrowDown");
  await opens("prices");
  expect(await draft()).toBe("a draft");
});

test("they are the ones of the person", async () => {
  const searches = (key) => until(async () => {
    await hold(key, "k");
    return value('Boolean(document.querySelector(".places .option"))');
  }, "the search");
  setKeys(guri, "emilia", "main", "option");
  guri.onChange();
  await searches(ALT);
  await press("Escape");
  setKeys(guri, "emilia", undefined);
  guri.onChange();
  await searches(MAIN);
  await press("Escape");
});

test("the search has first what needs the person, with its state", async () => {
  await hold(ALT, "ArrowUp");
  await hold(MAIN, "k");
  await has(".places .option", "prices");
  const first = 'document.querySelector(".places .option:not(.operator)")'; // the operators are a row above the places
  expect(await value(`${first}.textContent`)).toContain("prices");
  expect(await value(`${first}.querySelector("small").textContent`)).toBe("Needs attention");
  await press("Escape");
});

test("The main key and B hide and show the left sidebar", async () => {
  await hold(MAIN, "b");
  await gone("#left");
  await hold(MAIN, "b");
  await has("#left");
});

test("Escape goes back to the text from a button", async () => {
  await value('document.querySelector(".search input").focus()');
  await press("Escape");
  expect(await value("document.activeElement.id")).toBe("field");
});

test("/ in a sidebar opens the field with #, and the message stays as it was", async () => {
  const before = await draft();
  await value('document.querySelector("#field").value = ""');
  await press("ArrowLeft");
  await has("#left .chosen");
  await press("/", "/");
  await has(".places .option", "trips");
  await type("tr");
  await gone(".places .option", "sales");
  await press("Enter", "\r");
  await opens("#trips");
  expect(await draft()).toBe("");
  await write("#sales");
  await opens("#sales");
  await type(before);
});

test("? shows all the keys, finds one and does what it does, but it is a letter where something is written", async () => {
  await press("?", "?");
  expect(await draft()).toBe("a draft?");
  await gone(".keys");
  await value('document.querySelector("#field").value = ""');
  await press("?", "?");
  await has(".keys h2", "Anywhere");
  await has(".keys .option", "Chooses a message");
  await gone(".keys .option", "Opens the settings"); // only of the terminal
  await type("searches");
  await gone(".keys .option", "Shows all the keys");
  await press("Enter", "\r");
  await gone(".keys");
  await has(".places .option", "trips");
  await press("Escape");
  await press("?", "?");
  await click(".keys .option", "Shows the options");
  await has(".menu .item", "Notify me of");
  await press("Escape");
  await gone(".menu");
  await press("?", "?");
  await has(".keys");
  await still();
  for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, { x: 20, y: 20 });
  await Bun.sleep(300);
  await has(".keys"); // only a finger closes it from outside
  await press("Escape");
  await gone(".keys");
  expect([await draft(), await value("document.activeElement.id")]).toEqual(["", "field"]);
});

test("the page had no errors", () => expect(errors).toEqual([]));
