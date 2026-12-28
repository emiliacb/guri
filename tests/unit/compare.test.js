/** What changed between two texts, and which of it the keys go to. */
import { expect, test } from "bun:test";
import { compared, foldedText, linesOf } from "../../src/compare.js";
import { createLog } from "../../src/log.js";

/** Each line with its sign, and the words that changed in brackets. */
const drawn = (before, after, opened = []) => {
  const changes = compared(before, after);
  return linesOf(changes, opened).flatMap(({ is, count, lines }) => lines ? lines.map((line) => ({ added: "+", removed: "-" }[is] ?? " ") + line.map(({ text, isChanged }) => isChanged ? `{${text}}` : text).join("")) : [foldedText(count)]);
};
const long = Array.from({ length: 20 }, (_, i) => `line ${i}`);

test("a line that changed is beside the one that it was, with its words marked", () => {
  expect(drawn("# Boats\n\nWe have ten big boats.\n\nThe end", "# Boats\n\nWe have twelve small boats.\n\nThe end")).toEqual([" # Boats", " ", "-We have {ten big} boats.", "+We have {twelve small} boats.", " ", " The end"]);
  expect(drawn("| Ana | Tom |\n| Rio | Lucy |", "| Ana | Tomas |\n| Rio | Lucy |\n| Sol | Emi |")).toEqual(["-| Ana | {Tom} |", "+| Ana | {Tomas} |", " | Rio | Lucy |", "+| Sol | Emi |"]);
  expect(drawn("one\nwe sail at noon today\nother", "one\nnew words\nwe sail at six today\nother")).toEqual([" one", "+new words", "-we sail at {noon} today", "+we sail at {six} today", " other"]);
  expect(drawn("nothing in common", "other thing")).toEqual(["-nothing in common", "+other thing"]);
});

test("a letter that is written with more than one code is never cut", () => {
  expect(drawn("a boat 👩‍👩‍👧 and a small ñandú here", "a boat 👩‍👩‍👦 and a small ñandu here")).toEqual(["-a boat {👩‍👩‍👧} and a small {ñandú} here", "+a boat {👩‍👩‍👦} and a small {ñandu} here"]);
});

test("the parts go through all the lines of both texts, and a text with nothing has none", () => {
  expect(compared("", "one\r\ntwo")).toEqual({ before: "", after: "one\ntwo", parts: [{ is: "added", count: 2, words: [[], []] }] });
  expect(compared("", "").parts).toEqual([]);
  expect(compared(long.join("\n"), long.toSpliced(10, 1, "other words").join("\n")).parts.map(({ is, count }) => [is, count])).toEqual([["folded", 7], ["same", 3], ["removed", 1], ["added", 1], ["same", 3], ["folded", 6]]);
  expect(drawn(long.join("\n"), `${long.join("\n")}\nmore`)).toEqual(["17 lines with no changes", " line 17", " line 18", " line 19", "+more"]);
  expect(drawn(long.join("\n"), `${long.join("\n")}\nmore`, [0])).toHaveLength(21);
  for (let i = 0; i < 200; i++) {
    const [before, after] = [i, i * 7 + 3].map((seed) => Array.from({ length: seed % 9 }, (_, line) => ["a b c", "a b d", "", "x", "x y"][(seed * (line + 3) + line * line) % 5]).join("\n"));
    const { parts } = compared(before, after);
    const countIn = (other) => parts.reduce((sum, { is, count }) => sum + (is === other ? 0 : count), 0);
    expect([countIn("added"), countIn("removed")]).toEqual([before, after].map((text) => text ? text.split("\n").length : 0));
  }
});

test("two long texts with nothing in common do not make anybody wait", () => {
  const start = performance.now();
  const texts = ["a", "b"].map((letter) => Array.from({ length: 20_000 }, (_, i) => `${letter}${i} some words`).join("\n"));
  expect(compared(...texts).parts.map(({ is, count }) => [is, count])).toEqual([["removed", 20_000], ["added", 20_000]]);
  expect(performance.now() - start).toBeLessThan(1_000);
});

test("the keys go to each change and to what is folded, and open it", () => {
  let chosen;
  const restored = [];
  const log = createLog({ comparesTexts: true, changes: { of: () => ({ log: [{ at: 1, by: "ana", was: { text: long.join("\n") } }] }) }, choose: (id) => { chosen = id; } });
  const place = { restore: (text) => restored.push(text) };
  const view = () => log.shown(place, long.toSpliced(10, 1, "other").join("\n"));
  const stops = () => log.stops(view(), place.restore);
  const run = (id, key) => stops().find((one) => one.id === id).does.find((one) => !key || one.key === key).run();
  expect(stops().map(({ id }) => id)).toEqual([0]);
  run(0);
  expect(stops().map(({ id }) => id)).toEqual([0, "part 0 0", "part 0 2", "part 0 5"]);
  run("part 0 2");
  expect(chosen).toBe("part 0 5");
  run("part 0 5");
  expect([chosen, stops().map(({ id }) => id), view().rows[0].changes.opened]).toEqual(["part 0 0", [0, "part 0 0", "part 0 2"], [5]]);
  run("part 0 2", "r");
  expect(restored).toEqual([long.join("\n")]);
  log.clear();
  expect(stops()).toHaveLength(1);
});
