/** The keys that go from one part of the terminal to another, and that never lose what is being written. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { addTasks, createGateway, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const terminal = createTerminal(guri);
const { press, seen, sees } = terminal;
const place = () => seen().split("\n").at(-1);
const goes = (name, draft = "") => until(() => place().includes(`${name} `) && place().includes(draft), () => `${name} and ${draft} in the input:\n${seen()}`);
const [ALT_UP, ALT_DOWN, NEXT_THAT_WAITS, BEFORE_THAT_WAITS] = ["\x1b[1;3A", "\x1b[1;3B", "\x1b[1;4B", "\x1b[1;4A"];
const tasks = {};

setDefaultTimeout(20_000);
beforeAll(async () => {
  for (const path of ["sales", "terminal/rome"]) guri.create(path, "emilia");
  guri.join("terminal/rome", "ana");
  addTasks(guri, tasks);
  await terminal.open();
  await press("#sales\r");
  await goes("#sales");
});
afterAll(() => terminal.screen.kill());

/** A task of guri, with where it is. */
function work(name, task) {
  const path = `guri/emilia/${name}`;
  tasks[path] = { by: "guri", agent: "guri", from: guri.channelId("sales"), step: "", since: Date.now(), waits: [], result: "", ...task };
  guri.create(path, "emilia", "guri");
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
  await sees("Needs attention");
  await press(NEXT_THAT_WAITS);
  await goes("#terminal/rome", "a draft");
  await press(NEXT_THAT_WAITS);
  await goes("/prices", "a draft");
  await press(BEFORE_THAT_WAITS);
  await sees("nothing else waits for you");
  expect(place()).toContain("a draft");
});
