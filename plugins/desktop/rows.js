/** The rows of the sidebars: the ones of the channels, the people and the pages, the work of the agents, and what is over them. */
import { isOver, lasted, plainText } from "guri/ui";
import { smallField } from "./naming.js";
import { hasPlace } from "./shift.js";
import { FLOATING, ROW, act, avatar, badge, col, icon, row, text } from "./elements.js";

const STEP = 16; // of each level
const LEAD = 20; // where the icon of a row is
const SIDE = 6; // before it
const JOB = 48;
const ONLY = 40; // how high what chooses the agent is

/** The key of what draws a row. */
export const keyOf = ({ id, part, header }) => id === "me" ? id : `${part ? "work" : "row"} ${part && header ? part : id}`;

const ringed = ({ chosen }) => chosen && { ring: true };
const optionsOf = ({ id }, where, side) => ["options", id, where, side];

/** What is at the end of a row: how many messages are new, or whether there is something new inside, and with the mouse over it, its options. */
const tail = (item, side) => row({ w: 24, h: 24, center: true },
  item.unseen > 0 ? row({ key: `new in ${item.id}`, unhovered: true, label: "Something new", role: "status" }, text(item.unseen, { size: 12, tabular: true, color: "quiet" }))
    : item.news && !item.unfolded && col({ key: `new in ${item.id}`, unhovered: true, w: 7, h: 7, radius: 4, fill: "accent", label: "Something new", role: "status" }),
  !item.empty && row({ pin: [0, 0, 0, 0], hovered: true }, act("more", "What to do with it", optionsOf(item, `more ${item.id}`, side), { key: `more ${item.id}`, helpkeys: ["⌃O"] })));

/** A field to write a name, in the place of the row that gets it. */
const namingRow = ({ naming, depth = 0 }) => row({ key: "naming row", h: ROW, pl: depth ? SIDE + depth * STEP + LEAD : 2, pr: 2, wide: true }, smallField("naming", naming, ["name"], ["unname"]));

/** The icon of a row, or what folds it where it has others inside. */
function leadOf(app, item, sign) {
  if (item.more) return row({ key: `turn ${item.id}`, w: LEAD, h: 24, center: true, radius: 6, role: "button", label: "What is inside", expanded: Boolean(item.unfolded), do: ["unfold", item.id] }, icon("chevron-right", { size: 14, turn: item.unfolded ? 90 : 0 }));
  if (item.name?.startsWith("@") && !item.depth) return avatar(app, item.name);
  return row({ w: LEAD, center: true }, item.outline ? undefined : icon(item.private ? "lock" : sign, { size: 15, color: "faint" }));
}

