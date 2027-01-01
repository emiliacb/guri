/** A chat between two people in each interface: what each one can say of it, with the mouse and with the keys. */
import { join } from "node:path";
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { findProgram } from "../../plugins/desktop/window.js";
import { createBrowser } from "../browser.js";
import { createDesktop } from "../desktop.js";
import { createGateway, PASSWORD, provider, until } from "../setup.js";
import { DOWN, RIGHT, createTerminal } from "../terminal.js";

const PICTURES = process.env.PICTURES;
const guri = createGateway();
const browser = createBrowser(guri);
const isDrawn = Boolean(PICTURES && findProgram());
const windows = isDrawn ? { light: createDesktop(guri, undefined, ["1300", "800"]), dark: createDesktop(guri, undefined, ["1300", "800", "--dark"]) } : { light: createDesktop(guri) };
const desktop = windows.light;
const terminal = createTerminal(guri);
const chats = {}; // the channel of each one

/** Emilia is in charge if ana asks for it. */
const ask = (name, goal, by = "ana", to = "emilia") => { chats[name] = guri.chats.start(`ana/emilia/${name}`, by, goal, { text: goal, from: guri.channelId("sales"), to }); };
const progress = (name) => guri.chats.rowOf(chats[name]);
const isIn = (name, state) => until(() => progress(name).state === state, () => `${name} is ${progress(name).state}, and not ${state}`);

async function shoot(name) {
  if (!PICTURES) return;
  for (const theme of ["light", "dark"]) {
    await browser.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
    await Bun.sleep(250);
    await Bun.write(join(PICTURES, `${name}-${theme}.png`), Buffer.from((await browser.cdp("Page.captureScreenshot")).data, "base64"));
  }
}

setDefaultTimeout(60_000);
beforeAll(async () => {
  guri.create("sales", "emilia");
  guri.saveAgent({ name: "ana", password: PASSWORD });
  ask("contract", "Send the signed contract to the printer");
  ask("photos", "Choose six photos for the page");
  ask("menu", "Write the menu of the party");
  ask("invoice", "Pay the invoice of March", "emilia", "ana");
  await browser.open();
  await browser.login();
  for (const one of Object.values(windows)) {
    await one.open();
    await one.login();
    await one.sees("sales");
  }
  await terminal.open();
}, 60_000);
afterAll(() => {
  Object.values(windows).forEach((one) => { one.stop?.(); one.close(); });
  terminal.screen?.kill();
  return browser.close();
});

test("the page has a button for each thing, and the field takes the words", async () => {
  await browser.write("@ana/contract");
  await browser.has("#telling", "ana asked you for this");
  expect(await browser.value('[...document.querySelectorAll("#left .part-turn[style*=opacity]")].some((one) => one.checkVisibility())')).toBe(false);
  await browser.click('#right .agent[aria-label="The work of ana"]');
  await browser.gone("#right .row", "contract");
  await shoot("page-activity-ana");
  await browser.click('#right .agent[aria-label="The work of everybody"]');
  await browser.has("#right .row", "contract");
  await shoot("page-asked");
  await browser.click("#telling button", "Ask");
  await browser.has("#telling", "What do you need to know?");
  expect(await browser.value('document.activeElement.id + document.querySelector("#field").placeholder')).toBe("fieldYour question");
  await shoot("page-asks");
  await browser.write("Which printer?");
  await isIn("contract", "needs");
  await browser.has("#telling", "Waiting for the answer of ana");
  await browser.click("#telling button", "Not before");
  await browser.has("#telling button", "Tomorrow at 9:00");
  await browser.press("Escape");
  await browser.has("#telling", "Waiting for the answer of ana");
  await browser.click("#telling button", "Start");
  await isIn("contract", "working");
  expect(await browser.value('document.querySelectorAll("#right .row time").length')).toBe(0); // no clock runs for a person
  await browser.click("#telling button", "Done");
  await isIn("contract", "done");
  await browser.click("#telling button", "Open again");
  await isIn("contract", "todo");
  await browser.cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 2, mobile: true });
  await browser.still();
  await shoot("phone-asked");
  expect(await browser.value("document.documentElement.scrollWidth")).toBe(390);
  await browser.cdp("Emulation.clearDeviceMetricsOverride");
  expect(browser.errors).toEqual([]);
});

