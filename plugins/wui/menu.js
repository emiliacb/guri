/** The menus of the page, of UI SDK: what can be done with a row or with the channel that is open, and the one of the person. */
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

/** The choices of an option, with the one that it has now marked, in a menu of their own or as they are if it is `flat`. Their number is their value, because a status can have any name. */
function choices({ title, inside, flat }) {
  const group = part("radio-group", "", inside.map((option, i) => {
    const node = marked("radio-item", option);
    node.setAttribute("value", String(i));
    return node;
  }), "valuechange", (value) => inside[value].run());

  group.setAttribute("default-value", String(inside.findIndex(({ checked }) => checked)));
  if (flat) return group;
  const content = part("sub-content", "menu", [group]);
  if (innerWidth < 760) content.setAttribute("side", "bottom"); // at the side it would go out of a narrow window
  return part("sub", "", [part("sub-trigger", "item", [element("span", "", title), icon("chevron-right", { size: 12 })]), content]);
}

function itemNode(option) {
  const { title, key, image, checked, inside, run } = option;
  if (inside) return choices(option);
  if (checked === undefined) return part("item", "item", [...(image ? [icon(image, { size: 16 })] : []), element("span", "", title), element("small", "", key ?? "")], "select", run);
  const node = marked("checkbox-item", option);
  node.setAttribute("value", title);
  node.addEventListener("checkedchange", run);
  return node;
}

/**
 * @param {string} title the name of what it is for
 * @param {any[][]} groups of options, as options.js says them, and with an `image` if they have an icon
 * @param {Element | { x: number, y: number, width: number, height: number }} place where it goes, below
 * @param {{ close: () => void, side?: string, from?: Element }} on what to do when it is closed, and the node that it was opened from
 * @returns {{ add: (option: any) => void } | undefined} `add` puts one more at the end, while it is open
 */
export function openMenu(title, groups, place, { close, side = "bottom", from }) {
  if (!groups.length) return;
  const { x, y, width, height } = place.getBoundingClientRect?.() ?? place;
  const box = new DOMRect(x, y, width, height); // and not the button, which is hidden when the mouse leaves its row, and the menu would close with it
  const items = groups.flatMap((group, i) => [...(i ? [part("separator", "separator", [])] : []), ...group.map(itemNode)]);
  const content = part("content", "menu", [part("group", "", [part("group-label", "label", [title]), ...items])]);
  const menu = element("ui-menu", "", content);

  content.setAttribute("side", side);
  content.setAttribute("align", place.x < innerWidth / 2 || from?.getBoundingClientRect().x < innerWidth / 2 ? "start" : "end");
  content.setAttribute("final-focus", "none");
  menu.addEventListener("openchange", ({ detail }) => { if (!detail.value) close(); });
  menu.addEventListener("openchangecomplete", ({ detail }) => { if (!detail.value) menu.remove(); });
  (from?.closest("ui-drawer-content") ?? document.body).append(menu); // outside it, an open drawer would take the keys back
  menu.api.open({ focus: "popup", anchor: { getBoundingClientRect: () => box } });
  return { add: (option) => content.firstChild.append(itemNode(option)) };
}
