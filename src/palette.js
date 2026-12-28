/**
 * All the colors of every screen, out of three that a person chooses: the two ends of the gradient of the surfaces, and the accent, of what waits for them.
 *
 * How near a thing is to the person is its depth, from 1, the frame behind all, to 7, what floats. A nearer one is lighter, by day and by
 * night, and its hue goes from the start of the gradient to its end. The saturation stays low in all the depths, so only the accent goes over it.
 * Of a color that was chosen only its hue stays, and its saturation if it is less: how light each thing is comes from here, or a text could not be
 * read on it. The browser loads this file too.
 */
export const PRESETS = [
  { name: "brown", title: "Brown", colors: { start: "#8c523a", end: "#8d6038", accent: "#ee8355" } },
  { name: "plum", title: "Plum", colors: { start: "#6f5a9a", end: "#96527a", accent: "#f3796b" } },
  { name: "ink", title: "Ink", colors: { start: "#4a659c", end: "#25758b", accent: "#f2ab3f" } },
  { name: "pine", title: "Pine", colors: { start: "#0f7a7a", end: "#3f7a58", accent: "#f39c63" } },
];
/** The three, as a person reads them. */
export const PARTS = [{ name: "start", title: "Gradient, start" }, { name: "end", title: "Gradient, end" }, { name: "accent", title: "Accent" }];
export const DEPTHS = 7;

const APART = 0.06; // between what waits and every depth, in OKLab. Two depths next to each other are at half of it
const FULL = 0.07; // the saturation of a chosen color from which it counts as a whole one
const [GOOD, WARN, BAD] = [150, 82, 25]; // hues

const MODES = {
  light: {
    depths: [0.78, 0.834, 0.869, 0.903, 0.935, 0.966, 0.998], calm: 0.026, near: -1,
    inks: { text: [0.25, 0.045], read: [0.33, 0.045], quiet: [0.385, 0.045], faint: [0.4, 0.045], link: [0.15, 0.04] },
    accent: [0.62, 0.165], wait: [0.85, 0.09], strong: 0.7, told: [0.385, 0.115], status: [0.38, 0.1], tile: [0.83, 0.045], shades: [0.1, 0.22], rim: 0.75,
  },
  dark: {
    depths: [0.17, 0.222, 0.264, 0.307, 0.35, 0.393, 0.436], calm: 0.046, near: 1,
    inks: { text: [0.965, 0.012], read: [0.9, 0.02], quiet: [0.85, 0.028], faint: [0.845, 0.028], link: [1, 0] },
    accent: [0.72, 0.15], wait: [0.745, 0.125], strong: 0.745, told: [0.88, 0.085], status: [0.86, 0.1], tile: [0.49, 0.062], shades: [0.22, 0.42], rim: 0.09,
  },
};

const RADIANS = Math.PI / 180;
/** From OKLCH to the red, green and blue of a screen, before their curve. */
function linear([light, spread, hue]) {
  const [a, b] = [spread * Math.cos(hue * RADIANS), spread * Math.sin(hue * RADIANS)];
  const [l, m, s] = [light + 0.3963377774 * a + 0.2158037573 * b, light - 0.1055613458 * a - 0.0638541728 * b, light - 0.0894841775 * a - 1.291485548 * b].map((one) => one ** 3);
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
const linearOf = (color) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16) / 255).map((one) => one <= 0.04045 ? one / 12.92 : ((one + 0.055) / 1.055) ** 2.4);

