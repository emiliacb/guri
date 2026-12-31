/** The menus of the page, of UI SDK: what can be done with a row or with the channel that is open, and the one of the person. */
import { element } from "./element.js";
import { icon } from "./icon.js";
import { phone } from "./phone.js";
import { newsDot } from "./news.js";
import "./sdk.js";

/** Of a finger that stays: after `ms` it drags what is under it if it moves more than `still` pixels, and after `menu` without that it has its options. */
export const HOLD = { ms: 280, still: 9, menu: 450 };

/** Keeps to itself the lift of the finger that opened a menu, which would close it. The `node` can be out of the page by then. */
function keepLift(node) {
  const over = new AbortController();
  const quiet = (event) => {
    event.stopImmediatePropagation();
    if (!event.type.startsWith("touch")) return;
    event.preventDefault();
    setTimeout(() => over.abort());
  };
  for (const where of [window, node]) for (const does of ["pointerup", "pointercancel", "touchend", "touchcancel"]) where.addEventListener(does, quiet, { capture: true, passive: false, signal: over.signal });
}

/** Opens what the other button of the mouse opens on `node`, for a finger that stayed on it. */
export function openHeld(node, { x, y }) {
  keepLift(node);
  node.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: y }));
}

/** A part that calls `run` with what `event` says. */
function part(tag, className, children, event, run) {
  const node = element(`ui-menu-${tag}`, className, ...children);
  if (event) node.addEventListener(event, ({ detail }) => run(detail.value));
  return node;
}

const IMAGES = { open: "arrow-right", stop: "stop", archive: "archive", alerts: "bell", hears: "target", away: "at-sign", host: "computer", members: "users", leave: "log-out", subscribe: "plus", create: "plus", rename: "edit", changes: "clock", started: "arrow-right", done: "check", failed: "x", asks: "message", waits: "clock", reopened: "reply", favorite: "star", up: "arrow-up", down: "arrow-down", together: "link", alone: "arrow-right", left: "panel-left", right: "panel-right", hide: "hide", show: "plus", fit: "chevrons-up-down", reset: "reply", picture: "image", icon: "hash" };
export const imageFor = ({ is }) => IMAGES[is]; // what an option `is`, in the menus of a phone
function imageOf({ is, image = phone.matches ? imageFor({ is }) : undefined }) { return image ? [icon(image, { size: phone.matches ? 20 : 16 })] : []; }

const mark = () => part("item-indicator", "", [icon("check")]);

/** One that stays marked, alone or as the one that is chosen of several. */
function marked(tag, option) {
  const { title, key, checked, follow } = option;
  const words = element("span", "", title);
  const node = part(tag, "item marked", [mark(), words, element("small", "", key ?? "")]);
  node.setAttribute("label", title);
  follow?.((title) => {
    option.title = words.textContent = title;
    node.setAttribute("label", title);
  });
  node.setAttribute("close-on-select", "");
  node.toggleAttribute("default-checked", Boolean(checked));
  return node;
}

/** The choices of an option, with the one that it has now marked, in a menu of their own or as they are if it is `flat`. Their number is their value, because a status can have any name. */
function choices(option) {
  const { title, text, key, inside, flat, about } = option;
  const group = !inside.some((one) => one.inside) && part("radio-group", "", inside.map((option, i) => {
    const node = marked("radio-item", option);
    node.setAttribute("value", String(i));
    return node;
  }), "valuechange", (value) => inside[value].run());

  if (group) group.setAttribute("default-value", String(inside.findIndex(({ checked }) => checked)));
  if (flat) return group;
  const content = part("sub-content", "menu", [...(about ? [element("p", "explains", about)] : []), ...(group ? [group] : inside.map(itemNode))]);
  if (innerWidth < 760) content.setAttribute("side", "bottom"); // at the side it would go out of a narrow window
  return part("sub", "", [part("sub-trigger", "item", [...imageOf(option), element("span", "", title, ...(text ? [element("i", "", text)] : [])), ...(key ? [element("small", "", key)] : []), icon("chevron-right", { size: 12 })]), content]);
}

function itemNode(option) {
  const { title, key, news, checked, inside, run } = option;
  if (inside) return choices(option);
  if (checked === undefined) return part("item", "item", [...imageOf(option), element("span", "", title), ...(news ? [newsDot()] : []), element("small", "", key ?? "")], "select", run);
  const node = marked("checkbox-item", option);
  node.setAttribute("value", title);
  node.addEventListener("checkedchange", run);
  return node;
}

