/** What is new for a person, in the two screens at once. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";
import { ESCAPE, LEFT, createTerminal, plain } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri);
const terminal = createTerminal(guri);
const [FOCUS, BLUR] = ["\x1b[I", "\x1b[O"];
const unseen = (path) => guri.attention.unseen("emilia").get(guri.channelId(path)) ?? 0;
const write = (path, text) => guri.send(text, { channel: path, author: "ana" });
/** The rows of the terminal with their marks. */
const rows = () => [...terminal.rows].sort(([a], [b]) => a - b).map(([, row]) => plain(row));
const shows = (part) => until(() => rows().some((row) => part.test(row)), () => `${part} in:\n${rows().join("\n")}`);

beforeAll(async () => {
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

test("a narrow terminal says at which side there is something new, and a folded status too", async () => {
  terminal.rows.clear();
  terminal.output = "";
  terminal.screen.terminal.resize(80, 24);
  await shows(/← ● +● → /);
  guri.editStatus("later", { collapsed: true });
  guri.editChannel(guri.channelId("terminal"), { status: "later" });
  write("terminal", "seven");
  await terminal.press(LEFT, LEFT);
  await shows(/▸ later +● 1/);
  await terminal.press(ESCAPE);
});

test("what a routine did is new in its tab", async () => {
  guri.routines.create({ first: "2099-01-01T09:00", every: "1d", text: "check the mail" }, { person: "emilia", bot: "guri" });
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
