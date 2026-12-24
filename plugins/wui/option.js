/** An option of the settings: what it is and what it has, by its type, as src/settings.js says them. This never knows what one is for. */
import { element } from "./element.js";
import { isNew } from "./keep.js";

const quiet = (text) => element("span", "value", text);

/** By type, what goes at the end of the row. */
const CONTROLS = {
  text: ({ value }) => [quiet(String(value ?? ""))],
  write: ({ kind, value }) => kind === "long" ? [] : [quiet(String(value ?? ""))],
  choice: ({ value, choices }) => [quiet(choices.find((one) => one.value === value)?.title ?? "none")],
  switch: ({ value }) => [quiet(value ? "on" : "off")],
  secret: ({ value }) => [quiet(value ? "set" : "not set")],
  action: () => [],
};

/** @param {Node[]} lead what goes before its title */
export const optionNode = (...lead) => element("div", "setting", ...lead, element("div", "", element("b"), element("p"), element("p", "written"), element("p", "noted")), element("div", "control"));

/** Draws again only what changed. */
export function updateOption(node, option) {
  const control = node.querySelector(":scope > .control");
  const about = control.previousSibling;
  const [title, help, written, note] = about.children;

  title.textContent = option.title;
  help.textContent = option.help ?? "";
  written.textContent = option.kind === "long" ? option.value ?? "" : "";
  note.textContent = option.note ?? "";
  if (isNew(node, "option", option)) control.replaceChildren(...CONTROLS[option.type](option));
}
