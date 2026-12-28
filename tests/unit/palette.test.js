/** The colors of every screen out of two: whatever they are, all of it can be read and each depth is told from the next one. */
import { expect, test } from "bun:test";
import { DEPTHS, PRESETS, contrast, distance, paletteOf } from "../../src/palette.js";
import { shadeAt } from "../../src/shades.js";

const HARD = ["#ffffff", "#000000", "#808080", "#ffff00", "#ff0000", "#00ff00", "#0000ff", "#00ffff", "#ff00ff", "#7f8081", "#fffbe6", "#0a0500", "#8a5a00", "#d9b3ff"];
const around = Array.from({ length: 24 }, (_, i) => shadeAt([i / 24, [0.2, 0.5, 0.9][i % 3]]));
const some = [...HARD, ...around];
const pairs = [...PRESETS.map(({ colors }) => [colors.surfaces, colors.waits]), ...some.flatMap((one, i) => [[one, one], [one, some[(i * 7 + 3) % some.length]], [one, "#808080"], [one, "#ffff00"], [one, "#e0703f"]])];
const depths = Array.from({ length: DEPTHS }, (_, i) => i + 1);
const INKS = ["text", "read", "quiet", "faint", "link", "told", "good", "warn", "bad"];
const each = (check) => pairs.flatMap((pair) => Object.entries(paletteOf({ surfaces: pair[0], waits: pair[1] })).flatMap(([mode, all]) => check(all, mode).map((wrong) => `${pair} ${mode} ${wrong}`)));

test("every text can be read on every depth, also under the mouse, and on what waits", () => {
  expect(each((all) => [
    ...INKS.flatMap((ink) => depths.flatMap((depth) => [`s${depth}`, `hover${depth}`, `push${depth}`].map((on) => [ink, on]))),
    ["waitink", "wait"], ["waitink", "waitover"], ["on", "accent"], ["text", "tile"],
  ].filter(([ink, on]) => contrast(all[ink], all[on]) < 4.5).map(([ink, on]) => `${ink} on ${on}: ${contrast(all[ink], all[on]).toFixed(2)}`))).toEqual([]);
});

test("each depth is told from the next one, and what waits and the accent from all of them", () => {
  expect(each((all) => [
    ...depths.slice(1).map((depth) => [`s${depth}`, `s${depth - 1}`, 0.028]),
    ...depths.flatMap((depth) => [["wait", `s${depth}`, 0.055], ["accent", `s${depth}`, 0.08], [`line${depth}`, `s${depth}`, 0.03], [`strong${depth}`, `line${depth}`, 0.03], [`hover${depth}`, `s${depth}`, 0.012]]),
  ].filter(([one, other, least]) => distance(all[one], all[other]) < least).map(([one, other]) => `${one} and ${other}: ${distance(all[one], all[other]).toFixed(3)}`))).toEqual([]);
});

test("the nearer is the lighter, and a gray gives grays", () => {
  expect(each((all) => depths.slice(1).filter((depth) => contrast(all[`s${depth}`], "#000000") <= contrast(all[`s${depth - 1}`], "#000000")))).toEqual([]);
  for (const all of Object.values(paletteOf({ surfaces: "#808080", waits: "#808080" }))) for (const name of ["s1", "s4", "s7", "line3", "text", "wait", "accent"]) expect(new Set(all[name].match(/[0-9a-f]{2}/g)).size, name).toBe(1);
});

test("the presets are four pairs, and Brown is the first", () => {
  expect(PRESETS.map(({ name }) => name)).toEqual(["brown", "plum", "ink", "pine"]);
  expect(paletteOf()).toEqual(paletteOf(PRESETS[0].colors));
});
