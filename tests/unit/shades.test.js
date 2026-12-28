/** The colors that a person can choose besides the usual ones. */
import { expect, test } from "bun:test";
import { HUES, STEPS, placeOf, shadeAt, snapped, stepIn } from "../../src/shades.js";

test("each place has its color, and the color says the place", () => {
  expect([shadeAt([0, 0.5]), shadeAt([1, 0.5]), shadeAt([210 / 360, 0.7])]).toEqual(["#d42525", "#d42525", Bun.color("hsl(210 70% 39%)", "hex")]);
  for (let across = 0; across < STEPS[0]; across++) for (let down = 0; down <= STEPS[1]; down++) {
    const color = shadeAt([across / STEPS[0], down / STEPS[1]]);
    expect(color).toMatch(/^#[0-9a-f]{6}$/);
    expect(shadeAt(placeOf(color))).toBe(color);
  }
  expect([placeOf("#ffffff"), placeOf("#000000")]).toEqual([[0, 0], [0, 1]]);
  expect(HUES).toHaveLength(7);
});

test("an arrow goes one step and stays inside, and so does the mouse", () => {
  expect(stepIn([0, 0], "right")).toEqual([1 / STEPS[0], 0]);
  expect([stepIn([0, 0], "left"), stepIn([1, 1], "down")]).toEqual([[0, 0], [1, 1]]);
  expect([snapped([-3, 9]), snapped([1.2, 0.5])[0]]).toEqual([[0, 1], 1]);
});
