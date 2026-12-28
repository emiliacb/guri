/** The rows of the sidebars: the ones of the channels, the people and the pages, the work of the agents, and what is over them. */
import { isOver, lasted, plainText } from "guri/ui";
import { smallField } from "./naming.js";
import { CORNER, LOW, ROW, act, arrow, avatar, badge, col, dot, icon, pictured, row, text } from "./elements.js";

const STEP = 16; // of each level
const LEAD = 20; // where the icon of a row is
const SIDE = 8; // before it
const GAP = 8; // after it
const AIR = 12; // over the name of what is below it
const JOB = 48;
const LINE = 17; // of what a chat says
const LETTER = 6.2; // points, more or less, of one of it
const AROUND = 90; // what is not for it in a sidebar
const ONLY = 46; // how high what chooses the agent is

/** The key of what draws a row. */
export const keyOf = ({ id, part, header }) => ["me", "settings"].includes(id) ? id : `${part ? "work" : "row"} ${part && header ? part : id}`;

const ringed = ({ chosen }) => chosen && { ring: true };
const optionsOf = ({ id }, where, side) => ["options", id, where, side];

const newsDot = (key, props) => dot("quiet", { key, label: "Something new", role: "status", ...props });

/** What folds and unfolds what a row has inside. */
export const turn = (id, isOpen) => row({ key: `turn ${id}`, w: 24, h: 24, radius: CORNER.small, center: true, group: true, hover: "hover", sinks: true, role: "button", label: "What is inside", expanded: Boolean(isOpen), do: ["unfold", id] }, arrow(isOpen, { size: 15, lit: "text" }));

/** What is at the end of a row: whether there is something new, and with the mouse over it, its options and what shows what it has inside. */
const tail = (item, side) => row({ minw: item.more ? 48 : 24, h: 24 },
  item.fresh && newsDot(`new in ${item.id}`, { unhovered: true, pin: [8.5, 4, null, null] }),
  row({ key: `acts ${item.id}`, pin: [0, 0, 0, null], hovered: true },
    !(item.empty && item.does) && act("more", "What to do with it", optionsOf(item, `more ${item.id}`, side), { key: `more ${item.id}` }),
    item.more && turn(item.id, item.unfolded)));

/** A field to write a name, in the place of the row that gets it. */
const namingRow = ({ naming, depth = 0 }) => row({ key: "naming row", h: ROW, pl: depth ? SIDE + depth * STEP + LEAD : 2, pr: 2, wide: true }, smallField("naming", naming, ["name"], ["unname"]));

function leadOf(app, item) {
  const { icon: own, depth, name } = item;
  if (depth) return undefined;
  if (own !== undefined) return own ? icon(own, { size: 15, color: "faint" }) : col({ w: 5, h: 5, radius: 3, round: true, fill: "faint" });
  return name.startsWith("@") ? avatar(app, name) : pictured(item.picture, icon(item.private ? "lock" : "hash", { size: 15, color: "faint" }), { isPrivate: item.private });
}

