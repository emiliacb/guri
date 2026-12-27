/** The little animal of who writes, in a circle for a person and in a square for an agent. */
import { colorOf, critterOf, isAgent } from "/ui.js";
import { element } from "./element.js";

/** @type {Map<string, string>} by drawing: the page only allows images of its own, so each one is a blob: */
const addresses = new Map();

/**
 * @param {any} app
 * @param {string} name with or without its @
 * @param {"" | "big" | "medium"} [size]
 */
export function avatar(app, name, size = "") {
  const known = name.replace(/^@/, "").split("/")[0];
  const color = colorOf(app, known);
  const svg = critterOf(known, color);
  if (!addresses.has(svg)) addresses.set(svg, URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })));
  const node = element("span", `avatar ${isAgent(app, known) ? "" : "person"} ${size}`);
  node.style.setProperty("--color", color);
  node.style.backgroundImage = `url("${addresses.get(svg)}")`;
  node.ariaHidden = "true";
  return node;
}
