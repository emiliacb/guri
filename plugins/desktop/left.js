/** The left sidebar: the channels, the people and the agents. */
import { smallField } from "./naming.js";
import { FLOATING, act, avatar, col, dot, edge, icon, row, text } from "./elements.js";

export const LIGHTS = 80; // what the buttons of the window take

const TITLE = 28; // how high it is
const GAP = 14; // between the channels and the private conversations
const STEP = 14; // of each level
const BLOCK = "#fdfcfb|#1c1a18"; // behind the channel that has all the list

const SECTIONS = {
  channels: { title: "Channels", hint: "Go to or create a channel", start: "#" },
  direct: { title: "Direct messages", hint: "Write to somebody", start: "@" },
};

function section(name) {
  const { title, hint, start } = SECTIONS[name];
  return row({ key: `section ${name}`, enter: "line", h: TITLE, pl: 8, pr: 4, wide: true, between: true }, text(title, { size: 12, weight: 600, color: "quiet" }), act("plus", hint, ["seek", start, `new ${name}`], { key: `new ${name}` }));
}

const isDirect = ({ name }) => name.startsWith("@");
const cutOf = (places) => { const at = places.findIndex(isDirect); return at < 0 ? places.length : at; };
const heightOf = ({ depth, does, outline }) => does && !outline ? 24 : depth ? 28 : 32;
/** The rows that move with the list. */
export const placesOf = (rows) => rows.filter(({ apart, back, bottom }) => !apart && !back && !bottom);

/** Where each row is in its list, and the title of the private conversations, or without titles if they are of a `root`. @returns {{ tops: { top: number, height: number }[], title: { top: number, height: number } }} */
export function heightsOf(places, root = false) {
  const cut = root ? places.length : cutOf(places);
  let top = root ? 0 : TITLE;
  const title = { height: TITLE };
  const tops = places.map((place, i) => {
    if (i === cut) top = (title.top = top + GAP) + TITLE;
    const height = heightOf(place);
    top += height;
    return { top: top - height, height };
  });
  title.top ??= top + GAP;
  return { tops, title };
}

/** What opens in the center. */
const linkRow = ({ id, title, icon: sign, news, adds }, { current, chosen }) => row({ key: `row ${id}`, h: 32, pl: 8, pr: adds ? 4 : 8, gap: 8, radius: 8, wide: true, hover: current ? "selected" : "hover", role: "link", label: title, ...(current && { fill: "selected" }), ...(chosen && { ring: true }), do: ["row", id], group: true },
  row({ w: 20, center: true }, icon(sign ?? "sliders", { color: "faint" })), text(title, { grow: 1, weight: current ? 500 : 400, color: current ? "text" : "quiet", lit: "text" }), news && dot("accent", { label: "Something new", role: "status", key: `new in ${id}` }),
  adds && act("plus", "New page", ["adds"], { key: "new page" }));

/** A row below the one that it is inside of, with a line for each level that comes from the icon of the first one. */
const nested = ({ id, depth }, node) => row({ key: `inside ${id}`, enter: "line", pl: 8 + depth * STEP, wide: true },
  Array.from({ length: depth }, (_, i) => col({ pin: [0, null, 0, 18 + i * STEP], w: 1, fill: "strong" })), node);

/** A quiet row that shows more: all of what a channel has, or what is archived in it. */
const moreRow = (item, { chosen }, lead) => nested(item, row({ key: `row ${item.id}`, h: heightOf(item), px: 14, gap: 6, radius: 8, wide: true, hover: "hover", role: "button", label: item.title, ...(item.header && { expanded: !item.folded }), ...(chosen && { ring: true }), do: ["row", item.id], group: true },
  lead, text(item.title, { size: 12, color: "faint", lit: "text", ...(item.header && { weight: 600 }) }), (!item.header || item.folded) && text(item.count, { size: 12, color: "faint", tabular: true })));

