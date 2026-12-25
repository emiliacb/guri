import { expect, test } from "bun:test";
import { KEYS, listOf, textOf } from "../../src/keys.js";

test("a shortcut has a name and some keys that no other one has", () => {
  const all = Object.values(KEYS).flat().filter(({ name }) => name);
  for (const what of ["name", "keys"]) expect(new Set(all.map((one) => one[what])).size).toBe(all.length);
});

test("the list goes by parts, says what is written, and does the shortcut that is chosen", () => {
  const did = [];
  const list = (text, terminal) => listOf(text, { terminal, press: (key) => did.push(key) });
  expect(list("conversation", true).map(({ title }) => title)).toEqual(["Anywhere", "Alt+↑ or Ctrl+P", "Alt+↓ or Ctrl+N"]);
  expect(list("conversation").map(({ title }) => title)).toEqual(["Anywhere", "Alt+↑", "Alt+↓"]);
  expect(list("nothing like this")).toEqual([]);
  list("searches")[1].run();
  list("sends")[1].run(); // it is not a shortcut
  list("renames", true)[1].run(); // there is no row to rename
  expect(did).toEqual(["ctrl+k"]);
  expect(["alt+shift+up", "up down", "?", "enter"].map(textOf)).toEqual(["Alt+Shift+↑", "↑ ↓", "?", "Enter"]);
});
