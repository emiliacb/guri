/** What can be done with a row of a sidebar, in a menu of UI SDK. Everything in it can be done with a key or a command too. */
import { element } from "./element.js";
import { icon } from "./icon.js";
import "./sdk.js";

const NO_STATUS = "/"; // no status can have that name

/** A part that calls `run` with what `event` says. */
function part(tag, className, children, event, run) {
  const node = element(`ui-menu-${tag}`, className, ...children);
  if (event) node.addEventListener(event, ({ detail }) => run(detail.value));
  return node;
}

const item = (label, run) => part("item", "item", [label], "select", run);
const line = () => part("separator", "separator", []);
const mark = () => part("item-indicator", "", [icon("check")]);

function check(label, checked, run) {
  const node = part("checkbox-item", "item marked", [mark(), label], "checkedchange", run);
  node.setAttribute("value", label);
  node.toggleAttribute("default-checked", Boolean(checked));
  node.setAttribute("close-on-select", "");
  return node;
}

/** The statuses to choose from, with the one that the channel has marked. */
function statusMenu(status, statuses, run) {
  const options = [[NO_STATUS, "No status"], ...statuses.filter(({ busy }) => !busy).map(({ name, key }) => [name, name, key])];
  const group = part("radio-group", "", options.map(([value, label, key]) => {
    const node = part("radio-item", "item marked", [mark(), element("span", "", label), element("small", "", key ?? "")]);
    node.setAttribute("value", value);
    node.setAttribute("label", label);
    node.setAttribute("close-on-select", "");
    return node;
  }), "valuechange", (value) => run(value === NO_STATUS ? "" : value));

  group.setAttribute("default-value", status ?? NO_STATUS);
  const content = part("sub-content", "menu", [group]);
  if (innerWidth < 860) content.setAttribute("side", "bottom"); // at the side it would go out of a narrow window
  return part("sub", "", [part("sub-trigger", "item", [element("span", "", "Status"), icon("chevron-right", { size: 12 })]), content]);
}

/** @param {any} on what each item does, by name */
function itemsOf(row, statuses, on) {
  const inside = row.more ? [item("See what is inside", on.inside)] : [];
  if (row.view && !row.header) {
    const actions = row.actions.map(({ title, key }, i) => part("item", "item", [element("span", "", title), element("small", "", i ? key : "")], "select", () => on.action(i)));
    return [...actions, ...(actions.length && row.more ? [line()] : []), ...inside];
  }
  if (!row.header) {
    const named = row.name.startsWith("#") || row.name.includes("/"); // a private conversation has the name of its agent
    return [item("Open", on.open), ...inside, line(),
      statusMenu(row.status, statuses, on.status), line(),
      item("New channel inside…", on.create), ...(named ? [item("Rename…", on.rename)] : [])];
  }
  const fold = item(row.folded ? "Unfold" : "Fold", on.open);
  return row.view ? [fold] : [fold, line(),
    check("Keep it above the others", row.pinned, (pinned) => on.edit({ pinned })),
    check("Folded when guri opens", row.collapsed, (collapsed) => on.edit({ collapsed })), line(),
    item(row.key ? `Change its key, ${row.key}` : "Give it a key", on.key)];
}

/**
 * @param {any} row what createNavigation() says of it
 * @param {any[]} statuses
 * @param {{ x: number, y: number, width: number, height: number }} place where it goes, below
 * @param {any} on what each item does, by name, and `close`
 */
export function openMenu(row, statuses, { x, y, width, height }, on) {
  const items = itemsOf(row, statuses, on);
  if (!items.length) return;
  const content = part("content", "menu", [part("group", "", [part("group-label", "label", [row.name]), ...items])]);
  const menu = element("ui-menu", "", content);

  content.setAttribute("align", "start");
  content.setAttribute("final-focus", "none");
  menu.addEventListener("openchange", ({ detail }) => { if (!detail.value) on.close(); });
  menu.addEventListener("openchangecomplete", ({ detail }) => { if (!detail.value) menu.remove(); });
  document.body.append(menu);
  menu.api.open({ focus: "popup", anchor: { getBoundingClientRect: () => new DOMRect(x, y, width, height) } });
}
