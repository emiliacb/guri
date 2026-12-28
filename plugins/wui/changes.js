/** The changes of a message, a page, a channel or an agent, one line for each one, with what there was before in the ones that are opened. */
import { partId } from "/ui.js";
import { button, element } from "./element.js";
import { arrow, icon } from "./icon.js";
import { isNew, keep } from "./keep.js";
import { markdownNodes } from "./markdown.js";
import { load } from "./writer.js";

const changeNode = ({ id }) => Object.assign(element("div", "stop change", button("run", "open"), element("div", "compared"), element("div", "versions")), { stop: id });

/** What changed in a text, drawn by Rubric. The first one waits until it is loaded. */
function updateText(place, id, changes, { chosen, open }) {
  place.now = { changes, chosen };
  if (place.changes !== changes?.parts) {
    place.view?.close();
    Object.assign(place, { changes: changes?.parts, view: undefined, chosen: null });
    if (!changes) return place.replaceChildren();
    const root = element("div");
    place.replaceChildren(root);
    load().then(({ createChanges, core }) => createChanges(root, { core, ...changes, onOpen: (part) => open(partId(id, part)) })).then((view) => {
      if (place.firstChild !== root) return view.close();
      place.view = view;
      show(place, id);
    }).catch(({ message }) => { if (place.firstChild === root) root.replaceWith(element("p", "problem", `What changed cannot be shown: ${message}`)); });
  }
  if (place.view) show(place, id);
}

/** Opens and marks what the keys did. */
function show(place, id) {
  const { changes, chosen } = place.now;
  for (const part of changes.opened) place.view.open(part);
  const part = changes.parts.findIndex((_, i) => partId(id, i) === chosen);
  if (place.chosen === part) return;
  place.chosen = part;
  place.view.choose(part < 0 ? null : part);
}

function updateChange(node, { id, title, versions, open, opens, changes, restores }, on) {
  const [line, compared, list] = node.children;
  if (isNew(node, "line", [title, opens])) line.replaceChildren(opens ? arrow(14) : "", element("span", "", title));
  line.disabled = !opens;
  line.ariaExpanded = opens ? String(open) : null;
  updateText(compared, id, changes, on);
  if (isNew(node, "versions", open && [versions, restores])) list.replaceChildren(...(open ? versions : []).map((one) => element("div", "version", element("small", "", one.title), element("div", "text", ...markdownNodes(one.text)))), ...(restores ? [Object.assign(button("run", "button small-button", "Restore what it said before"), { key: "r" })] : []));
}

/** @param {any} view what createCenter() has in shown() @param {{ chosen: any, open: (stop: string) => void }} on what the keys chose, and what shows the lines of a folded part */
export function drawChanges(node, { rows }, on) {
  if (!node.changes) node.replaceChildren(button("back", "button small-button", icon("chevron-left", { size: 14 }), "Back"), node.changes = element("div", "changes"));
  keep(node.changes, rows, { key: ({ id }) => id, make: changeNode, update: (one, row) => updateChange(one, row, on) });
}
