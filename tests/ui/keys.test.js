/** The keys that go from one part of the terminal to another, and that never lose what is being written. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { addChats, createGateway, until } from "../setup.js";
import { DOWN, ESCAPE, LEFT, createTerminal } from "../terminal.js";

const guri = createGateway();
const terminal = createTerminal(guri);
const { chooses, click, press, seen, sees } = terminal;
const place = () => seen().split("\n").at(-1);
const goes = (name, draft = "") => until(() => place().includes(`${name} `) && place().includes(draft), () => `${name} and ${draft} in the input:\n${seen()}`);
const listed = () => seen().split("╭")[1] ?? "";
const [ALT_UP, ALT_DOWN, NEXT_THAT_WAITS, BEFORE_THAT_WAITS] = ["\x1b[1;3A", "\x1b[1;3B", "\x1b[1;4B", "\x1b[1;4A"];
const chats = {};

setDefaultTimeout(20_000);
beforeAll(async () => {
  for (const path of ["sales", "terminal/rome"]) guri.create(path, "emilia");
  guri.join("terminal/rome", "ana");
  addChats(guri, chats);
  await terminal.open();
  await press("#sales\r");
  await goes("#sales");
});
afterAll(() => terminal.screen.kill());

/** A chat of guri, with where it is. */
function work(name, chat) {
  const path = `guri/emilia/${name}`;
  chats[path] = { by: "guri", agent: "guri", from: guri.channelId("sales"), step: "", since: Date.now(), waits: [], result: "", ...chat };
  guri.channelId(path);
  guri.onChange();
}

test("Alt with an arrow goes to the conversation above or below with what is being written, and so do Ctrl+P and Ctrl+N", async () => {
  await press("a draft", ALT_DOWN);
  await goes("#terminal", "a draft");
  await press("\x1b\x1b[B"); // what some terminals send
  await goes("#terminal/rome", "a draft");
  await press("\x10");
  await goes("#terminal", "a draft");
  await press(ALT_UP);
  await goes("#sales", "a draft");
  await press("\x0e");
  await goes("#terminal", "a draft");
});

test("with Shift it goes only to what waits for the person, also in the other sidebar", async () => {
  await press(NEXT_THAT_WAITS);
  await sees("nothing else waits for you");
  work("prices", { state: "needs", needs: { id: 77, failed: false, text: "Which one?", questions: [] } });
  guri.send("hello", { channel: "terminal/rome", author: "ana" });
  await sees("Which one?");
  await press(NEXT_THAT_WAITS);
  await goes("#terminal/rome", "a draft");
  await press(NEXT_THAT_WAITS);
  await goes("/prices", "a draft");
  await press(BEFORE_THAT_WAITS);
  await sees("nothing else waits for you");
  expect(place()).toContain("a draft");
});

test("Ctrl+K searches from any part, and what needs the person goes first, and then what works", async () => {
  work("header", { state: "working", step: "Using bash" });
  await press("\x05\x15", "#sales\r");
  await goes("#sales");
  await press("another draft");
  const searches = async () => {
    await press("\x0b");
    await chooses("@Guri/prices");
  };
  await searches();
  await sees("Enter goes");
  expect(seen()).toMatch(/prices +Needs attention[^\n]*\n[^\n]*header +Working now/);
  await press("sal", "\x0b"); // it starts again
  await chooses("@Guri/prices");
  await press("\r");
  await goes("/prices", "another draft");
  await press("\x05\x15", LEFT);
  await press("\x0b");
  await chooses("@Guri/header"); // the other one is open
  await press(ESCAPE, "\x14");
  await sees("How others see you here");
  await press("\x0b");
  await chooses("@Guri/header");
  await press(ESCAPE);
  await click("Board");
  await sees("Blocked");
  await press("\x0b");
  await sees("channel or @agent");
  await press("sales\r");
  await goes("#sales");
});

