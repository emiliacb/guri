/** The initial of who writes, in a circle for a person and in a square for an agent. */
import { colorOf, isAgent } from "/ui.js";
import { element } from "./element.js";

const letters = new Intl.Segmenter();

/**
 * @param {any} app
 * @param {string} name with or without its @
 * @param {"" | "big" | "medium"} [size]
 */
export function avatar(app, name, size = "") {
  const known = name.replace(/^@/, "");
  const [first] = letters.segment(known);
  const node = element("span", `avatar ${isAgent(app, known) ? "" : "person"} ${size}`, first?.segment.toUpperCase() ?? "?");
  node.style.setProperty("--color", colorOf(app, known));
  node.ariaHidden = "true";
  return node;
}
