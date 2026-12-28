/**
 * The colors that somebody can choose besides the usual ones: all the hues from left to right, each one lighter at the top and darker at the
 * bottom. None is so light or so dark that a name in it could not be read. A place is [across, down], from 0 to 1. The browser loads this file too.
 */
const SATURATION = 0.7;
const [LIGHTEST, DARKEST] = [0.75, 0.25];
export const STEPS = [72, 25]; // each color that is seen is drawn once and kept, so there are not too many

const between = (n) => Math.max(0, Math.min(1, n));
/** The closest place that has a color of its own. Both ends have the same red, so its color does not say in which one it was. */
export const snapped = (place) => place.map((at, i) => Math.round(between(at) * STEPS[i]) / STEPS[i]);

/** @returns {string} like #0b7285 */
export function shadeAt(place) {
  const [across, down] = snapped(place);
  const light = LIGHTEST - down * (LIGHTEST - DARKEST);
  const spread = SATURATION * Math.min(light, 1 - light);
  const channel = (from) => {
    const at = (from + across * 12) % 12;
    return light - spread * Math.max(-1, Math.min(at - 3, 9 - at, 1));
  };
  return `#${[0, 8, 4].map((from) => Math.round(channel(from) * 255).toString(16).padStart(2, "0")).join("")}`;
}

/** The closest place of a color, also of one that is not here. */
export function placeOf(color) {
  const [red, green, blue] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16) / 255);
  const [most, least] = [Math.max(red, green, blue), Math.min(red, green, blue)];
  const wide = most - least;
  const sixth = !wide ? 0 : most === red ? ((green - blue) / wide + 6) % 6 : most === green ? (blue - red) / wide + 2 : (red - green) / wide + 4;
  return snapped([sixth / 6, (LIGHTEST - (most + least) / 2) / (LIGHTEST - DARKEST)]);
}

/** The place one step to where an arrow goes. */
export function stepIn([across, down], arrow) {
  const [x, y] = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[arrow];
  return snapped([across + x / STEPS[0], down + y / STEPS[1]]);
}

/** What draws all of them: `hues` from left to right, and over them this much white at the top and black at the bottom, with none of both in the middle. */
export const HUES = Array.from({ length: 7 }, (_, i) => shadeAt([i / 6, 0.5]));
export const VEIL = 0.5;