/** The channel that has all the list. */
const rootRow = ({ id, name, title, alert, unseen }, { current, chosen }) => row({ key: `root ${id}`, h: 36, pl: 6, pr: 4, radius: 8, wide: true, ...(current && { fill: "selected" }), ...(chosen && { ring: true }) },
  row({}, act("chevron-left", "Back", ["unfold", id], { key: "back to the channels", helpkeys: ["←"] }), alert && row({ pin: [0, 0, null, null], pad: 2, radius: 6, fill: BLOCK }, dot("accent", { label: "Something new", role: "status", key: "new outside" }))),
  row({ key: `row ${id}`, h: 32, px: 6, radius: 8, grow: 1, basis: 0, shrink: true, hover: "hover", role: "button", label: title, do: ["row", id], alt: ["options", id, undefined, "left"] }, text(title, { size: 14, weight: 600, cut: true, shrink: true })),
  unseen > 0 && row({ px: 6 }, dot("accent", { label: "Something new", role: "status", key: `new in ${id}` })),
  act("search", "Search inside", ["seek", { inside: id }, "inside"], { key: "search inside" }), act("plus", "New subchannel", ["seek", `${name}/`, "new inside"], { key: "new inside" }), act("more", "What to do with it", ["options", id, `more ${id}`, "left"], { key: `more ${id}`, helpkeys: ["⌃O"] }));