/** One about something that has options of its own, which `show` opens: with the other button of the mouse, with the one that it has while the mouse is over it, with the right arrow, or with a finger that stays. */
function withMore(option, show) {
  const node = itemNode(option);
  const more = Object.assign(element("button", "act", icon("more", { size: 15 })), { type: "button", tabIndex: -1, ariaLabel: "What to do with it" });
  let holding;
  const letGo = () => clearTimeout(holding);
  function open(event) {
    event.preventDefault();
    event.stopPropagation();
    letGo();
    show();
  }

  for (const does of ["pointerdown", "pointerup", "mousedown", "mouseup"]) more.addEventListener(does, (event) => event.stopPropagation()); // or it would choose the item
  more.addEventListener("click", open);
  node.append(more);
  node.addEventListener("contextmenu", open);
  node.addEventListener("keydown", (event) => { if (event.key === "ArrowRight") open(event); });
  node.addEventListener("pointerdown", ({ pointerType }) => { if (pointerType === "touch") holding = setTimeout(() => {
    keepLift(node);
    show();
  }, HOLD.menu); });
  for (const does of ["pointerup", "pointercancel", "pointerleave"]) node.addEventListener(does, letGo);
  return node;
}

/**
 * @param {string} title the name of what it is for
 * @param {any[][]} groups of options, as options.js says them, with an `image` if they have an icon, with `more`, which gives the groups of what can be done with what they are about, and with `follow`, which gets how to change the title of a marked one while the menu is open
 * @param {Element | { x: number, y: number, width: number, height: number }} place where it goes, below, and on a phone to where there is more room
 * @param {{ close: () => void, side?: string, from?: Element, look?: string }} on what to do when it is closed, the node that it was opened from, and another class
 * @returns {{ add: (option: any) => void } | undefined} `add` puts one more at the end, while it is open
 */
export function openMenu(title, groups, place, { close, side, from, look = "" }) {
  if (!groups.length && !title) return;
  place.getAnimations?.().forEach((one) => one.finish()); // a button that was just pressed is still smaller
  const { x, y, width, height } = place.getBoundingClientRect?.() ?? place;
  const box = new DOMRect(x, y, width, height); // and not the button, which is hidden when the mouse leaves its row, and the menu would close with it
  const goes = side ?? (phone.matches && y + height / 2 > innerHeight / 2 ? "top" : "bottom");
  const items = groups.flatMap((group, i) => [...(i ? [part("separator", "separator", [])] : []), ...group.map((option) => option.more ? withMore(option, () => another(option)) : itemNode(option))]);
  const content = part("content", `menu ${look}`, [part("group", "", [...(title ? [part("group-label", "label", [title])] : []), ...items])]);
  const menu = element("ui-menu", "", content);

  let isLeft = false; // for the menu of one of its options, which takes its place
  function another({ title, more }) {
    if (isLeft) return;
    isLeft = true;
    menu.api.close();
    openMenu(title, more(), box, { close, side: goes, from });
  }

  content.setAttribute("side", goes);
  content.setAttribute("collision-padding", Math.max(8, parseFloat(getComputedStyle(document.body).paddingBottom))); // not over the bar of a phone
  if (phone.matches) content.setAttribute("side-offset", "8");
  content.setAttribute("align", place.x < innerWidth / 2 || from?.getBoundingClientRect().x < innerWidth / 2 ? "start" : "end");
  content.setAttribute("final-focus", "none");
  const opener = from?.closest("[aria-haspopup]");
  opener?.setAttribute("aria-expanded", "true");
  const shut = () => menu.api.close();
  menu.addEventListener("openchange", ({ detail }) => {
    if (detail.value) return addEventListener("hashchange", shut);
    removeEventListener("hashchange", shut);
    if (isLeft) return;
    opener?.setAttribute("aria-expanded", "false");
    close();
  });
  menu.addEventListener("openchangecomplete", ({ detail }) => { if (!detail.value) menu.remove(); });
  (from?.closest("ui-drawer-content") ?? document.body).append(menu); // outside it, an open drawer would take the keys back
  menu.api.open({ focus: "popup", anchor: { getBoundingClientRect: () => box } });
  return { add: (option) => goes === "top" ? content.firstChild.prepend(itemNode(option)) : content.firstChild.append(itemNode(option)) }; // where it does not move the others
}
