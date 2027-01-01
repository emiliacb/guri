/** An option of the settings: what it is, what it has and what changes it, by its type, as src/settings.js says them. This never knows what one is for. */
import { isLink, isPalette } from "/ui.js";
import { button, element } from "./element.js";
import { linkNode } from "./form.js";
import { arrow, icon } from "./icon.js";
import { isNew } from "./keep.js";
import { dress } from "./palette.js";
import { withHint } from "./tooltip.js";

const press = (act, text, className = "") => button(act, `button small-button ${className}`, text);
const quiet = (text) => element("span", "value", text);

/** The field of a short text or of a number. It is saved with Enter, or with a button that is there once it changes. */
function lineForm({ title, value, kind, min, max }) {
  const start = String(value ?? "");
  const input = Object.assign(element("input", "small"), { value: start, start, ariaLabel: title, autocomplete: "off", spellcheck: false, act: "line" });
  const save = Object.assign(press("save", "Save", "primary"), { type: "submit", hidden: true });
  const form = element("form", kind === "number" ? "line number" : "line", save, input);

  if (kind === "number") Object.assign(input, { type: "number", min, max, step: "any", title: `From ${min} to ${max}` });
  input.required = kind === "number";
  input.addEventListener("input", () => { save.hidden = input.value === start; });
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || input.value === start) return;
    event.stopPropagation();
    input.value = start;
    save.hidden = true;
  });
  return form;
}

function dots({ title, choices, value, color }) {
  const group = element("span", "dots", ...choices.map((choice) => {
    const dot = Object.assign(button("pick", "dot-choice"), { choice, ariaPressed: String(choice.value === value) });
    dot.style.setProperty("--color", choice.color);
    return withHint(dot, choice.title);
  }));
  Object.assign(group, { role: "group", ariaLabel: title });
  return [group, Object.assign(press("shade", "Another"), { color, ariaHasPopup: "dialog" })];
}

function meterNode({ title, value, text }) {
  const bar = element("i");
  bar.style.setProperty("--value", value);
  return element("div", "meter", element("span", "", title), element("span", "value", text), bar);
}

const opened = new Set(); // the boxes of the map, by name

/** A box of the map: a click on it opens what else there is to say of it, and what can be done with it. */
function nodeBox({ name, title, state, off, load, about, agents, options }) {
  const said = (text) => element("span", "more", text);
  const head = button("box", "box-head", element("b", "", title), element("span", "state", state), ...load.map(meterNode), ...about.map(said),
    ...agents.map((agent) => element("span", agent.asleep ? "on-it more" : "on-it", element("span", "", agent.title), said(agent.help), ...agent.load.map(meterNode))));
  const node = element("div", off ? "node off" : "node", head, element("div", "settings more", ...options.map((option) => {
    const row = optionNode();
    updateOption(row, option);
    row.classList.toggle("bare", option.type === "action"); // its button says it already
    return row;
  })));
  node.dataset.box = name;
  const show = () => {
    node.classList.toggle("open", opened.has(name));
    head.ariaExpanded = String(opened.has(name));
  };
  head.addEventListener("click", () => {
    if (!opened.delete(name)) opened.add(name);
    show();
  });
  show();
  return node;
}

/** The computers around the one of the gateway. */
function mapNode({ middle, around }) {
  const side = (part) => element("div", "side", ...around.filter((_, i) => i % 2 === part).map(nodeBox));
  return element("div", "map", side(0), element("div", "middle", nodeBox(middle)), side(1));
}

/** A small screen in the colors that come out of three. */
function lookNode(colors) {
  const node = element("span", "look", element("span", "", element("i"), element("i"), element("i")), element("span", "", element("i"), element("i"), element("i")));
  node.ariaHidden = "true";
  dress(node, colors);
  return node;
}

