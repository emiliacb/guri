/** The titles of the parts of a sidebar, alone or as tabs, where a part goes when the mouse leaves it over one of them, and what the addresses of the previews are called. */
import { arrowOf, createPreviews, isSame, spotOf, without } from "guri/ui";
import { rowOf } from "./hits.js";
import { paint } from "./markdown.js";
import { clean, fit, short } from "./text.js";

export const CALLS = "*"; // something notifies the person
export const OPTIONS = "…";
export const HELD = "↕";
const SIGNS = { bell: "!", board: "╥", book: "¶", bot: "@", clock: "○", hash: "#", link: "∞", star: "*", users: "@" }; // of the links, by their icon: only what the oldest fonts have, one cell wide

/**
 * A place in a sidebar, for a part that is dragged: `before` or `after` the group that has some of the `ids`, or `with` them as a tab, if none is a view or a link. Without any, the end. `link` is over all, where it can be the first link.
 * @typedef {{ side: "left" | "right" | "column", ids?: string[], is?: "before" | "after" | "with", link?: boolean }} Over
 */

/** What the part that is carried would do there, and the group that it would be over, in `near`. */
export function targetOf(parts, { id, seen }, over) {
  const own = spotOf(seen, id);
  const rest = over ? without(seen, id)[over.side] : [];
  const at = over?.link ? 0 : over?.ids ? rest.findIndex((ids) => ids.some((one) => over.ids.includes(one))) : rest.length;
  const link = Boolean(over?.link || (rest[at] && seen.links.includes(rest[at][0])));
  const isPast = over?.is === "after" || (over?.is === "with" && own.side === over.side && own.i <= at); // on a title that it cannot be with, it goes to its other side
  const spot = !over || at < 0 ? own : over.is === "with" && !link && parts.joins(id, rest[at]) ? { side: over.side, i: at, join: true } : { side: over.side, i: isPast ? at + 1 : at, link };
  const moves = !isSame(spot, own);
  return { spot, moves, near: without(seen, id)[spot.side][spot.i], says: `${parts.titleOf(id)}: ${moves ? parts.saysAt(id, spot, seen) : "it stays where it is"}` };
}

/** Some tabs in one row, from the first one that lets the `chosen` one be seen, or the one in `front`. The marks at the ends go to the ones that do not fit. */
export function tabsRow(tabs, width) {
  const at = [tabs.findIndex(({ chosen }) => chosen), tabs.findIndex(({ front }) => front)].find((one) => one >= 0) ?? 0;
  const titles = tabs.map(({ title, notifies, held }) => ` ${short(clean(title), Math.max(1, width - (held || notifies ? 6 : 4)))}${held ? ` ${HELD}` : notifies ? ` ${CALLS}` : ""} `);
  const sizeOf = (list) => Bun.stringWidth(list.join(""));
  let first = 0;
  while (first < at && sizeOf(titles.slice(first, at + 1)) + (first ? 1 : 0) + (at < tabs.length - 1 ? 1 : 0) > width) first++;
  let last = at;
  while (last < tabs.length - 1 && sizeOf(titles.slice(first, last + 2)) + (first ? 1 : 0) + (last < tabs.length - 2 ? 1 : 0) <= width) last++;
  const styleOf = ({ front, chosen, isOver, news }) => chosen ? 7 : isOver ? "7;36" : front || news ? 1 : 90;
  const more = (i, text) => tabs[i] ? [{ text: paint(90, text), ...tabs[i].does }] : [];
  const row = rowOf(...more(first - 1, "‹"), ...tabs.slice(first, last + 1).map((tab, i) => ({ text: paint(styleOf(tab), titles[first + i]), ...tab.does })), ...more(last + 1, "›"));
  return { row, room: Math.max(0, width - Bun.stringWidth(row.text)) };
}

/**
 * The row of a group with its titles. A part that is left on the words is a tab with them, and after them it goes over the group.
 * @param {any} group one of navigation.sidebar()
 * @param {{ isChosen: (id: string) => boolean, isCurrent: (id: string) => boolean, isHeld: (id: string) => boolean, isOver: boolean }} how
 * @param {number} width
 * @param {{ side: "left" | "right", does: (head: any) => import("./hits.js").Does, adds?: () => void }} on
 */
export function titleRow({ heads, front, folded, titled, ids }, { isChosen, isCurrent, isHeld, isOver }, width, { side, does, adds }) {
  const main = heads.find((head) => head.of === front);
  const chosen = heads.find(({ id }) => isChosen(id));
  const isAlone = heads.length === 1;
  const style = isAlone && chosen ? 7 : 90;
  const pointed = chosen ?? (isCurrent(main.id) ? main : undefined);
  const end = [
    ...(titled && folded && main.count ? [{ text: String(main.count) }] : []),
    ...(pointed && isAlone ? [{ text: OPTIONS, run: does(pointed).menu }] : []),
    ...(adds ? [{ text: "+", run: adds }] : []),
    ...(main.folded === undefined ? [] : [{ text: arrowOf(!folded) }]),
  ];
  const tail = [...end.map(({ text, run }) => ({ text: paint(style, ` ${text}`), ...does(main), ...(run && { run }) })), { text: paint(style, " "), ...does(main) }];
  const room = width - Bun.stringWidth(rowOf(...tail).text);
  const doesOn = (head) => ({ ...does(head), over: { side, ids, is: "with" } });
  if (!isAlone) {
    const { row, room: left } = tabsRow(heads.map((head) => ({ ...head, chosen: head === chosen, held: isHeld(head.id), front: head === main, isOver, does: doesOn(head) })), room);
    return rowOf(row, { text: " ".repeat(left), ...does(main) }, ...tail);
  }
  const mark = isHeld(main.id) ? ` ${HELD}` : main.notifies ? ` ${CALLS}` : "";
  const sign = titled ? "" : `${SIGNS[main.icon] ?? "·"} `;
  const name = ` ${sign}${short(clean(main.title), room - 1 - sign.length - Bun.stringWidth(mark))}${mark}`;
  const is = chosen ? 7 : isOver ? "7;36" : isCurrent(main.id) || main.news ? 1 : titled ? "1;90" : 90;
  return rowOf({ text: paint(is, name), ...doesOn(main) }, { text: paint(style, fit("", room - Bun.stringWidth(name))), ...does(main) }, ...tail);
}

export function createTitles(app, onChange) {
  const previews = createPreviews(app, { onChange });
  function titleNow(address) {
    const card = previews.known(address);
    if (!card) return undefined;
    if (card.isPicture) return card.picture.type === "image/gif" ? clean(`GIF: ${new URL(address).pathname.split("/").at(-1)}`) : undefined; // it draws no pictures
    return clean(card.isVideo || card.plays ? `Video: ${card.title}` : card.title);
  }
  /** What an address of a page is called, once it is known. */
  function titleOf(address) {
    previews.ask(address);
    return titleNow(address);
  }
  return { previews, titleOf, titleNow };
}
