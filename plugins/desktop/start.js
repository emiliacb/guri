/** The screen where no conversation is open: a title and the field, a little over the middle. */
import { col, text } from "./elements.js";

export const HOME = 600; // how wide it is

/** What is over the field takes the same part of the height with much and with little written, so nothing moves while somebody writes. */
export const startTree = (greeting, composer) => [
  col({ grow: 27, basis: 0, minh: 0 }),
  col({ key: "start", grow: 73, basis: 0, minh: 0, wide: true, middle: true }, text(greeting, { size: 26, line: 31.2, weight: 600, track: -0.022, px: 20, pb: 18, role: "heading" }), composer),
];