test("the question of a person is answered in the page", async () => {
  guri.chats.move(chats.invoice, "ana", { is: "asks", text: "Which account pays it?" });
  await browser.write("@ana/invoice");
  await browser.has("#question", "Which account pays it?");
  expect(await browser.value('document.querySelectorAll("#question .after button").length')).toBe(0);
  await shoot("page-question");
  await browser.write("The one of the shop");
  await until(() => progress("invoice").state !== "needs");
  await browser.has("#telling", "ana");
  await browser.gone("#question");
});

test("the window has them too", async () => {
  const go = async (one, name) => { await one.write(`@ana/${name}`); await one.key("enter"); };
  for (const [theme, one] of Object.entries(windows)) {
    await go(one, "photos");
    await one.sees("ana asked you for this");
    if (isDrawn) await one.ask({ picture: join(PICTURES, `window-asked-${theme}.png`) });
  }
  await desktop.press("tell I can't");
  await desktop.sees("Why can it not be done?");
  await desktop.write("The camera broke");
  await desktop.key("enter");
  await isIn("photos", "needs");
  expect(progress("photos").needs).toMatchObject({ failed: true, text: "The camera broke" });
  await desktop.press("tell Done");
  await isIn("photos", "done");
  await desktop.sees("Open again");
});

test("and the terminal, where the options of the chat have them for the keys", async () => {
  await terminal.press("@ana/menu\r");
  await terminal.sees("ana asked you for this");
  for (const title of ["Start", "Done", "I can't", "Ask", "Not before"]) expect(terminal.shown()).toContain(title);
  if (PICTURES) await Bun.write(join(PICTURES, "terminal-asked.txt"), terminal.seen());
  await terminal.click("Start", { after: "ana asked you for this" });
  await isIn("menu", "working");
  await terminal.press("\x0f");
  await terminal.sees("Not before");
  expect(terminal.shown()).not.toContain("Stop it");
  await terminal.press("\x1b");
  await terminal.click("Not before", { after: "You started" });
  await terminal.sees("When do you go on with it?");
  await terminal.press("2099-01-31 09:00\r");
  await isIn("menu", "waiting");
});

test("what needs words is chosen with the keys too, in the options of the chat and in the ones of its row", async () => {
  ask("cake", "Order the cake");
  ask("music", "Choose the music");
  ask("chairs", "Bring ten chairs");
  await browser.write("@ana/cake");
  await browser.has("#telling", "ana asked you for this");
  await browser.cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "o", code: "KeyO", windowsVirtualKeyCode: 79, modifiers: 2 });
  await browser.has(".menu .item", "Ask");
  for (let i = 0; i < 9 && !(await browser.value('document.querySelector(".menu .item[data-highlighted]")?.textContent ?? ""')).includes("Ask"); i++) await browser.press("ArrowDown");
  await browser.press("Enter");
  await browser.has("#telling", "What do you need to know?");
  await browser.write("How many people?");
  await isIn("cake", "needs");

  await terminal.press("@ana/music\r");
  await terminal.sees("Goal: Choose the music");
  await terminal.click("chairs", { button: 2 });
  await terminal.sees("I can't");
  while (!terminal.chosen().includes("Ask")) await terminal.press(DOWN);
  await terminal.press("\r");
  await terminal.sees("What do you need to know?");
  await terminal.press("Which ones?\r");
  await isIn("chairs", "needs");
  expect(progress("music").state).toBe("todo");
});

