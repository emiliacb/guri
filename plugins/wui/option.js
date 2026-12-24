/** An option of the settings: what it is, what it has and what changes it, by its type, as src/settings.js says them. This never knows what one is for. */
import { button, element } from "./element.js";
import { icon } from "./icon.js";
import { isNew } from "./keep.js";

const press = (act, text, className) => button(act, `button small-button ${className}`, text);
const quiet = (text) => element("span", "value", text);

function dots({ title, choices, value }) {
  const group = element("span", "dots", ...choices.map((choice) => {
    const dot = Object.assign(button("pick", "dot-choice"), { choice, title: choice.title, ariaLabel: choice.title, ariaPressed: String(choice.value === value) });
    dot.style.setProperty("--color", choice.color);
    return dot;
  }));
  Object.assign(group, { role: "group", ariaLabel: title });
  return [group];
}

/** By type, what goes at the end of the row. */
const CONTROLS = {
  text: ({ value }) => [quiet(String(value ?? ""))],
  write: ({ kind, value }) => kind === "long" ? [] : [quiet(String(value ?? ""))],
  choice: (option) => option.choices.length && option.choices.every(({ color }) => color) ? dots(option) : [Object.assign(press("choose", option.choices.find((one) => one.value === option.value)?.title ?? "none", "choose"), { ariaHasPopup: "menu" })],
  switch: ({ title, value, now }) => [...(now === undefined ? [] : [quiet(value ? "not on yet" : "not off yet")]), Object.assign(button("switch", "switch"), { role: "switch", ariaChecked: String(Boolean(value)), ariaLabel: title })],
  secret: ({ value }) => [quiet(value ? "set" : "not set")],
  action: () => [],
};

/** @param {Node[]} lead what goes before its title */
export const optionNode = (...lead) => element("div", "setting", ...lead, element("div", "", element("b"), element("p"), element("p", "written"), element("p", "noted")), element("div", "control"));

/** Draws again only what changed, so the button that has the keys keeps them. */
export function updateOption(node, option) {
  const control = node.querySelector(":scope > .control");
  const about = control.previousSibling;
  const [title, help, written, note] = about.children;

  node.option = option;
  title.textContent = option.title;
  help.textContent = option.help ?? "";
  written.textContent = option.kind === "long" ? option.value ?? "" : "";
  note.textContent = option.note ?? "";
  if (!isNew(node, "option", option)) return;
  const at = [...control.querySelectorAll("button")].indexOf(document.activeElement);
  control.replaceChildren(...CONTROLS[option.type](option));
  if (option.type === "choice" && control.firstChild.act === "choose") control.firstChild.append(icon("chevron-down", { size: 13 }));
  if (at >= 0) control.querySelectorAll("button")[at]?.focus();
}
