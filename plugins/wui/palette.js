/**
 * The colors of the page, as variables that its styles and what the plugins paint take: --s1 to --s7 are the depths, and depth.css says which one each thing has.
 * This is loaded before the rest, so the page never begins in other colors: the browser keeps the ones that the person had the last time.
 */
import { paletteOf } from "/palette.js";

const KEPT = "guri.colors";
let worn;

/** Gives a node, and what is in it, all the colors that come out of three. */
export function dress(node, colors) {
  const { light, dark } = paletteOf(colors);
  for (const name of Object.keys(light)) node.style.setProperty(`--${name}`, `light-dark(${light[name]}, ${dark[name]})`);
  return { light, dark };
}

/** @param {any} [colors] the ones that are seen, or nothing for the usual ones @param {any} [mine] the ones that stay for the next time */
export function wear(colors, mine) {
  const look = JSON.stringify([colors, mine]);
  if (worn === look) return;
  worn = look;
  const { light, dark } = dress(document.documentElement, colors);
  const [day, night] = document.querySelectorAll('meta[name="theme-color"]');
  [day.content, night.content] = [light.s2, dark.s2];
  if (mine) localStorage.setItem(KEPT, JSON.stringify(mine));
  else localStorage.removeItem(KEPT);
}

const kept = JSON.parse(localStorage.getItem(KEPT) ?? "null") ?? undefined;
wear(kept, kept);