/** A channel, a person, a page, a favorite or a row of a view. */
function placeRow(app, item, how, side) {
  const { id, title, text: about, fresh, depth = 0 } = item;
  const look = how.current ? { fill: "raised", hover: "back", shadow: LOW } : { hover: "hover" };
  return row({
    key: `row ${id}`, h: ROW, pl: SIDE + depth * STEP, pr: 4, radius: CORNER.medium, wide: true, group: true, role: "button", label: title, ...look, ...ringed(how),
    do: ["row", id, side], ...(!(item.empty && item.does) && { alt: optionsOf(item, undefined, side) }), enter: "line",
  },
  row({ w: LEAD, center: true }, leadOf(app, item)), col({ w: GAP }),
  text(item.icon !== undefined || depth ? title : title.replace(/^[@#]/, ""), { size: 14, cut: true, shrink: true, help: title, color: how.current || fresh ? "text" : "quiet", lit: "text", weight: fresh ? 600 : how.current ? 500 : 400 }),
  row({ grow: 1, basis: 0, shrink: true, pl: about ? 8 : 0 }, about && text(about, { size: 12, color: how.current ? "text" : "quiet", lit: "text", cut: true, help: about })),
  tail(item, side));
}

/** What shows all of what a channel has. */
const moreRow = (item, how, side) => row({ key: keyOf(item), h: ROW, pl: SIDE + LEAD + GAP + (item.depth ?? 0) * STEP, pr: 8, gap: 6, radius: CORNER.medium, wide: true, hover: "hover", role: "button", label: item.title, ...ringed(how), do: ["row", item.id, side], group: true },
  text(item.title, { size: 12, color: "faint", lit: "text" }), text(item.count, { size: 12, color: "faint", tabular: true }));

/** What folds what is archived in a channel, or the rows of a state. */
const headerRow = (item, how, side) => row({ key: keyOf(item), h: ROW, pl: item.depth ? SIDE + LEAD + GAP + item.depth * STEP : SIDE, pr: SIDE, gap: 4, radius: CORNER.medium, wide: true, role: "button", label: item.title, expanded: !item.folded, ...ringed(how), do: ["row", item.id, side], group: true },
  arrow(!item.folded, { size: 13, lit: "text" }), text(item.title, { size: 12, weight: 600, color: "quiet", lit: "text" }), item.folded && text(item.count, { size: 12, weight: 500, color: "quiet", tabular: true, lit: "text", pl: 4 }));

/** The channel that has all the list. */
const rootRow = ({ id, name, title, alert, fresh }, how, side) => row({ key: `root ${id}`, h: ROW, pl: 2, pr: 4, radius: CORNER.medium, wide: true, ...(how.current && { fill: "raised", shadow: LOW }), ...ringed(how) },
  row({}, act("chevron-left", "Back", ["unfold", id], { key: "back to the channels" }), alert && badge(2, 2, { label: "Something new", role: "status", key: "new outside" })),
  row({ key: `row ${id}`, h: ROW, px: 6, radius: CORNER.medium, grow: 1, basis: 0, shrink: true, hover: "hover", role: "button", label: title, do: ["row", id, side], alt: optionsOf({ id }, undefined, side) }, text(title, { size: 14, weight: 600, cut: true, shrink: true, help: title })),
  fresh && row({ px: 6 }, newsDot(`new in ${id}`)),
  act("search", "Search inside", ["seek", { inside: id }, "inside"], { key: "search inside" }), act("plus", "New subchannel", ["seek", `${name}/`, "new inside"], { key: "new inside" }), act("more", "What to do with it", optionsOf({ id }, `more ${id}`, side), { key: `more ${id}` }));

/** The work of everybody, or of one. Where its part has no title, it has the options of the part. */
const onlyRow = (app, { id, tabs, leads }, how, side) => row({ key: "agents", h: ONLY, pt: 4, pb: 6, ...(how.over && { pr: 32 }), wide: true, group: true, chosen: how.chosen },
  row({ key: "whose work", grow: 1, basis: 0, shrink: true, scroll: "x", drags: true, gap: 2, role: "navigation", label: "Whose work" }, tabs.map(({ title, path, current, news }) => row({
    key: `agent ${path ?? "all"}`, h: 36, minw: 36, radius: 36 * CORNER.avatar, center: true, hover: current ? "back" : "hover", role: "tab", label: path ?? "Everybody", help: path ?? "Everybody", checked: Boolean(current), do: ["only", path ?? ""], ...(current && { fill: "raised", shadow: LOW, ...ringed(how) }),
  }, path ? avatar(app, path, 30) : text(title, { size: 13, weight: 500, color: current ? "text" : "quiet" }), news && badge(5, 5, { key: `needs ${path}`, label: `${path} needs you`, role: "status" })))),
  leads && row({ hovered: true }, act("more", "What to do with it", optionsOf({ id }, "more whose", side), { key: "more whose" })));

/** The conversation with an agent, in one line. */
const talkRow = ({ id, title, text: said, fresh }, how, side) => row({ key: `work ${id}`, enter: "line", h: ROW, px: SIDE, gap: 8, radius: CORNER.medium, wide: true, role: "button", label: `${title}: ${said}`, hover: how.current ? "back" : "hover", ...(how.current && { fill: "raised", shadow: LOW }), ...ringed(how), do: ["row", id, side], alt: optionsOf({ id }, undefined, side) },
  text(title, { size: 14, weight: 500, cut: true, shrink: true, help: title }), text(said, { size: 12.5, color: "quiet", cut: true, help: said, grow: 1, basis: 0, shrink: true }), fresh && newsDot(`yours ${id}`));

/** The work of an agent in a channel. What it asks for has two lines. */
function jobRow(app, { id, title, text: said, live, fresh, news, agent, progress }, how, side) {
  const about = plainText(said ?? "");
  const h = JOB + (fresh && about.length * LETTER > how.wide - AROUND ? LINE : 0);
  return row({ key: `work ${id}`, enter: "line", h, pl: SIDE, pr: 4, gap: 10, radius: CORNER.medium, wide: true, group: true, role: "button", label: `${title}: ${about}`, ...(how.current ? { fill: "raised", shadow: LOW } : news && how.isNearest && { fill: "waits" }), ...ringed(how), do: ["row", id, side], alt: optionsOf({ id }, undefined, side) },
    row({ w: LEAD, center: true, ...(isOver(progress) && { opacity: 0.55 }) }, agent ? avatar(app, agent) : icon("hash", { size: 15 })),
    col({ grow: 1, basis: 0, shrink: true },
      text(title, { size: 14, line: 19, weight: 500, cut: true, help: title, ...(isOver(progress) && { color: "quiet" }) }),
      about && text(about, { size: 12.5, line: LINE, color: "quiet", help: about, ...(h > JOB ? { wrap: true, lines: 2 } : { cut: true }) })),
    live && col({ unhovered: true, pr: 4, ...(about && { h: h - 12 }) }, text(lasted(app.now() - progress.since), { size: 12, line: 20, tabular: true, color: "quiet" })),
    fresh && row({ unhovered: true, pr: 4 }, newsDot(`yours ${id}`, news && { fill: "accent" })),
    row({ pin: [0, 4, 0, null], hovered: true }, live && act("stop", `Stop ${agent}`, ["halt", id], { size: 14, key: `stop ${id}` }), act("more", "What to do with it", optionsOf({ id }, `more ${id}`, side), { key: `more ${id}` })));
}

/**
 * What draws a row of a part, with the name of what begins with it. All of them say how high they are, because the program puts the next part below without waiting to see this one.
 * @param {any} app
 * @param {any} item as lists.js says
 * @param {{ current: boolean, chosen: boolean, before?: any, wide: number, isNearest?: boolean, over?: boolean }} how `before` is the row over it, `wide` its sidebar, `isNearest` whether nothing in the middle waits for the person, and `over` whether that is over the conversation, with its button on the line of the agents
 * @param {string} side where its part is
 */
export function rowsOf(app, item, how, side) {
  const { heading, header, before } = { ...item, ...how };
  if (item.naming) return [namingRow(item)];
  if (item.apart === "whose") return [onlyRow(app, item, how, side)];
  if (item.back) return [rootRow(item, how, side)];
  if (header) return [before ? col({ h: AIR + ROW, pt: AIR, wide: true }, headerRow(item, how, side)) : headerRow(item, how, side)];
  if (item.part === "chat") return [talkRow(item, how, side)];
  if (item.part) {
    const over = before && before.apart !== "whose" ? AIR : 0;
    return [heading && row({ key: `heading ${item.part}`, h: over + ROW, pt: over, px: SIDE, wide: true }, text(heading, { size: 12, weight: 600, color: "quiet", role: "heading" })), jobRow(app, item, how, side)].filter(Boolean);
  }
  if (item.does && !item.apart && !item.listed) return [moreRow(item, how, side)];
  return [placeRow(app, item, how, side)];
}
