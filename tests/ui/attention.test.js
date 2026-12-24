/** What is new for a person, in the two screens at once. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addPlugin, createGateway, routinesOf, until } from "../setup.js";
import { DOWN, ESCAPE, LEFT, createTerminal, plain } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri);
const terminal = createTerminal(guri);
const [FOCUS, BLUR] = ["\x1b[I", "\x1b[O"];
const unseen = (path) => guri.attention.unseen("emilia").get(guri.channelId(path)) ?? 0;
const write = (path, text) => guri.send(text, { channel: path, author: "ana" });
/** The rows of the terminal with their marks. */
const rows = () => [...terminal.rows].sort(([a], [b]) => a - b).map(([, row]) => plain(row));
const shows = (part) => until(() => rows().some((row) => part.test(row)), () => `${part} in:\n${rows().join("\n")}`);

/** A picture of the page and of the terminal, with SHOTS as the folder. */
async function shot(name) {
  if (!process.env.SHOTS) return;
  await Bun.write(`${process.env.SHOTS}/${name}.png`, Buffer.from((await browser.cdp("Page.captureScreenshot")).data, "base64"));
  await Bun.write(`${process.env.SHOTS}/${name}.txt`, rows().join("\n"));
}

beforeAll(async () => {
  addPlugin(guri.dir, "pigeon", "export const send = () => {};", { "bridge/pigeon/send": { function: "send", help: "is for the tests" } });
  guri.readPaths();
  for (const path of ["sales", "sales/deep", "terminal/trip"]) guri.create(path, "ana");
  guri.join("sales", "emilia");
  await terminal.open();
  await browser.open();
  await browser.login();
}, 30_000);
afterAll(async () => {
  terminal.screen.kill();
  await browser.close();
});

