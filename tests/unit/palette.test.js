/** The colors of every screen out of three: whatever they are, all of it can be read and each depth is told from the next one. */
import { expect, test } from "bun:test";
import { DEPTHS, PRESETS, colorsIn, contrast, distance, inksOf, paletteOf, tryColors } from "../../src/palette.js";
import { shadeAt } from "../../src/shades.js";

const HARD = ["#ffffff", "#000000", "#808080", "#ffff00", "#ff0000", "#00ff00", "#0000ff", "#00ffff", "#ff00ff", "#7f8081", "#fffbe6", "#0a0500", "#8a5a00", "#d9b3ff"];
const around = Array.from({ length: 24 }, (_, i) => shadeAt([i / 24, [0.2, 0.5, 0.9][i % 3]]));
const some = [...HARD, ...around];
const all = [
  ...PRESETS.map(({ colors }) => Object.values(colors)),
  ...some.flatMap((one, i) => [[one, one, one], [one, some[(i * 7 + 3) % some.length], some[(i * 5 + 1) % some.length]], [one, "#808080", "#ffff00"], ["#ffffff", one, "#808080"], [one, some[(i + 12) % some.length], one], [one, one, "#e0703f"]]),
];
const depths = Array.from({ length: DEPTHS }, (_, i) => i + 1);
const INKS = ["text", "read", "quiet", "faint", "link", "told", "good", "warn", "bad"];
const each = (check) => all.flatMap(([start, end, accent]) => Object.entries(paletteOf({ start, end, accent })).flatMap(([mode, made]) => check(made).map((wrong) => `${start} ${end} ${accent} ${mode} ${wrong}`)));

test("every text can be read on every depth, also under the mouse, and on what waits", () => {
  expect(each((made) => [
    ...INKS.flatMap((ink) => depths.flatMap((depth) => [`s${depth}`, `hover${depth}`, `push${depth}`].map((on) => [ink, on]))),
    ["waitink", "wait"], ["waitink", "waitover"], ["on", "accent"], ["text", "tile"],
  ].filter(([ink, on]) => contrast(made[ink], made[on]) < 4.5).map(([ink, on]) => `${ink} on ${on}: ${contrast(made[ink], made[on]).toFixed(2)}`))).toEqual([]);
});

test("each depth is told from the next one, and what waits and the accent from all of them", () => {
  expect(each((made) => [
    ...depths.slice(1).map((depth) => [`s${depth}`, `s${depth - 1}`, 0.028]),
    ...depths.flatMap((depth) => [["wait", `s${depth}`, 0.055], ["accent", `s${depth}`, 0.08], [`line${depth}`, `s${depth}`, 0.03], [`strong${depth}`, `line${depth}`, 0.03], [`hover${depth}`, `s${depth}`, 0.012]]),
  ].filter(([one, other, least]) => distance(made[one], made[other]) < least).map(([one, other]) => `${one} and ${other}: ${distance(made[one], made[other]).toFixed(3)}`))).toEqual([]);
});

test("what a terminal writes can be read as well over black as over white", () => {
  expect(all.flatMap(([start, end, accent]) => Object.entries(inksOf({ start, end, accent })).filter(([, ink]) => ["#000000", "#ffffff"].some((back) => contrast(ink, back) < 4.5)).map(([name, ink]) => `${start} ${end} ${accent} ${name} ${ink}`))).toEqual([]);
});

test("the nearer is the lighter, and a gray gives grays", () => {
  expect(each((made) => depths.slice(1).filter((depth) => contrast(made[`s${depth}`], "#000000") <= contrast(made[`s${depth - 1}`], "#000000")))).toEqual([]);
  for (const made of Object.values(paletteOf({ start: "#808080", end: "#808080", accent: "#808080" }))) for (const name of ["s1", "s4", "s7", "line3", "text", "wait", "accent"]) expect(new Set(made[name].match(/[0-9a-f]{2}/g)).size, name).toBe(1);
});

test("what is behind has the hue of the start, what is in front the one of the end, and the middle none of another side", () => {
  const { dark } = paletteOf({ start: "#0000ff", end: "#00ff00", accent: "#ffff00" });
  const parts = (color) => color.match(/[0-9a-f]{2}/g).map((part) => parseInt(part, 16));
  const [[red, green, blue], [r, g, b]] = [parts(dark.s1), parts(dark.s7)];
  expect([blue > red && blue > green, g > r && g > b]).toEqual([true, true]);
  for (const depth of depths) expect(Math.max(...parts(dark[`s${depth}`]))).not.toBe(parts(dark[`s${depth}`])[0]); // no red between blue and green
});

test("what another screen saves is seen while a color is tried, until that one is saved too", () => {
  const person = {};
  const [here, there] = [1, 2].map(() => ({ me: () => person, onChange() {}, tried: undefined }));
  tryColors(here, { start: "#0000ff" });
  expect([colorsIn(here), colorsIn(there)]).toEqual([{ ...PRESETS[0].colors, start: "#0000ff" }, undefined]);
  person.colors = PRESETS[1].colors;
  tryColors(here, { end: "#00ff00" });
  expect([colorsIn(here), colorsIn(there)]).toEqual([{ start: "#0000ff", end: "#00ff00", accent: PRESETS[1].colors.accent }, PRESETS[1].colors]);
  person.colors = colorsIn(here);
  expect(colorsIn(here)).toBe(person.colors);
  person.colors = PRESETS[2].colors;
  expect(colorsIn(here)).toBe(PRESETS[2].colors);
});

test("the presets are four, and Brown is the first", () => {
  expect(PRESETS.map(({ name }) => name)).toEqual(["brown", "plum", "ink", "pine"]);
  expect(paletteOf()).toEqual(paletteOf(PRESETS[0].colors));
});
