/**
 * The little animal of each one, in the style Critters of DiceBear, which is CC0. It is drawn here from its parts, always the same
 * for the same name, with a body of the color of who it is. The browser loads this file too.
 */
import art from "./critters-art.js";

const INK = art.colors.ink.values[0];
const made = new Map();

/** A number for each name and question, spread enough for names that only change in a letter. */
function hash(text) {
  let n = 2166136261;
  for (const letter of text) n = Math.imul(n ^ letter.codePointAt(0), 16777619);
  n = Math.imul(n ^ (n >>> 16), 2246822507);
  return (n ^ (n >>> 13)) >>> 0;
}

/** Lighter than the color of the person, so the eyes and the mouth are seen whatever it is. */
const pale = (color) => `#${[1, 3, 5].map((at) => Math.round(parseInt(color.slice(at, at + 2), 16) * 0.6 + 255 * 0.4).toString(16).padStart(2, "0")).join("")}`;

/**
 * @param {string} name
 * @param {string} color like #0b7285
 * @returns {string} an SVG
 */
export function critterOf(name, color) {
  const id = `${name}\n${color}`;
  if (made.has(id)) return made.get(id);
  const pick = (what, list) => list[hash(`${what}:${name}`) % list.length];
  const paint = { ink: INK, body: /^#[0-9a-f]{6}$/i.test(color) ? pale(color) : pick("body", art.colors.body.values) };
  paint.accent = pick("accent", art.colors.accent.values);

  function draw({ type, name: tag, attributes = {}, children = [] }) {
    const set = Object.entries(attributes).map(([key, value]) => ` ${key}="${typeof value === "string" ? value : paint[value.name]}"`).join("");
    if (type !== "component") return `<${tag}${set}>${children.map(draw).join("")}</${tag}>`;
    const { variants, probability = 100 } = art.components[tag];
    if (hash(`has ${tag}:${name}`) % 100 >= probability) return "";
    return `<g${set}>${variants[pick(tag, Object.keys(variants))].elements.map(draw).join("")}</g>`;
  }

  const { width, height, elements } = art.canvas;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="136" height="136" fill="none">${elements.map(draw).join("")}</svg>`;
  made.set(id, svg);
  return svg;
}