/** A channel, a person, a page, a favorite or a row of a view. */
function placeRow(app, item, how, side, sign) {
  const { id, title, depth = 0 } = item;
  const look = how.current ? "selected" : "hover";
  const isCarried = how.carried !== undefined;
  return row({
    key: `row ${id}`, h: ROW, pl: SIDE + depth * STEP, pr: 4, radius: 8, wide: true, group: true, role: "button", label: title, ...(!isCarried && { hover: look }), ...(how.current && { fill: look }), ...ringed(how),
    do: item.outline ? ["center", "follow", id] : ["row", id, side], ...(!item.empty && { alt: optionsOf(item, undefined, side) }), ...(!depth && { enter: "line" }),
    ...(hasPlace(item) && !item.empty && { shifts: ["shift", side, id] }), ...(isCarried && { y: how.carried, fill: "raised", shadow: FLOATING }),
  },
  how.marked && col({ pin: how.marked === "before" ? [-1, 6, null, 6] : [null, 6, -1, 6], h: 2, radius: 1, fill: "accent" }),
  row({ pr: 8 }, leadOf(app, item, sign)),
  text(title.replace(/^[@#]/, ""), { size: 14, pr: 4, cut: true, grow: 1, basis: 0, shrink: true, color: how.path || how.current ? "text" : "quiet", lit: "text", weight: how.current ? 500 : 400 }),
  !isCarried && tail(item, side));
}

/** What shows more: all of what a channel has, what is archived in it, or the rows of a state. */
const moreRow = (item, how, side) => row({ key: keyOf(item), h: ROW, pl: item.header ? SIDE + (item.depth ?? 0) * STEP : SIDE + LEAD + 8 + (item.depth ?? 0) * STEP, pr: 8, gap: 6, radius: 8, wide: true, hover: "hover", role: "button", label: item.title, ...(item.header && { expanded: !item.folded }), ...ringed(how), do: ["row", item.id, side], group: true },
  item.header && row({ w: LEAD, center: true }, icon("chevron-right", { size: 13, turn: item.folded ? 0 : 90 })), text(item.title, { size: 12, color: "faint", lit: "text", ...(item.header && { weight: 600 }) }), (!item.header || item.folded) && text(item.count, { size: 12, color: "faint", tabular: true }));

/** The channel that has all the list. */
const rootRow = ({ id, name, title, alert, unseen }, how, side) => row({ key: `root ${id}`, h: ROW, pl: 2, pr: 4, radius: 8, wide: true, ...(how.current && { fill: "selected" }), ...ringed(how) },
  row({}, act("chevron-left", "Back", ["unfold", id], { key: "back to the channels", helpkeys: ["←"] }), alert && badge(2, 2, { label: "Something new", role: "status", key: "new outside" })),
  row({ key: `row ${id}`, h: ROW, px: 6, radius: 8, grow: 1, basis: 0, shrink: true, hover: "hover", role: "button", label: title, do: ["row", id, side], alt: optionsOf({ id }, undefined, side) }, text(title, { size: 14, weight: 600, cut: true, shrink: true })),
  unseen > 0 && row({ px: 6 }, text(unseen, { size: 12, weight: 600, tabular: true, label: "Something new", role: "status", key: `new in ${id}` })),
  act("search", "Search inside", ["seek", { inside: id }, "inside"], { key: "search inside" }), act("plus", "New subchannel", ["seek", `${name}/`, "new inside"], { key: "new inside" }), act("more", "What to do with it", optionsOf({ id }, `more ${id}`, side), { key: `more ${id}`, helpkeys: ["⌃O"] }));

/** All the agents, or one. */
const onlyRow = (app, { tabs }, how) => row({ key: "agents", h: ONLY, scroll: "x", drags: true, wide: true, gap: 6, role: "navigation", label: "Agents", ...ringed(how), radius: 8 }, tabs.map(({ title, path, current, news }) => row({
  key: `agent ${path ?? "all"}`, h: 34, minw: 34, radius: 9, center: true, hover: current ? "selected" : "hover", role: "tab", label: path ?? "All the agents", help: `The work of ${path ?? "all the agents"}`, checked: Boolean(current), do: ["only", path ?? ""], ...(current && { fill: "selected" }),
}, path ? avatar(app, path, 26) : text(title, { size: 13, weight: 500, color: current ? "text" : "quiet" }), news && badge(4, 4, { key: `needs ${path}`, label: `${path} needs you`, role: "status" }))));

/** The work of an agent in a channel, or the conversation with one. */
function jobRow(app, { id, title, text: said, part, news, agent = title, unseen, progress }, how, side) {
  const about = plainText(said ?? "");
  const live = part === "working";
  return row({ key: `work ${id}`, enter: "line", h: JOB, pl: SIDE, pr: 4, gap: 8, radius: 8, wide: true, group: true, role: "button", label: `${title}: ${about}`, help: [title, about].filter(Boolean).join(" · "), hover: how.current ? "selected" : "hover", ...(how.current && { fill: "selected" }), ...ringed(how), do: ["row", id, side], alt: optionsOf({ id }, undefined, side) },
    avatar(app, agent, 20, progress && isOver(progress) && { opacity: 0.55 }),
    col({ grow: 1, basis: 0, shrink: true },
      text(title, { size: 14, line: 19, cut: true, ...(progress && isOver(progress) && { color: "quiet" }) }),
      about && text(about, { size: 12.5, line: 17, color: "quiet", cut: true })),
    row({ minw: 24, h: 24, center: true },
      live && row({ unhovered: true, px: 4 }, text(lasted(Date.now() - progress.since), { size: 12, tabular: true, color: "quiet" })),
      (news || unseen > 0) && col({ unhovered: true, key: `yours ${id}`, w: 7, h: 7, radius: 4, fill: "accent", label: "Something new", role: "status" }),
      row({ pin: [0, 0, 0, null], hovered: true }, live && act("stop", `Stop ${agent}`, ["halt", id], { size: 14, help: "Stop it", key: `stop ${id}` }), act("more", "What to do with it", optionsOf({ id }, `more ${id}`, side), { key: `more ${id}`, helpkeys: ["⌃O"] }))));
}

/**
 * What draws a row of a part. All of them say how high they are, because the program puts the next part below without waiting to see this one.
 * @param {any} app
 * @param {any} item as lists.js says
 * @param {{ current: boolean, chosen: boolean, path: boolean, carried?: number, marked?: string }} how `path` is whether what is open is inside of it, and the last two are what shift.js says
 * @param {string} side where its part is
 * @param {string} sign the icon of what has none of its own
 */
export function rowsOf(app, item, how, side, sign) {
  if (item.naming) return [namingRow(item)];
  if (item.apart === "whose") return [onlyRow(app, item, how)];
  if (item.back) return [rootRow(item, how, side)];
  if (item.part && !item.header) return [jobRow(app, item, how, side)];
  if (item.header || (item.does && !item.apart && !item.listed)) return [moreRow(item, how, side)];
  const made = placeRow(app, item, how, side, item.apart !== "favorite" ? sign : item.isPage ? "book" : "hash");
  return item.starts ? [row({ h: ROW, pl: SIDE + LEAD + 8, wide: true }, text(item.starts, { size: 12, weight: 600, color: "quiet" })), made] : [made];
}
