/** Answering one message in the terminal, with the keys and with the mouse. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createGateway, until } from "../setup.js";
import { ESCAPE, UP, createTerminal } from "../terminal.js";

const guri = createGateway();
const terminal = createTerminal(guri);
const { click, press, seen, sees } = terminal;
const PICK = "\x18";
const quoteOf = (text) => guri.find("m.content ->> '$.text' = ?", text)[0]?.content.quote;
const gone = (text) => until(() => !seen().includes(text), `no ${text}`);
let plan;

setDefaultTimeout(20_000);
beforeAll(async () => {
  const channel = guri.create("sales", "emilia");
  guri.join("sales", "ana");
  plan = guri.dispatch({ channel, author: "ana", content: { text: "the **plan** is\nready" } }).id;
  for (let i = 0; i < 30; i++) guri.dispatch({ channel, author: "ana", content: { text: `line ${i}` } });
  await terminal.open();
  await press("#sales\r");
  await sees("line 29");
});
afterAll(() => terminal.screen.kill());

test("the keys quote a message, and Escape or a Backspace takes the quote away", async () => {
  await press(PICK, UP);
  await sees("q quotes it");
  await press("q");
  await sees("▏ @ana line 28 ✕");
  await press(ESCAPE);
  await gone("▏ @ana");
  await press(PICK, "q");
  await sees("▏ @ana line 29 ✕");
  await press("\x7f");
  await gone("▏ @ana");
  await sees("#sales");
});

test("what is sent has the quote over it, and a click on it goes to the message", async () => {
  await press(PICK, ...Array(29).fill(UP), UP, "q");
  await sees("▏ @ana the plan is ready ✕");
  await press("when?\r");
  await gone("✕");
  await until(() => quoteOf("when?") === plan);
  await sees("▏ @ana the plan is ready");
  expect(seen()).not.toContain("line 1\n");
  await click("▏ @ana the plan is ready");
  await sees("line 1");
  await sees("Edit · Copy · Quote");
});

test("the mouse does the same", async () => {
  await click("line 2");
  await click("Quote");
  await sees("▏ @ana line 2 ✕");
  await click("✕");
  await gone("✕");
});

test("a thread is opened with its first answer, and then from the message", async () => {
  await press(PICK, "t");
  await sees("▏ Thread · @emilia when? ✕");
  await press("tomorrow\r");
  await sees("◧ #sales/tomorrow");
  await sees("▏ @emilia when?");
  expect(quoteOf("tomorrow")).toBe(guri.find("m.content ->> '$.text' = 'when?'")[0].id);
  await click("▏ @emilia when?");
  await sees("↳ 1 answer");
  await click("↳ 1 answer");
  await sees("◧ #sales/tomorrow");
  await press("#sales\r");
  await sees("↳ 1 answer");
  await press(PICK, "t");
  await sees("◧ #sales/tomorrow");
});