function channelRow(app, item, { current, chosen, carried, marked, ground = "side" }) {
  const { id, name, title, depth = 0, more, unfolded, naming, unseen, news } = item;
  const inside = (node) => depth ? nested(item, node) : node;
  if (naming) return inside(row({ key: "naming row", enter: "line", h: 32, px: 2, wide: true }, smallField("naming", naming, ["name"], ["unname"])));
  const fresh = unseen > 0 || (news && !unfolded);
  const lead = depth ? undefined : name.startsWith("@") ? avatar(app, name) : row({ w: 20, center: true }, icon(item.private ? "lock" : "hash", { size: 15, color: "faint" }));
  const look = current ? "selected" : "hover";
  const node = row({
    key: `row ${id}`, ...(!depth && { enter: "line" }), h: heightOf(item), pl: depth ? 14 : 8, radius: 8, wide: true, group: true, role: "button", label: title,
    ...(!carried && { hover: look }), ...(current && { fill: look }), ...(chosen && { ring: true }), do: item.outline ? ["center", "follow", id] : ["row", id], ...(!item.empty && { alt: ["options", id, undefined, "left"], ...(!item.apart && { shifts: ["shift", id] }) }),
    ...(carried && { y: carried.by, fill: "raised", shadow: FLOATING }),
  },
  marked && col({ pin: marked === "before" ? [-1, 6, null, 6] : [null, 6, -1, 6], h: 2, radius: 1, fill: "accent" }),
  lead && row({ pr: 8 }, lead),
  text(depth ? title : title.replace(/^[@#]/, ""), { size: depth ? 13.5 : 14, pr: 12, cut: true, grow: 1, basis: 0, shrink: true, color: fresh || current ? "text" : "quiet", lit: "text", weight: current ? 500 : fresh ? 600 : 400 }),
  (item.pinned || carried?.timer) && row({ pr: 8 }, icon("pin", { size: 12, color: carried?.pins ? "accent" : "faint" })),
  // Over a name that is long, which has all the row while the mouse is not there.
  !carried && row({ pin: [depth ? 2 : 4, fresh ? 23 : 4, null, null], radius: 6, fill: ground, hovered: true }, row({ radius: 6, fill: look }, !item.empty && act("more", "What to do with it", ["options", id, `more ${id}`, "left"], { key: `more ${id}`, helpkeys: ["⌃O"] }), more && act("chevron-right", "What is inside", ["unfold", id], { expanded: Boolean(unfolded), turn: unfolded ? 90 : 0, helpkeys: ["→"] }))),
  fresh && row({ pl: 4, pr: 8 }, dot("accent", { label: "Something new", role: "status", key: `new in ${id}` })));
  return inside(node);
}

/** The links of the views, and below the one of a wiki its pages and the headings of the one that is open. Only the pages scroll if they are many. */
function links(app, rows, how) {
  const items = rows.filter(({ apart }) => apart === "link" || apart === "page");
  const draw = (item) => item.apart === "link" ? linkRow(item, how(item)) : [item.starts && row({ h: 30, pl: 22, pt: 4, wide: true }, text(item.starts, { size: 12, weight: 600, color: "quiet" })), channelRow(app, item, how(item))];
  const pages = items.filter(({ apart }) => apart === "page");
  const views = items.filter(({ apart }) => apart === "link").map(draw);
  if (pages.length) views.splice(items.findIndex(({ adds }) => adds) + 1, 0, col({ key: "tree", wide: true, scroll: "y", maxh: 360 }, pages.map(draw)));
  return col({ key: "links", px: 10, pb: 10, wide: true }, views);
}

/** @param {any} app @param {any} list what navigation.sidebar() says @param {number} width @param {boolean} moves whether it is the same list as before @param {string} home the keys that go to the start screen @param {any} [carried] the row that the mouse has, as shift.js says */
export function leftTree(app, { rows, current, chosen, isShort }, width, moves, home, carried) {
  const places = placesOf(rows);
  const at = cutOf(places);
  const root = rows.find(({ back }) => back);
  const markOf = (i) => !carried || carried.timer ? undefined : i === carried.over && places[i].id !== carried.id ? "before" : i === places.length - 1 && carried.over === places.length ? "after" : undefined;
  const how = (item) => ({ carried: item.id === carried?.id ? carried : undefined, marked: markOf(places.indexOf(item)), current: rows.indexOf(item) === current, chosen: rows.indexOf(item) === chosen, ...(root && { ground: BLOCK }) });
  const draw = (item) => item.does ? moreRow(item, how(item)) : item.header ? moreRow(item, how(item), icon("chevron-right", { size: 13, turn: item.folded ? 0 : 90 })) : channelRow(app, item, how(item));
  const list = (key, props, ...children) => col({ key, moves, scroll: "y", px: root ? 6 : 10, wide: true, ...props }, children);
  const bottom = rows.filter((one) => one.bottom);
  return col({ key: "left", w: width, tall: true, pr: 1, fill: "side", sides: [0, 1, 0, 0], role: "navigation", label: "Channels" },
    row({ h: 52, pl: LIGHTS - 8, pr: 10, wide: true, drag: true }, row({ key: "home", h: 28, px: 8, radius: 8, hover: "hover", role: "button", label: "guri", help: "Go to the start screen", helpkeys: [home], do: ["home"] }, text("guri", { size: 15, weight: 650, track: -0.01 }))),
    links(app, rows, how),
    root ? row({ grow: 1, basis: 0, px: 4, wide: true, middle: false }, col({ key: "block", grow: 1, basis: 0, tall: true, radius: 10, fill: BLOCK },
      col({ px: 6, pt: 4, wide: true }, rootRow(root, how(root))),
      list(`channels in ${root.id}`, { grow: 1, basis: 0, pb: 10, ...(isShort && { scrolled: ["grow"], far: true }) }, places.map(draw)),
      bottom.length > 0 && list("archived", { maxh: 240, py: 6 }, bottom.map(draw))))
      : list("channels", { grow: 1, basis: 0, pb: 10 }, section("channels"), places.slice(0, at).map(draw), col({ h: GAP }), section("direct"), places.slice(at).map(draw)),
    row({ px: 8, pt: 6, pb: 8, wide: true }, row({ key: "me", h: 40, px: 8, gap: 9, radius: 9, wide: true, hover: "hover", role: "button", label: app.state.person, do: ["me"], ...(rows[chosen]?.apart === "me" && { ring: true }) },
      avatar(app, app.state.person, 26), text(app.state.person, { grow: 1, weight: 500 }), icon("chevrons-up-down", { size: 15 }))),
    edge("left"));
}