test("the board has them in every interface, and its filter says who does each one", async () => {
  await browser.click("#left .view-link", "Board");
  await browser.has(".goal-card", "contract");
  const NO = "only ana can say that they started";
  const columnOf = () => browser.value('[...document.querySelectorAll(".board section")].find((one) => one.textContent.includes("invoice")).querySelector("h2").textContent');
  await browser.value('[...document.querySelectorAll(".goal-card")].find((one) => one.textContent.includes("invoice")).scrollIntoView()');
  for (let i = 0; i < 9 && !(await browser.value('document.querySelector(".goal-card.chosen")?.textContent ?? ""')).includes("invoice"); i++) await browser.press("ArrowDown");
  await browser.press("m", "m");
  await browser.press("ArrowRight");
  await browser.press("Enter", "\r");
  await until(() => browser.value(`document.body.innerText.includes(${JSON.stringify(NO)})`), "why it went back");
  expect([(await columnOf()).slice(0, 5), progress("invoice").column]).toEqual(["To do", "to do"]);
  await browser.click(".filter-button", "Filters");
  await browser.has("#filters h2", "Who");
  await shoot("page-board");
  if (PICTURES) {
    await browser.click(".filter-button", "Filters");
    await browser.cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 2, mobile: true });
    await browser.still();
    await shoot("phone-board");
    await browser.click('#header [aria-label="Show the right sidebar"]');
    await browser.has("#right", "Needs attention");
    await browser.still();
    await shoot("phone-activity");
    await browser.cdp("Emulation.clearDeviceMetricsOverride");
  }
  for (const [theme, one] of Object.entries(windows)) {
    await one.press("Board");
    await one.sees("Pay the invoice");
    for (let i = 0; i < 9 && !one.nodes().some(({ key, ring }) => ring && key?.includes(String(chats.invoice))); i++) await one.key("down");
    for (const key of ["m", "right", "enter"]) await one.key(key);
    await one.sees(NO);
    await one.press("filters");
    await one.sees("Who");
    if (isDrawn) await one.ask({ picture: join(PICTURES, `window-board-${theme}.png`) });
  }
  for (const text of ["contract", "invoice", "Needs you"]) expect(desktop.shown()).toContain(text);
  await terminal.click("Board");
  await terminal.sees("contract");
  while (!terminal.chosen().includes("invoice")) await terminal.press(DOWN);
  await terminal.press("m", RIGHT, "\r");
  await terminal.sees(NO.slice(0, 20));
  expect(progress("invoice").column).toBe("to do");
  await terminal.click("≡ Filters");
  await terminal.sees("Who");
  if (PICTURES) await Bun.write(join(PICTURES, "terminal-board.txt"), terminal.seen());
});

test("the profile says what somebody is doing now, a person as an agent, and opens it", async () => {
  provider.at["guri/emilia/prices"] = [new Promise(() => {})];
  chats.prices = guri.create("@guri/prices", "emilia", "emilia", "The prices of three printers are in the page");
  guri.addMember("sales", "ana");
  for (const author of ["emilia", "ana"]) guri.send("Good morning", { channel: "sales", author });
  await browser.click("#left .channel", "sales");
  await browser.click('.face[aria-label="Profile of ana"]', "");
  await browser.has(".of-profile .goal-line", "invoice");
  expect(await browser.value('[...document.querySelectorAll(".of-profile .goal-line")].map((one) => one.innerText.replace(/\\s+/g, " ").trim())')).toEqual(["invoice Waiting for ana"]);
  await shoot("page-profile-ana");
  if (PICTURES) {
    await browser.cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 2, mobile: true });
    await browser.still();
    await shoot("phone-profile-ana");
    await browser.cdp("Emulation.clearDeviceMetricsOverride");
  }
  await browser.click(".of-profile .goal-line", "invoice");
  await browser.has("#telling", "Waiting for ana");

  for (const [theme, one] of Object.entries(windows)) {
    for (const [name, chat] of [["guri", "prices"], ["emilia", "menu"], ["ana", "invoice"]]) {
      one.window().hear({ act: ["center", "profile", name] });
      await one.sees("Doing now");
      await one.sees(chat);
      if (isDrawn) await one.ask({ picture: join(PICTURES, `window-profile-${name}-${theme}.png`) });
    }
    await one.press(`chat ${chats.invoice}`);
    await until(() => one.said("title")?.includes("invoice"), "the chat");
  }

  await terminal.press("\x1b", "#sales\r");
  await terminal.sees("Good morning");
  await terminal.click("ana", { after: "Good morning" });
  await terminal.sees("Doing now");
  await terminal.sees("invoice  Waiting for ana");
  if (PICTURES) await Bun.write(join(PICTURES, "terminal-profile.txt"), terminal.seen());
  while (!terminal.chosen().includes("invoice")) await terminal.press(DOWN);
  await terminal.press("\r");
  await terminal.sees("Goal: Pay the invoice of March");
});
