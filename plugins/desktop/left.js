/** The left sidebar: the channels, the people and the agents. */
import { smallField } from "./naming.js";
import { LOW, act, avatar, col, dot, edge, icon, row, text } from "./elements.js";

export const LIGHTS = 80; // what the buttons of the window take

const SECTIONS = {
  channels: { title: "Channels", hint: "Go to or create a channel", start: "#" },
  direct: { title: "Direct messages", hint: "Write to somebody", start: "@" },
};

function section(name) {
  const { title, hint, start } = SECTIONS[name];
  return row({ key: `section ${name}`, enter: "line", h: 28, pl: 8, pr: 4, wide: true, between: true }, text(title, { size: 12, weight: 600, color: "quiet" }), act("plus", hint, ["seek", start, `new ${name}`], { key: `new ${name}` }));
}

/** What opens in the center. */
const linkRow = ({ id, title, icon: sign, news }, { current, chosen }) => row({ key: `row ${id}`, h: 32, px: 8, gap: 8, radius: 8, wide: true, hover: current ? "selected" : "hover", role: "link", label: title, ...(current && { fill: "selected" }), ...(chosen && { ring: true }), do: ["row", id], group: true },
  row({ w: 20, center: true }, icon(sign ?? "sliders", { color: "faint" })), text(title, { grow: 1, weight: current ? 500 : 400, color: current ? "text" : "quiet", lit: "text" }), news && dot("accent", { label: "Something new", role: "status", key: `new in ${id}` }));

function channelRow(app, item, { current, chosen }) {
  const { id, name, title, depth = 0, more, unfolded, naming, unseen, news } = item;
  if (naming) return row({ key: "naming row", enter: "line", h: 32, px: 2, wide: true }, smallField("naming", naming, ["name"], ["unname"]));
  const fresh = unseen > 0 || (news && !unfolded);
  const lead = depth ? undefined : name.startsWith("@") ? avatar(app, name) : row({ w: 20, center: true }, icon(item.private ? "lock" : "hash", { size: 15, color: "faint" }));
  const look = current ? "selected" : "hover";
  const node = row({
    key: `row ${id}`, ...(!depth && { enter: "line" }), h: depth ? 28 : 32, pl: depth ? 22 : 8, radius: 8, wide: true, group: true, role: "button", label: title,
    hover: look, ...(current && { fill: look }), ...(chosen && { ring: true }), do: ["row", id], ...(!item.empty && { alt: ["options", id, undefined, "left"] }),
  },
  lead && row({ pr: 8 }, lead),
  text(depth ? title : title.replace(/^[@#]/, ""), { size: depth ? 13.5 : 14, pr: 12, cut: true, grow: 1, basis: 0, shrink: true, color: fresh || current ? "text" : "quiet", lit: "text", weight: current ? 500 : fresh ? 600 : 400 }),
  // Over a name that is long, which has all the row while the mouse is not there.
  row({ pin: [depth ? 2 : 4, fresh ? 23 : 4, null, null], radius: 6, fill: "side", hovered: true }, row({ radius: 6, fill: look }, !item.empty && act("more", "What to do with it", ["options", id, `more ${id}`, "left"], { key: `more ${id}`, helpkeys: ["⌃O"] }), more && act("chevron-right", "What is inside", ["unfold", id], { expanded: Boolean(unfolded), turn: unfolded ? 90 : 0, helpkeys: ["→"] }))),
  fresh && row({ pl: 4, pr: 8 }, dot("accent", { label: "Something new", role: "status", key: `new in ${id}` })));
  return depth ? row({ key: `inside ${id}`, enter: "line", pl: depth * 14, wide: true }, node) : node;
}

/** @param {any} app @param {any} list what navigation.sidebar() says @param {number} width @param {boolean} moves whether it is the same list as before @param {string} home the keys that go to the start screen */
export function leftTree(app, { rows, current, chosen }, width, moves, home) {
  const places = rows.filter(({ apart }) => !apart);
  const isDirect = ({ name }) => name.startsWith("@");
  const at = places.findIndex(isDirect) < 0 ? places.length : places.findIndex(isDirect);
  const how = (item) => ({ current: rows.indexOf(item) === current, chosen: rows.indexOf(item) === chosen });
  const draw = (item) => channelRow(app, item, how(item));
  const isChosen = (apart) => rows[chosen]?.apart === apart && { ring: true };
  return col({ key: "left", w: width, tall: true, pr: 1, fill: "side", sides: [0, 1, 0, 0], role: "navigation", label: "Channels" },
    row({ h: 52, pl: LIGHTS - 8, pr: 10, wide: true, drag: true }, row({ key: "home", h: 28, px: 8, radius: 8, hover: "hover", role: "button", label: "guri", help: "Go to the start screen", helpkeys: [home], do: ["home"] }, text("guri", { size: 15, weight: 650, track: -0.01 }))),
    col({ px: 10, pb: 10, wide: true }, rows.filter(({ apart }) => apart === "link").map((item) => linkRow(item, how(item)))),
    col({ key: "channels", moves, scroll: "y", grow: 1, basis: 0, px: 10, pb: 10, wide: true }, section("channels"), places.slice(0, at).map(draw), col({ h: 14 }), section("direct"), places.slice(at).map(draw)),
    row({ px: 10, wide: true }, row({ key: "search", h: 32, px: 10, gap: 8, radius: 8, wide: true, fill: "raised", border: "line", edge: "strong", shadow: LOW, role: "button", label: "Go to or create…", do: ["seek", "", "search"], ...isChosen("search") },
      icon("search", { size: 15 }), text("Go to or create…", { color: "quiet" }))),
    row({ px: 8, pt: 6, pb: 8, wide: true }, row({ key: "me", h: 40, px: 8, gap: 9, radius: 9, wide: true, hover: "hover", role: "button", label: app.state.person, do: ["me"], ...isChosen("me") },
      avatar(app, app.state.person, 26), text(app.state.person, { grow: 1, weight: 500 }), icon("chevrons-up-down", { size: 15 }))),
    edge("left"));
}
