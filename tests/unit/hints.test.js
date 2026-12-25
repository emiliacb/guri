import { expect, test } from "bun:test";
import { textOf } from "../../plugins/tui/hits.js";
import { createShortcuts, hint } from "../../src/keys.js";
import "../../src/plugins.js"; // guri/ui, for the plugin

const { hintsRow } = await import("../../plugins/tui/hints.js");

const pressed = [];
const on = { press: (key) => pressed.push(key), help: () => pressed.push("help"), written: false };
const text = (hints, width, more) => Bun.stripANSI(textOf(hintsRow(hints, width, { ...on, ...more })));
const ways = ["a", "b", "c", "d", "e"].map((key) => ({ text: `${key} one`, key }));

test("the line says the part, at most four keys that fit whole, and always how to see all of them", () => {
  expect(text({ part: "Work", ways }, 100)).toBe("Work · a one · b one · c one · d one · ? all the keys");
  expect(text({ part: "Work", ways }, 35)).toBe("Work · a one · ? all the keys");
  expect(text({ part: "Work", info: "a goal that is very long", ways: [] }, 40)).toMatch(/^Work · a go.*… · \? all the keys$/);
  expect(text({ part: "Work", ways: [] }, 60, { written: true })).toBe("Work · all the keys");
});

test("a key is said as it is pressed, and only one that is alone can be clicked", () => {
  expect(hint("up down", "choose")).toEqual({ text: "↑ ↓ choose" });
  expect(hint("space", "stays")).toEqual({ text: "Space stays", key: " " });
  expect(createShortcuts({ mine: () => ({}), terminal: true }).hintsOf("Text", "enter", "options")).toEqual([{ text: "Enter sends", key: "enter" }, { text: "Ctrl+O options", key: "ctrl+o" }]);
});
