/** The initial of who writes, in a circle for a person and in a square for an agent. */
import { element } from "./element.js";

const COLORS = ["#0b7285", "#2b7a3d", "#8a5a00", "#6741d9", "#a8326b", "#2f5fb3"]; // for who did not choose one
const letters = new Intl.Segmenter();

const colorOf = (name) => COLORS[[...name].reduce((sum, letter) => (sum * 37 + letter.codePointAt(0)) % 9973, 0) % COLORS.length];

/** Whether it answers by itself. The rest are people. */
export const isAgent = (app, name) => app.agents().some((one) => one.name === name && one.model);

/**
 * @param {any} app
 * @param {string} name with or without its @
 * @param {"" | "big" | "medium"} [size]
 */
export function avatar(app, name, size = "") {
  const known = name.replace(/^@/, "");
  const [first] = letters.segment(known);
  const node = element("span", `avatar ${isAgent(app, known) ? "" : "person"} ${size}`, first?.segment.toUpperCase() ?? "?");
  node.style.setProperty("--color", app.colorOf(known) ?? colorOf(known));
  node.ariaHidden = "true";
  return node;
}
