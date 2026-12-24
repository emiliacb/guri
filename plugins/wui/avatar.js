/** The square with the initial of who writes. */
import { element } from "./element.js";

const COLORS = ["#0b7285", "#2b7a3d", "#8a5a00", "#6741d9", "#a8326b", "#2f5fb3"]; // for who did not choose one
const letters = new Intl.Segmenter();

const colorOf = (name) => COLORS[[...name].reduce((sum, letter) => (sum * 37 + letter.codePointAt(0)) % 9973, 0) % COLORS.length];

/**
 * @param {string} name with or without its @
 * @param {string} [color]
 * @param {"" | "big" | "medium"} [size]
 */
export function avatar(name, color, size = "") {
  const known = name.replace(/^@/, "");
  const [first] = letters.segment(known);
  const node = element("span", `avatar ${size}`, first?.segment.toUpperCase() ?? "?");
  node.style.setProperty("--color", color ?? colorOf(known));
  node.ariaHidden = "true";
  return node;
}