/** A color in OKLab, where the distance between two is how different they look. */
function labOf(color) {
  const [r, g, b] = linearOf(color);
  const [l, m, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
export const distance = (one, other) => Math.hypot(...labOf(one).map((at, i) => at - labOf(other)[i]));

/** How much a text of one color is told from another, as WCAG counts it: 4.5 is what a small one needs. */
export function contrast(one, other) {
  const [most, least] = [one, other].map((color) => linearOf(color).reduce((sum, part, i) => sum + part * [0.2126, 0.7152, 0.0722][i], 0)).sort((a, b) => b - a);
  return (most + 0.05) / (least + 0.05);
}

/** The color of a screen with that lightness and hue, and as much of the saturation as fits in one. */
function colorAt(light, spread, hue) {
  let parts = linear([light, spread, hue]);
  for (let less = spread; less > 0 && parts.some((one) => one < -0.0005 || one > 1.0005); parts = linear([light, less, hue])) less = Math.max(0, less - 0.001);
  return `#${parts.map((one) => {
    const part = Math.max(0, Math.min(1, one));
    return Math.round((part <= 0.0031308 ? 12.92 * part : 1.055 * part ** (1 / 2.4) - 0.055) * 255).toString(16).padStart(2, "0");
  }).join("")}`;
}
const clear = (color, opacity) => color + Math.round(opacity * 255).toString(16).padStart(2, "0");

/** The hue of a color, and how much of it there is, from 0 to 1: a gray has none. */
function hueOf(color) {
  const [, a, b] = labOf(color);
  const spread = Math.hypot(a, b);
  return { hue: (Math.atan2(b, a) / RADIANS + 360) % 360, much: spread < 0.004 ? 0 : Math.min(1, spread / FULL) };
}

/** Yellow is only yellow when it is light, and red when it is less. */
const lit = (hue) => 0.08 * Math.max(0, Math.cos((hue - 95) * RADIANS));

function modeOf(mode, { start, end, waiting }) {
  const { depths, calm, near, inks, accent, wait, strong, told, status, tile, shades, rim } = mode;
  /** What is between the two ends goes by the straight line, so it never has a hue that is in neither of their sides. */
  const between = (part) => {
    const [a, b] = [Math.cos, Math.sin].map((of) => start.much * of(start.hue * RADIANS) * (1 - part) + end.much * of(end.hue * RADIANS) * part);
    return { hue: Math.atan2(b, a) / RADIANS, much: Math.hypot(a, b) };
  };
  const surface = between(0.5);
  /** A depth from 0 to 6, also between two of them, and `by` how much it goes away from there. */
  const at = (depth, by = 0) => {
    const first = Math.min(DEPTHS - 2, Math.floor(depth));
    const { hue, much } = between(depth / (DEPTHS - 1));
    return colorAt(depths[first] + (depths[first + 1] - depths[first]) * (depth - first) + near * by, (calm + (by && near < 0 ? 0.012 : 0)) * much, hue);
  };
  const all = depths.map((_, depth) => at(depth));
  const ink = ([light, spread]) => colorAt(light, spread * surface.much, surface.hue);
  const hot = (light, spread, hue = waiting.hue) => colorAt(light, spread * waiting.much, hue);
  const isApart = (color) => all.every((one) => distance(color, one) >= APART);
  const filled = (light) => hot(light, wait[1] + (accent[1] - wait[1]) * (soft - light) / Math.max(0.01, soft - strong));
  const soft = wait[0] + (near > 0 ? lit(waiting.hue) : 0.5 * lit(waiting.hue));
  let base = soft;
  while (base > strong && !isApart(filled(base))) base -= 0.01; // one like the surfaces, or a gray, is told from them by being darker
  const strongest = hot(accent[0] + lit(waiting.hue), accent[1]);
  const dim = colorAt(near > 0 ? 0 : 0.2, 0.06 * surface.much, surface.hue);
  return {
    ...Object.fromEntries(all.flatMap((color, i) => [[`s${i + 1}`, color], [`hover${i + 1}`, at(i === DEPTHS - 1 ? i - 0.6 : i + 0.5)], [`push${i + 1}`, at(Math.max(0, i - 0.5))], [`line${i + 1}`, at(i, 0.055)], [`strong${i + 1}`, at(i, 0.12)]])),
    ...Object.fromEntries(Object.entries(inks).map(([name, one]) => [name, ink(one)])),
    accent: strongest, on: hot(0.2, 0.04),
    wait: filled(base), waitover: hot(base + near * 0.03, wait[1]), waitink: hot(0.22, 0.045), waitedge: near > 0 ? filled(base) : strongest,
    told: hot(told[0], told[1]),
    good: colorAt(status[0], status[1], GOOD), warn: colorAt(status[0], status[1], WARN), bad: colorAt(status[0], status[1], BAD),
    tile: colorAt(tile[0], tile[1] * end.much, end.hue),
    rim: clear("#ffffff", rim), veil: clear("#000000", 0.32), dim: clear(dim, shades[0]), deep: clear(dim, shades[1]),
  };
}

/**
 * @param {{ start: string, end: string, accent: string }} [colors] the ones of a person, or nothing for who chose none
 * @returns {{ light: Record<string, string>, dark: Record<string, string> }} each color by its name, like #0b7285. The ones with a number are of a depth
 */
export function paletteOf({ start, end, accent } = PRESETS[0].colors) {
  const chosen = { start: hueOf(start), end: hueOf(end), waiting: hueOf(accent) };
  return { light: modeOf(MODES.light, chosen), dark: modeOf(MODES.dark, chosen) };
}

/** A color of that hue that is read as well over black as over white, because nobody knows which one a terminal has behind. */
function evenly(spread, hue) {
  let [least, most] = [0.3, 0.8];
  for (let i = 0; i < 12; i++) {
    const half = (least + most) / 2;
    if (contrast(colorAt(half, spread, hue), "#000000") < Math.sqrt(21)) least = half;
    else most = half;
  }
  return colorAt(most, spread, hue);
}

/** What a terminal paints its words with, which has no depths: the `lead` and the `quiet` ones have the hue of the surfaces, and the accent is of what waits. */
export function inksOf({ start, end, accent } = PRESETS[0].colors) {
  const [first, last, waiting] = [start, end, accent].map(hueOf);
  return {
    lead: evenly(0.12 * last.much, last.hue), quiet: evenly(0.03 * first.much, first.hue), accent: evenly(0.17 * waiting.much, waiting.hue),
    good: evenly(0.12, GOOD), warn: evenly(0.12, WARN), bad: evenly(0.16, BAD),
  };
}

export const isPalette = (one, other) => PARTS.every(({ name }) => one[name] === other[name]);

/** The three colors of a screen, or nothing for the usual ones: what the person tries now goes over what they have. */
export function colorsIn(app) {
  const mine = app.me().colors;
  if (mine && Object.entries(app.tried ?? {}).every(([name, color]) => mine[name] === color)) app.tried = undefined;
  return app.tried ? { ...PRESETS[0].colors, ...mine, ...app.tried } : mine;
}

/** Shows some of the three colors in the whole screen before they are saved, and until they are. Without them it goes back to the ones that the person has. */
export function tryColors(app, some) {
  app.tried = some && { ...app.tried, ...some };
  app.onChange();
}
