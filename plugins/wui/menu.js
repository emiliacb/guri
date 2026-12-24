/** The options of a row of a sidebar, in a menu of UI SDK. */
import { element } from "./element.js";
import { icon } from "./icon.js";
import "./sdk.js";

/** A part that calls `run` with what `event` says. */
function part(tag, className, children, event, run) {
  const node = element(`ui-menu-${tag}`, className, ...children);
  if (event) node.addEventListener(event, ({ detail }) => run(detail.value));
  return node;
}

const mark = () => part("item-indicator", "", [icon("check")]);

/** One that stays marked, alone or as the one that is chosen of several. */
function marked(tag, { title, key, checked }) {
  const node = part(tag, "item marked", [mark(), element("span", "", title), element("small", "", key ?? "")]);
  node.setAttribute("label", title);
  node.setAttribute("close-on-select", "");
  node.toggleAttribute("default-checked", Boolean(checked));
  return node;
}

/** The choices of an option, with the one that it has now marked. Their number is their value, because a status can have any name. */
function choices({ title, inside }) {
  const group = part("radio-group", "", inside.map((option, i) => {
    const node = marked("radio-item", option);
    node.setAttribute("value", String(i));
    return node;
  }), "valuechange", (value) => inside[value].run());

  group.setAttribute("default-value", String(inside.findIndex(({ checked }) => checked)));
  const content = part("sub-content", "menu", [group]);
  if (innerWidth < 860) content.setAttribute("side", "bottom"); // at the side it would go out of a narrow window
  return part("sub", "", [part("sub-trigger", "item", [element("span", "", title), icon("chevron-right", { size: 12 })]), content]);
}

function itemNode(option) {
  const { title, key, checked, inside, run } = option;
  if (inside) return choices(option);
  if (checked === undefined) return part("item", "item", [element("span", "", title), element("small", "", key ?? "")], "select", run);
  const node = marked("checkbox-item", option);
  node.setAttribute("value", title);
  node.addEventListener("checkedchange", run);
  return node;
}

/**
 * @param {string} title the name of the row
 * @param {any[][]} groups what createNavigation() says that can be done with it
 * @param {{ x: number, y: number, width: number, height: number }} place where it goes, below
 * @param {() => void} close what to do when it is closed
 */
export function openMenu(title, groups, { x, y, width, height }, close) {
  if (!groups.length) return;
  const items = groups.flatMap((group, i) => [...(i ? [part("separator", "separator", [])] : []), ...group.map(itemNode)]);
  const content = part("content", "menu", [part("group", "", [part("group-label", "label", [title]), ...items])]);
  const menu = element("ui-menu", "", content);

  content.setAttribute("align", "start");
  content.setAttribute("final-focus", "none");
  menu.addEventListener("openchange", ({ detail }) => { if (!detail.value) close(); });
  menu.addEventListener("openchangecomplete", ({ detail }) => { if (!detail.value) menu.remove(); });
  document.body.append(menu);
  menu.api.open({ focus: "popup", anchor: { getBoundingClientRect: () => new DOMRect(x, y, width, height) } });
}
