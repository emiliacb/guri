/** Search with its operators, in the terminal. */
import { afterAll, expect, test } from "bun:test";
import { createGateway } from "../setup.js";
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
  expect(seen()).toContain("from:@emilia  museums");
  expect([...rows.values()].some((row) => row.includes("\x1b[4mmuseums\x1b[24m"))).toBe(true);
  await press("\x15", "\x7f");
  await sees("Filters");
  expect(seen()).not.toContain("from:@emilia ");
});