test("? shows all the keys by parts from any of them, and what is written leaves the ones that say it", async () => {
  await press("\x05\x15", "?");
  await chooses("Ctrl+K");
  expect(listed()).toMatch(/Anywhere[^\n]*\n[^\n]*Ctrl\+K +searches/);
  await press("sidebar");
  await until(() => !listed().includes("Ctrl+K"));
  await sees("shows or hides the left sidebar");
  await press("\r"); // it does it
  await until(() => !seen().includes("Direct messages"));
  await press("\x02");
  await sees("Direct messages");
  await press(LEFT, "?");
  await click("Ctrl+K");
  await sees("Enter goes");
  await chooses("@Guri/prices");
  await press(ESCAPE, "why?");
  await goes("#sales", "why?");
  expect(listed()).toBe("");
  await press("\x05\x15");
});

test("Tab goes through the parts and Escape goes back to the text, which keeps what was written", async () => {
  const [TAB, BACK] = ["\t", "\x1b[Z"];
  await press("#sales\r");
  await goes("#sales");
  await press(TAB);
  await chooses("#sales");
  await press(TAB);
  await chooses("All");
  await press(BACK, BACK, "mine", TAB, BACK);
  await goes("#sales", "mine");
  await press("\x05\x15");
  await guri.call("POST /wiki/pages", { name: "notes", text: "one" }, { person: "emilia" });
  await press("#wiki/notes\r");
  await sees("Enter edits"); // it has no text to go back to
  await press(TAB);
  await chooses("All");
  await press(TAB);
  await sees("Wiki · Enter opens");
  await press(TAB, TAB); // over the column
  await sees("Enter edits");
  await press("#sales\r", "it is mine");
  await goes("#sales", "it is mine");
  await click("Board");
  await press(BACK);
  await chooses("Board");
  await press(TAB);
  await chooses("header"); // the board has no text, and the other sidebar is before it
  await press("\x0f", LEFT, ESCAPE);
  await press(ESCAPE);
  await goes("#sales", "it is mine");
  await press("\x05\x15");
});

test("Escape goes back to the text from any part, and what was written stays", async () => {
  guri.dispatch({ channel: guri.channelId("sales"), author: "ana", content: { text: "to choose" } });
  await sees("to choose");
  await press("mine");
  for (const open of [() => press("\x0b"), () => press("\x0b", "sales"), () => press("\x0f"), () => press("\x18"), () => press("\x14"), () => click("Board"), () => click("Routines"), () => click("+", { after: "Direct messages" })]) {
    await open();
    await until(() => !seen().split("\n").at(-1).includes("mine") || seen().includes("Escape") || seen().includes("esc"), seen);
    await press(ESCAPE, ESCAPE);
    await until(() => seen().split("\n").at(-1).includes("mine"), seen);
  }
  await press("\x05\x15");
});

test("a shortcut is changed in the settings with the combination that is pressed, and works at once", async () => {
  await press("/settings shortcuts\r");
  await until(async () => { await press(DOWN); return terminal.chosen().includes("Searches"); });
  await press("\r");
  await sees("Press the new combination. Now it is Ctrl+K");
  await press("\x02");
  await sees("of the one that shows or hides the left sidebar");
  await press("\x19");
  await until(() => terminal.chosen().includes("Ctrl+Y"));
  await press(ESCAPE, ESCAPE);
  await sees("Ctrl+Y searches");
  await press("\x0b"); // the one before does nothing
  await Bun.sleep(300);
  expect(seen()).not.toContain("Enter goes");
  await press(LEFT);
  await sees("Channels · ");
  await press("\x0b"); // and a sidebar keeps the keys
  await Bun.sleep(300);
  expect(seen()).toContain("Channels · ");
  await press(ESCAPE);
  await press("\x19");
  await sees("Enter goes");
  await press(ESCAPE, "/settings shortcuts\r");
  await click("Searches");
  await click("Backspace goes back");
  await until(() => terminal.chosen().includes("Ctrl+K"));
  await press(ESCAPE, ESCAPE);
  await sees("Ctrl+K searches");
});
