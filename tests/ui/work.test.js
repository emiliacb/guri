/** The work of the agents in the terminal, with the keys and with the mouse. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { addChats, createGateway, showsSince, until } from "../setup.js";
import { DOWN, ESCAPE, LEFT, RIGHT, UP, createTerminal } from "../terminal.js";

const guri = createGateway();
const terminal = createTerminal(guri);
const { chooses, click, press, seen, sees } = terminal;
const place = () => seen().split("\n").at(-1);
const goes = (name) => until(() => place().includes(name), () => `${name} in the input:\n${seen()}`);
const at = Date.now();
const prices = { id: 77, failed: false, text: "Which price do people see first?", questions: [
  { text: "Which price do people see first?", why: "It changes the order of the page.", many: false, options: [{ title: "Month", note: "What most pages do" }, { title: "Year" }] },
  { text: "Which plans go in?", many: true, options: [{ title: "Free" }, { title: "Team" }] },
] };
const chats = {};
let answers;

setDefaultTimeout(20_000);
beforeAll(async () => {
  guri.create("sales", "emilia");
  guri.saveAgent({ name: "helper", model: "mine", password: null, color: "#c2255c" });
  answers = addChats(guri, chats);
  await terminal.open();
});
afterAll(() => terminal.screen.kill());

/** Opens the chats, each one with its card in #sales. */
function work(all) {
  for (const [name, chat] of Object.entries(all)) {
    const path = `${chat.agent}/emilia/${name}`;
    chats[path] = { by: "guri", from: guri.channelId("sales"), step: "", since: at, waits: [], ...chat };
    const child = guri.channelId(path);
    guri.editChannel(child, { goal: `${name} is ready` });
  }
  guri.onChange();
}

test("the right sidebar says that nothing needs the person, and then has each chat in its part", async () => {
  await press("#sales\r");
  await sees("No chats with a goal yet");
  work({
    prices: { agent: "helper", state: "needs", needs: prices },
    header: { agent: "guri", state: "working", step: "Using bash", since: at - 65_000 },
    publish: { agent: "guri", state: "todo", step: "After header" },
    texts: { agent: "guri", state: "done", result: "four lines" },
    days: { agent: "guri", state: "archived" },
  });
  await sees("Needs attention");
  for (const text of ["Which price do pe", "Working now", "Using bash", "▾ To do", "▾ Done", "▾ Archived"]) await sees(text);
  await showsSince(at - 65_000, seen);
  expect(terminal.listed().join()).not.toContain("prices"); // they are not with the conversations
});

test("a tab leaves the chats of an agent, and the archived ones are opened, with the keys or with a click", async () => {
  await click("helper", { after: "All" });
  await until(() => !seen().includes("Using bash"));
  await press(RIGHT);
  await chooses("helper");
  await press(LEFT, LEFT);
  await sees("Using bash");
  await press(ESCAPE);
  await click("Archived");
  await sees("days");
  await click("Archived");
  await until(() => !seen().includes("days"));
});

test("a chat says its goal and where it was asked, and its questions are answered with the keys", async () => {
  await press(RIGHT, DOWN);
  await chooses("prices");
  await press("\r");
  await sees("Goal: prices is ready");
  await sees("1 of 2 · Which price do people see first?");
  await sees("It changes the order of the page.");
  await sees("Or answer in your own words");
  await press("2");
  await sees("2 of 2 · Which plans go in?");
  await press("1", DOWN, "\r");
  await sees("[x] Team");
  await press(DOWN, "\r");
  await until(() => answers.length === 1);
  expect(answers.pop()).toEqual({ id: 77, answers: ["Year", ["Free", "Team"]] });
  await until(() => !seen().includes("Which plans go in?"));
  await click("Asked in #sales");
  await goes("#sales");
});

test("they are answered with a click too, and with words", async () => {
  work({ prices: { agent: "helper", state: "needs", needs: { ...prices, id: 78 } } });
  await click("prices", { after: "Needs attention" });
  await click("Month", { after: "1 of 2" });
  await click("Back");
  await sees("✓ Month");
  await press("by week\r");
  await sees("2 of 2");
  await press("only the 1st\r");
  await until(() => answers.length === 1);
  expect(answers.pop()).toEqual({ id: 78, answers: ["by week", ["only the 1st"]] });
});

test("one that failed says it and how to go on, and one that is done says how to open it again", async () => {
  const text = "The page did not open";
  work({ prices: { agent: "helper", state: "needs", needs: { id: 79, failed: true, text, questions: [{ text, options: [{ title: "Try again" }, { title: "Archive and skip it" }] }] } } });
  await sees("1 Try again");
  await click("Try again", { after: "╭" });
  await until(() => answers.length === 1);
  expect(answers.pop()).toEqual({ id: 79, answers: ["Try again"] });
  work({ prices: { agent: "helper", state: "done", result: "it is out" } });
  await sees("Goal met: prices");
  work({ prices: { agent: "helper", state: "archived" } });
  await sees("Archived: prices");
  await sees("Write to open it again");
  await until(() => !seen().includes("Needs attention"));
});

test("one that waits for a time says it", async () => {
  work({ mail: { agent: "guri", state: "waiting", step: "Waiting until", until: new Date(2040, 0, 31, 9, 5).getTime() } });
  await sees("▾ Waiting");
  await click("Waiting");
  await until(() => /Waiting until 31 Jan/.test(seen()), () => seen());
  await click("Waiting");
});

test("the one that works is stopped or archived in its row", async () => {
  await click("header", { button: 2 });
  await sees("Stop it");
  await click("Archive it");
  await until(() => answers.length === 1);
  expect(answers.pop()).toEqual({ channel: guri.channelId("guri/emilia/header") });
});

test("the chats that were opened together are one line, and a click or the arrows open the list and go to one", async () => {
  for (const [name, state] of [["maps", "done"], ["words", "working"]]) {
    work({ [name]: { agent: "guri", state, result: "ready" } });
    guri.dispatch({ channel: guri.channelId("sales"), author: "guri", content: { text: "opened a chat", child: guri.channelId(`guri/emilia/${name}`) } });
  }
  await press("#sales\r");
  await click("maps, words ▾");
  await sees("maps, words ▴");
  await sees("maps ›  Goal met");
  await click("words ›");
  await goes("words");
  await press("#sales\r");
  await goes("#sales");
  await press(UP, UP, UP, LEFT);
  await sees("maps, words  ▾");
  await press("\r");
  await sees("maps, words  ▴");
  await press(DOWN);
  await chooses("maps");
  await press("\r");
  await goes("maps");
});
