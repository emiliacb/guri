/** In the terminal: the column with the places around what is open. */
import { expect, setDefaultTimeout, test } from "bun:test";
import { createGateway, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

setDefaultTimeout(30_000);
test("the sign of the column is at the corner of the text, and its line goes with the mouse and is remembered", async () => {
  const guri = createGateway();
  guri.create("sales", "emilia"); // what open() waits for
  for (const [name, text] of [["lisbon trip", "We leave on Friday.\n\n# Flights\n\nEarly.\n\n# Hotels\n\nNear the river."], ["recipes", "Bread."]]) await guri.call("POST /wiki/pages", { name, text }, { person: "emilia" });
  const terminal = createTerminal(guri);
  const lines = () => [...terminal.seen().split("\n")[10].matchAll(/│/g)].map(({ index }) => index + 1);
  const are = (...wanted) => until(() => lines().slice(0, wanted.length).join() === wanted.join(), () => `lines in ${wanted}, and not in ${lines()}\n${terminal.seen()}`);
  const at = (words) => { const rows = terminal.seen().split("\n"); const y = rows.findIndex((row) => row.includes(words)); return `${rows[y].indexOf(words) + 1};${y + 1}`; };
  const tap = async (words) => { await until(() => terminal.seen().includes(words), terminal.seen); const where = at(words); await terminal.press(`\x1b[<0;${where}M`, `\x1b[<0;${where}m`); };
  const pull = (from, to) => terminal.press(`\x1b[<0;${from};11M`, `\x1b[<32;${to};11M`, `\x1b[<0;${to};11m`);
  await terminal.open();
  await tap("Wiki");
  await tap("Recipes");
  await until(() => terminal.seen().includes("Bread."), terminal.seen);
  await are(24, 52);
  expect(terminal.seen()).not.toContain("≡ Wiki");
  await pull(52, 60);
  await are(24, 60);
  expect(Number(at("◫").split(";")[0])).toBeGreaterThan(60);
  await tap("◫");
  await until(() => !lines().includes(60), terminal.seen);
  await tap("◫");
  await are(24, 60);
  terminal.screen.kill();
  await terminal.screen.exited;
  terminal.output = "";
  terminal.rows.clear();
  await terminal.open();
  await tap("Wiki");
  await tap("Recipes");
  await are(24, 60);
  terminal.screen.kill();
  guri.close();
});
