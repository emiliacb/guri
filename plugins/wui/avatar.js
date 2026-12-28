/** The picture of who writes, or their little animal, and the one of a channel. */
import { colorOf, critterOf, pictureOf } from "/ui.js";
import { element } from "./element.js";
import { icon } from "./icon.js";
import { addressOf } from "./images.js";

/** @type {Map<string, string>} by drawing: the page only allows images of its own, so each one is a blob: */
const addresses = new Map();

/** The little animal of somebody in a color, also one that they did not choose yet. */
export function paintAnimal(node, who, color) {
  const svg = critterOf(who, color);
  if (!addresses.has(svg)) addresses.set(svg, URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })));
  node.style.setProperty("--color", color);
  node.style.backgroundImage = `url("${addresses.get(svg)}")`;
}

/** Until its picture arrives, and if it cannot be read, it is the little animal. */
function paint(app, node) {
  const { who } = node;
  const color = colorOf(app, who);
  const picture = pictureOf(app, who);
  const look = `${color} ${picture}`;
  if (node.look === look) return;
  node.look = look;
  paintAnimal(node, who, color);
  if (picture) addressOf(app, picture).then((address) => {
    if (node.look === look) node.style.backgroundImage = `url("${address}")`;
  }, () => {});
}

/**
 * @param {any} app
 * @param {string} name with or without its @
 * @param {"" | "big" | "medium"} [size]
 */
export function avatar(app, name, size = "") {
  const who = name.replace(/^@/, "").split("/")[0].toLowerCase();
  const node = Object.assign(element("span", `avatar ${size}`), { who });
  paint(app, node);
  node.ariaHidden = "true";
  return node;
}

/** The picture of a channel over its icon, which stays until it arrives and if it cannot be read. The one of a private channel has a small lock. */
export function pictured(app, file, sign, isPrivate = false) {
  if (!file) return sign;
  const node = element("span", "avatar pictured", sign);
  node.ariaHidden = "true";
  addressOf(app, file).then((address) => {
    node.style.backgroundImage = `url("${address}")`;
    sign.replaceWith(...(isPrivate ? [element("span", "locked", icon("lock", { size: 9 }))] : []));
  }, () => {});
  return node;
}

/** The ones that are on the page, when somebody changed theirs. The copy of a card that is carried has no `who`, and stays as it is. */
export const paintAvatars = (app) => { for (const node of document.querySelectorAll(".avatar")) if (node.who) paint(app, node); };
