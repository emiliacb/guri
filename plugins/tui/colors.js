/** The colors of the terminal: the ones of a person take the place of the few that every terminal has by a number, as well as this one can show them. */
import { inksOf } from "guri/ui";

const NAMES = { 31: "bad", 32: "good", 33: "warn", 35: "accent", 36: "lead", 90: "quiet" };
const { COLORTERM = "", NO_COLOR } = process.env;
const FORMAT = /truecolor|24bit/.test(COLORTERM) ? "ansi-16m" : "ansi-256"; // over ssh a terminal with all of them does not say it

let worn;
let inks = {};

/** What paints with a color, as in \x1b[…m, or nothing for who asked for no colors. */
export const codeOf = (color, isBack) => !NO_COLOR && color ? Bun.color(color, FORMAT)?.slice(2, -1).replace(/^38/, isBack ? "48" : "38") : undefined;

/** @param {any} [colors] the ones of the person, or nothing for the usual ones */
export function wear(colors) {
  const look = JSON.stringify(colors ?? null);
  if (look === worn) return;
  worn = look;
  const made = inksOf(colors);
  inks = Object.fromEntries(Object.entries(NAMES).map(([number, name]) => [number, codeOf(made[name]) ?? number]));
}

/** The numbers of a style with the colors of the person. One that says a color of its own stays as it is. */
export const inked = (style) => /[34]8;/.test(style) ? style : String(style).split(";").map((one) => inks[one] ?? one).join(";");