test("the terminal counts what is new next to its channel, and marks the one that hides it", async () => {
  write("sales", "one");
  write("sales", "two");
  await shows(/#sales +2 ›/);
  write("terminal/trip", "three");
  await shows(/#terminal +● ›/);
  write("sales/deep", "four");
  await shows(/#sales +2● ›/);
  guri.send("hello", { channel: "guri/emilia", author: "emilia" });
  await shows(/@guri +1 /);
});

test("a channel is seen only while the terminal has the focus", async () => {
  await terminal.press(BLUR, "#sales\r");
  await terminal.sees("one");
  await Bun.sleep(200);
  expect(unseen("sales")).toBe(2);
  await terminal.press(FOCUS);
  await until(() => unseen("sales") === 0);
  await shows(/‹ #sales +●/); // there is more out of it
  await shows(/deep +1 /);
  write("sales", "while it is in front");
  await until(() => unseen("sales") === 0 && terminal.shown().includes("while it is in front"));
  await terminal.press(BLUR);
  write("sales", "while it is not");
  await terminal.sees("while it is not");
  await Bun.sleep(200);
  expect(unseen("sales")).toBe(1);
});

test("a report of the focus does not take the keys from a sidebar, or write anything", async () => {
  await terminal.press(LEFT);
  await terminal.chooses("deep");
  await terminal.press(FOCUS, BLUR);
  expect(terminal.chosen()).toContain("deep");
  await terminal.press(ESCAPE);
  expect(rows().at(-1)).not.toMatch(/\[[IO]/);
});

test("what is read in the browser goes away in the terminal", async () => {
  write("terminal/trip", "five");
  await browser.write("#terminal/trip");
  await browser.opens("#terminal/trip");
  await until(() => unseen("terminal/trip") === 0);
  await until(() => rows().some((row) => /‹ #sales/.test(row)));
  await terminal.press(LEFT, LEFT);
  await shows(/#terminal +›/);
  await terminal.press(ESCAPE);
});

test("a hidden page sees nothing", async () => {
  await browser.value('Object.defineProperty(document, "hidden", { value: true, configurable: true }); dispatchEvent(new Event("blur"))');
  await Bun.sleep(200);
  write("terminal/trip", "six");
  await until(() => browser.value('document.querySelector("#thread").innerText.includes("six")'), "the message");
  await Bun.sleep(200);
  expect(unseen("terminal/trip")).toBe(1);
  await browser.value('delete document.hidden; dispatchEvent(new Event("focus"))');
  await until(() => unseen("terminal/trip") === 0);
});

test("what a channel notifies of is chosen in its options, in the terminal and in the browser", async () => {
  const level = () => guri.attention.levels("emilia", "sales").alerts;
  await terminal.press("#sales\r", LEFT, LEFT);
  await terminal.chooses("#sales");
  await terminal.press("\x0f", DOWN, DOWN, DOWN);
  await terminal.chooses("Notify me of");
  await terminal.press("\r");
  await terminal.sees("✓ As usual: only what is for me");
  await terminal.press(DOWN, "\r");
  await until(() => level() === "all");

  await browser.write("#sales");
  await browser.opens("#sales");
  await browser.clickOn("#left .channel", "sales", "right");
  const choice = (text) => until(() => browser.value(`[...document.querySelectorAll(".menu .item")].some((one) => one.checkVisibility() && one.innerText.includes("${text}"))`), text);
  await choice("Notify me of");
  await Bun.sleep(200);
  for (let i = 0; i < 2; i++) await browser.press("ArrowDown");
  await browser.press("ArrowRight");
  await choice("Nothing");
  expect(await browser.value('document.body.innerText.includes("only the count")')).toBe(false);
  await shot("levels");
  await browser.press("End");
  await browser.press("Enter", "\r");
  await until(() => level() === "nothing");
  await browser.press("Escape");
});

test("where to be told with no screen open is one more option, once there is a linked service", async () => {
  const away = () => guri.attention.away.of("emilia");
  const has = (text) => until(() => browser.value(`[...document.querySelectorAll(".menu .item")].some((one) => one.checkVisibility() && one.innerText.includes("${text}"))`), text);
  guri.bridges.save({ links: [{ bridge: "pigeon", from: "7", name: "Emi", person: "emilia", channel: 1, to: "7", at: Date.now() }] });
  guri.onChange();
  await terminal.press(ESCAPE, "#terminal\r", LEFT);
  await terminal.press("\x0f");
  await terminal.sees("If I do not see it, tell me");
  await until(async () => { await terminal.press(DOWN); return terminal.chosen().includes("If I do not see it"); }, terminal.shown);
  await terminal.press("\r");
  await terminal.sees("✓ Nowhere");
  await terminal.press(DOWN, "\r");
  await until(() => away() === "pigeon");
  await terminal.press(ESCAPE, ESCAPE);

  await browser.write("#terminal");
  await browser.opens("#terminal");
  await browser.clickOn("#left .channel", "trip", "right");
  await has("If I do not see it, tell me");
  await Bun.sleep(200);
  for (let i = 0; i < 3; i++) await browser.press("ArrowDown");
  await browser.press("ArrowRight");
  await has("In pigeon");
  await shot("away");
  await browser.press("Home");
  await browser.press("Enter", "\r");
  await until(() => away() === undefined);
  await browser.press("Escape");
});

test("the terminal notifies of what is not in front, and a message cannot write a sequence in it", async () => {
  await browser.write("#terminal/trip");
  await terminal.press("#terminal\r", FOCUS);
  await until(() => guri.attention.isLooking("emilia", guri.channelId("terminal")));
  terminal.output = "";
  write("terminal", "@emilia here");
  await terminal.sees("@emilia here");
  guri.attention.setLevel("emilia", guri.channelId("sales"), "");
  write("sales", "not for her");
  write("sales", "@emilia\x1b]0;broken\x07 look");
  await until(() => terminal.output.includes("\x1b]777;notify;ana named you in #sales;@emilia look\x07"), () => JSON.stringify(terminal.output.slice(-900)));
  expect(terminal.output.match(/\x1b\]777/g)).toHaveLength(1);
  expect(terminal.output).not.toContain("\x1b]0;");
  await terminal.press(BLUR);
  write("terminal", "@emilia again");
  await until(() => terminal.output.includes("ana named you in #terminal;@emilia again"));
});

test("the browser notifies when the person allowed it, and a click goes to the channel", async () => {
  await browser.value(`window.told = []; window.Notification = class {
    static permission = "default";
    static requestPermission = async () => { this.permission = "granted"; };
    constructor(title, { body, tag }) { told.push(this); Object.assign(this, { title, body, tag }); }
    close() { this.closed = true; this.onclose?.(); }
  }; import("/plugins/wui/notify.js").then((all) => { window.notify = all; })`);
  const told = () => browser.value("told.map(({ title, body, closed }) => [title, body, Boolean(closed)])");
  await until(() => browser.value("Boolean(window.notify)"));
  write("sales", "@emilia first");
  await until(() => unseen("sales") >= 3);
  await Bun.sleep(200);
  expect([await told(), await browser.value("notify.notifyState()")]).toEqual([[], "ask"]);
  const allow = `[...document.querySelectorAll(".menu .item")].find((one) => one.innerText.includes("Allow notifications"))`;
  await browser.clickOn(".me", "");
  await until(() => browser.value(`Boolean(${allow})`), "the way to allow them");
  await Bun.sleep(200); // it is not moving anymore
  await browser.clickOn(".menu .item", "Allow notifications");
  await until(async () => await browser.value("notify.notifyState()") === "on", "they are allowed");
  await until(() => browser.value('!document.querySelector("ui-menu")'), "no menu");
  await browser.clickOn(".me", "");
  await until(() => browser.value('document.querySelector(".menu")?.innerText.includes("Log out")'), "the menu");
  expect(await browser.value(`Boolean(${allow})`)).toBe(false);
  await browser.press("Escape");
  write("sales", "@emilia <b>second</b>");
  await until(async () => (await told()).length);
  expect(await told()).toEqual([["ana named you in #sales", "@emilia <b>second</b>", false]]);
  await browser.value("told[0].onclick()");
  await browser.opens("#sales");
  await until(() => unseen("sales") === 0);
  write("terminal/trip", "@emilia third");
  await until(async () => (await told()).length === 2);
  await terminal.press("#terminal/trip\r", FOCUS);
  await until(async () => (await told())[1][2], "it goes away when it is read in the terminal");
  await browser.value('Notification.permission = "denied"');
  expect(await browser.value("notify.notifyState()")).toBe("blocked");
  await terminal.press(BLUR, "#sales\r");
});

test("a narrow terminal says at which side there is something new, and a folded status too", async () => {
  terminal.rows.clear();
  terminal.output = "";
  terminal.screen.terminal.resize(80, 24);
  await shows(/← ● +● →/);
  guri.editStatus("later", { collapsed: true });
  guri.editChannel(guri.channelId("terminal"), { status: "later" });
  write("terminal", "seven");
  await terminal.press(LEFT, LEFT);
  await shows(/▸ later +● 1/);
  await terminal.press(ESCAPE);
});

test("what a routine did is new in its tab", async () => {
  routinesOf(guri).create({ first: "2099-01-01T09:00", every: "1d", text: "check the mail" }, { person: "emilia", bot: "guri" });
  guri.create("routines/check-mail-1", "emilia");
  terminal.rows.clear();
  terminal.screen.terminal.resize(130, 24);
  await terminal.sees("Routines");
  guri.dispatch({ channel: guri.channelId("routines/check-mail-1"), author: "guri", content: { text: "no mail" } });
  await shows(/Routines ●/);
  await terminal.press(LEFT, LEFT, LEFT, "\x1b[C");
  await shows(/check-mail-1 +1 /);
  await terminal.press(ESCAPE);
});

test("nothing failed in the page", () => expect(browser.errors).toEqual([]));