/** The ones to choose, each with its picture, and the three colors apart to choose others. */
function looks({ title, value, choices, own }) {
  const card = ({ title: name, value: colors }) => Object.assign(button("pick", "look-choice", lookNode(colors), element("span", "", name)), { choice: { value: colors }, ariaPressed: String(isPalette(colors, value)) });
  const parts = own.parts.map(({ name, title: said }) => {
    const dot = element("i", "dot-of");
    dot.style.setProperty("--color", value[name]);
    const one = Object.assign(press("part", said), { part: name, color: value[name], ariaHasPopup: "dialog" });
    one.prepend(dot);
    return one;
  });
  const mine = element("div", own.isChosen ? "look-own chosen" : "look-own", lookNode(value), element("b", "", own.title), element("span", "", ...parts));
  mine.ariaCurrent = own.isChosen ? "true" : null;
  return [Object.assign(element("div", "looks", ...choices.map(card), mine), { role: "group", ariaLabel: title })];
}

/** By type, what goes at the end of the row. */
const CONTROLS = {
  text: ({ value, kind, to, label = "Change" }) => [...(kind === "long" ? [] : [isLink(String(value)) ? Object.assign(linkNode(value), { className: "value" }) : quiet(String(value ?? ""))]), ...(to ? [Object.assign(press("go", label), { to })] : [])],
  map: (option) => [mapNode(option)],
  write: (option) => option.kind === "long" ? [press("write", "Edit")] : [lineForm(option)],
  color: dots,
  palette: looks,
  choice: (option) => [Object.assign(press("choose", option.choices.find((one) => one.value === option.value)?.title ?? "none", "choose"), { ariaHasPopup: "menu" })],
  switch: ({ title, value, now, to }) => [...(to ? [Object.assign(button("go", "icon-button", icon("gear", { size: 16 })), { to, title: "Options", ariaLabel: `Options of ${title}` })] : []), ...(now === undefined ? [] : [quiet(value ? "not on yet" : "not off yet")]), Object.assign(button("switch", "switch"), { role: "switch", ariaChecked: String(Boolean(value)), ariaLabel: title })],
  picture: ({ change, remove }) => [...(remove ? [press("remove", remove.label)] : []), ...(change ? [press("picture", "Change")] : [])],
  secret: ({ value, remove }) => [...(remove ? [press("remove", remove.label)] : []), press("secret", value ? "Change" : "Connect")],
  keys: (option) => [option, option.pair].filter(Boolean).map((one) => Object.assign(press("keys", one.keys), { option: one, title: "Change these keys" })),
  action: ({ label, danger, copy, remove }) => [...(copy ? [press("copy", "Copy")] : []), ...(remove ? [press("remove", remove.label)] : []), press("action", label, danger ? "takes" : "")],
};

/** @param {Node[]} lead what goes before its title */
export const optionNode = (...lead) => element("div", "setting", ...lead, element("div", "", element("b"), element("p"), element("p", "written"), element("p", "noted"), Object.assign(element("p", "problem"), { role: "alert" })), element("div", "control"));

/** Whether somebody is writing in it, and then it stays as it is. */
const isWritten = (node) => [...node.querySelectorAll("input")].some((input) => input.value !== input.start);

/** Draws again only what changed, so the button that has the keys keeps them. */
export function updateOption(node, option) {
  const control = node.querySelector(":scope > .control");
  const about = control.previousSibling;
  const [title, help, written, note, problem] = about.children;

  if (node.option?.value !== option.value) problem.textContent = "";
  node.option = option;
  node.classList.toggle("mapped", ["map", "palette"].includes(option.type));
  title.textContent = option.title;
  help.textContent = option.help ?? "";
  written.textContent = option.kind === "long" ? option.value ?? "" : "";
  note.textContent = option.note ?? "";
  if (isWritten(node) && node.drawn?.value === JSON.stringify(option.value)) return;
  if (!isNew(node, "option", option)) return;
  isNew(node, "value", option.value);
  const made = CONTROLS[option.type](option);
  const old = control.lastChild;
  if (option.type === "switch" && old) { // it moves, and a new one would not
    while (old.previousSibling) old.previousSibling.remove();
    old.before(...made.slice(0, -1));
    old.ariaChecked = made.at(-1).ariaChecked;
    return;
  }
  const { activeElement } = document;
  const alike = () => [...control.querySelectorAll("button, input")].filter(({ act }) => act === activeElement.act); // a color of its own is one more button before Another
  const at = alike().indexOf(activeElement);
  control.replaceChildren(...made);
  if (option.type === "choice" && control.firstChild.act === "choose") control.firstChild.append(arrow(13));
  if (at >= 0) (alike()[at] ?? alike().at(-1))?.focus();
}
