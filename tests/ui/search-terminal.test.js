/** Search with its operators, in the terminal. */
import { afterAll, expect, test } from "bun:test";
import { createGateway, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const terminal = createTerminal(guri);
const { click, press, rows, seen, sees } = terminal;
afterAll(() => { terminal.screen.kill(); guri.close(); });

test("an operator becomes a piece, the words are underlined, and Backspace takes it away", async () => {
  guri.create("sales", "emilia");
  guri.dispatch({ channel: guri.channelId("sales"), author: "emilia", content: { text: "the museums of Lisbon" } });
  await terminal.open();
  await click("⌕ Search");
  await press("@from:@emilia ", "museums");
  await sees("of Lisbon");
  expect(seen()).toContain("from:@Emilia ×");
  expect([...rows.values()].some((row) => row.includes("\x1b[4mmuseums\x1b[24m"))).toBe(true);
  await press("\x15", "\x7f");
  await sees("from:  in:");
  expect(seen()).not.toContain("from:@Emilia ");
  await press("\x15", "fr", "\t", "@emi", "\t"); // Tab completes the name, and then the value
  await sees("from:@Emilia ×");
  await click("from:@Emilia ×"); // the mouse takes it away
  await until(() => !seen().includes("from:@Emilia ×"), "it is gone");
});

test("the button says Search, and what is not found says so and can be created", async () => {
  await press("\x1b");
  await until(() => !seen().includes("from:  in:"), "it is closed");
  await sees("⌕ Search");
  await click("⌕ Search");
  await press("zzz");
  await sees("No results");
  await sees("Create #zzz");
  await press("\x1b");
  await until(() => !seen().includes("Create #zzz"), "it is closed");
  await click("⌕ Search");
});

test("in a narrow terminal the pieces take as many rows as they need", async () => {
  await press("\x15", "from:@emilia has:link before:today after:2026-01-01 ");
  await sees("after:2026-01-01 ×");
  terminal.rows.clear();
  terminal.screen.terminal.resize(50, 24);
  await until(() => ["from:@Emilia ×", "has:link ×", "before:today ×", "after:2026-01-01 ×"].every((piece) => seen().includes(piece)), () => seen());
});
