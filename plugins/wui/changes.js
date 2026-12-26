/** The changes of a message, a channel or an agent, one line for each one, with what there was before in the ones that are opened. */
import { button, element } from "./element.js";
import { icon } from "./icon.js";
import { isNew, keep } from "./keep.js";
import { markdownNodes } from "./markdown.js";

const changeNode = ({ id }) => Object.assign(element("div", "stop change", button("run", "open"), element("div", "versions")), { stop: id });

function updateChange(node, { title, versions, open, restores }) {
  const [line, list] = node.children;
  if (isNew(node, "line", [title, versions.length > 0])) line.replaceChildren(versions.length ? icon("chevron-right", { size: 14 }) : "", element("span", "", title));
  line.disabled = !versions.length;
  line.ariaExpanded = versions.length ? String(open) : null;
  if (isNew(node, "versions", open && versions)) list.replaceChildren(...(open ? versions : []).map((one) => element("div", "version", element("small", "", one.title), element("div", "text", ...markdownNodes(one.text)))), ...(open && restores ? [Object.assign(button("run", "button small-button", "Restore what it said before"), { key: "r" })] : []));
}

/** @param {any} view what createCenter() has in shown() */
export function drawChanges(node, { rows }) {
  if (!node.changes) node.replaceChildren(button("back", "button small-button", icon("chevron-left", { size: 14 }), "Back"), node.changes = element("div", "changes"));
  keep(node.changes, rows, { key: ({ id }) => id, make: changeNode, update: updateChange });
}
