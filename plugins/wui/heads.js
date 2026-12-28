/** The title of a part of the sidebars: the name of a view that opens in the center, the one of a list that folds, or the tabs of the ones that are together. */
import { button, element, hide, named, say } from "./element.js";
import { arrow, icon } from "./icon.js";
import { isNew, keep } from "./keep.js";
import { newsDot } from "./news.js";

const LETTER = 6.7; // pixels, more or less, of a name
const AROUND = 18; // of a tab
const REST = 60; // what is not for the tabs

const isCrowded = (heads, wide) => heads.reduce((sum, { title }) => sum + title.length * LETTER + AROUND, 0) > wide - REST;

function tabNode({ of, title, icon: image }, isIcon) {
  const tab = Object.assign(button("open", "part-tab", isIcon ? icon(image, { size: 15 }) : element("span", "name", title), newsDot()), { of, ariaLabel: title });
  if (isIcon) tab.title = title;
  return tab;
}

const moreNode = () => named(button("menu", "act part-more", icon("more", { size: 16 })), "What to do with it");

/** Leaves in the `head` of a part what never changes while it is titled, or while it is not. */
function build(part, { titled, heads: [first] }) {
  const { head } = part;
  head.setAttribute("data-drawer-no-drag", ""); // who takes it moves the part, and not the drawer
  head.classList.toggle("titled", titled);
  head.classList.toggle("view-link", !titled);
  if (titled) {
    part.tabsNode = element("div", "part-tabs");
    part.total = element("span", "part-total");
    part.turn = element("span", "part-turn", arrow(13));
    head.replaceChildren(part.tabsNode, element("span", "part-end", part.total, part.turn), moreNode());
  } else {
    part.tabsNode = part.total = part.turn = undefined;
    part.unfolds = named(button("unfold", "act turn", arrow(15)), "What is inside");
    head.replaceChildren(Object.assign(button("open", "open", element("span", "lead", first.icon ? icon(first.icon, { size: 16 }) : element("span", "dot")), element("span", "name", first.title), newsDot()), { of: first.of }), moreNode(), part.unfolds);
  }
}

/**
 * @param {any} part of the stage, or the copy of one that goes in the hand
 * @param {any} group what navigation.sidebar() says of it
 * @param {{ coming?: string, isAway?: boolean, now: boolean, wide: number, chosen?: any, current?: any, fade: (...how: any[]) => void }} how `coming` is the one in the hand that would be a tab here
 */
export function drawHead(part, group, { coming, isAway = false, now, wide, chosen, current, fade }) {
  const { head } = part;
  const { heads, titled, folded, count } = group;
  const isFull = heads.length > 1 && isCrowded(heads, wide);
  const front = heads.find((one) => one.front);
  const was = { isKnown: head.childElementCount > 0, titled: head.classList.contains("titled"), isFull: part.isFull, coming: part.cameWith };
  const old = was.coming && !coming && !group.ids.includes(was.coming) ? [...head.querySelectorAll(".part-tab")].find(({ of }) => of === was.coming) : undefined;
  const ghost = old?.cloneNode(true);
  if (ghost) ghost.style.left = `${old.offsetLeft}px`;

  if (isNew(head, "kind", titled ? "tabs" : [front.of, front.title, front.icon])) build(part, group);
  head.row = front;
  head.classList.toggle("bare", Boolean(group.bare));
  part.isFull = isFull;
  part.cameWith = coming;
  if (titled) {
    part.tabsNode.classList.toggle("full", isFull);
    keep(part.tabsNode, heads, {
      key: (one) => `${one.of} ${isFull && !one.front ? "icon" : one.title}`, make: (one) => tabNode(one, isFull && !one.front),
      update(tab, one) {
        tab.row = one;
        tab.classList.toggle("on", heads.length > 1 && one.front);
        tab.classList.toggle("coming", one.of === coming);
        tab.classList.toggle("unseen", Boolean(one.news));
        tab.classList.toggle("chosen", one === chosen);
        hide(tab.lastChild, !one.news);
        tab.ariaExpanded = one.front ? String(!folded) : null;
      },
    });
    head.classList.toggle("together", heads.length > 1);
    say(part.total, count || "");
    part.turn.hidden = front.folded === undefined;
    part.turn.toggleAttribute("data-open", !folded && (group.rows.length > 0 || Boolean(group.note))); // not on the fold spring, which takes longer than an arrow may
  } else {
    const [open] = head.children;
    part.unfolds.hidden = front.folded === undefined;
    part.unfolds.ariaExpanded = open.ariaExpanded = front.folded === undefined ? null : String(!front.folded);
    open.ariaCurrent = front === current ? "page" : null;
    hide(open.lastChild, !front.news);
  }
  head.classList.toggle("current", !titled && front === current);
  head.classList.toggle("chosen", !titled && front === chosen);

  const tab = coming && [...head.querySelectorAll(".part-tab")].find(({ of }) => of === coming);
  if (tab && coming !== was.coming && !isAway) fade(tab, 0, 0.6, { x: 6, now });
  else if (tab && isAway) tab.style.opacity = 0;
  else if (!coming && was.coming) for (const one of head.querySelectorAll(".part-tab")) one.style.opacity = "";
  if (ghost) {
    ghost.classList.add("leaves");
    head.append(ghost);
    fade(ghost, Number(old.style.opacity || 0.6), 0, { now, gone: true });
  }
  if (was.isKnown && (was.titled !== titled || was.isFull !== isFull)) fade(head, 0.2, 1, { now });
}
