/** The two sidebars, with the parts that the person puts in each one, and what is between them. How the parts move is in the program. */
import { FRAME, shownName } from "guri/ui";
import { CORNER, FLOATING, ROW, SPACE, arrow, avatar, act, callsMark, col, edge, iconButton, part, row, text } from "./elements.js";
import { rowsOf } from "./rows.js";

export const LIGHTS = 80; // what the buttons of the window take
export const DRAWER = 300; // how wide the right sidebar is over the conversation

const NAMES = { left: "The left sidebar", right: "The right sidebar" };
const bodyName = (id) => `body ${id}`;

/** What is below the title of the part in front, with the height of each row. */
export function bodyOf(app, shift, { rows, note, failed, isShort, front, bare, heads: [{ id: head } = {}] }, { rows: all, current, chosen, isNearest }, side, width, over) {
  const drawn = rows.flatMap((item, i) => rowsOf(app, item, { current: all.indexOf(item) === current, chosen: all.indexOf(item) === chosen, before: rows[i - 1], wide: width, isNearest, over }, side).map((node, at, { length }) => ({ ...node, ...(item.leads && !node.alt && { alt: ["options", item.id, undefined, side] }), ...(at === length - 1 && shift.of(item, side, front, i)) }))); // the name over a row does not move with it
  if (note) drawn.push(row({ key: `note of ${front}`, h: ROW, px: 8, wide: true }, text(note, { size: 13, color: failed ? "bad" : "quiet", cut: true, shrink: true, help: note })));
  if (note && bare) drawn.push({ ...drawn.pop(), alt: ["options", head, undefined, side] });
  if (isShort && drawn.length) drawn.push({ ...drawn.pop(), nears: ["grow"] });
  return drawn;
}

const openedBefore = new Map(); // how many rows of each list were open, the last time

/** One place of a sidebar: a part, or some that are together. `body` is shown apart, so the program still has it while the part folds. */
function groupNode(app, shift, group, list, side, width, over) {
  const { ids, heads, front, titled, bare, folded, most } = group;
  const drawn = folded ? [] : bodyOf(app, shift, group, list, side, width, over);
  const opened = group.rows.filter((one) => one.unfolded || (one.header && !one.folded)).length;
  const rows = opened < openedBefore.get(front) ? drawn.map((one) => ({ ...one, lasts: 120 })) : drawn; // what folds closes sooner than a row changes its place
  openedBefore.set(front, opened);
  const nodes = heads.map((head) => ({
    t: "head", key: head.id, id: head.of, label: head.title, icon: head.icon, list: titled, joins: shift.joins(head.of), favors: shift.favors(head.of), news: head.news, calls: head.notifies, count: head.count || undefined, role: "button", expanded: head.folded === undefined ? undefined : !head.folded,
    here: !bare && list.rows.indexOf(head) === list.current, ring: !bare && list.rows.indexOf(head) === list.chosen, do: ["part", head.of], alt: ["options", head.id, undefined, side], ...shift.title(head.of, ids),
  }));
  const main = heads.find(({ front: isFront }) => isFront);
  const tail = row({ hovered: true }, act("more", `More of ${main.title}`, ["options", main.id, `more ${front}`, side], { key: `more ${front}`, size: 16 }));
  return { body: rows, node: { t: "group", key: `group ${ids[0]}`, front, titled, ...(bare && { bare }), open: !folded, opened, ...(most && { most }), under: shift.under(ids) || undefined, rows: rows.map(({ h }) => h), tail, in: [...nodes, ...(folded ? [] : [part(bodyName(front))])] } };
}

/**
 * @param {any} app
 * @param {"left" | "right"} side
 * @param {any} list what navigation.sidebar() says
 * @param {{ width: number, moves: boolean, over: boolean, show: (name: string, tree: any) => void, shift: any, isMenu: boolean, isCalled: boolean }} how `isCalled` says that something in another workspace notifies the person, `moves` whether its rows are the ones of before, in another place. The right one can be `over` the conversation
 */
export function sideTree(app, side, list, { width, moves, over, show, shift, isMenu, isCalled }) {
  const { groups, rows, chosen } = list;
  const isLeft = side === "left";
  const made = groups.map((group) => groupNode(app, shift, group, list, side, width, over));
  const hasFaces = groups[0]?.bare && groups[0].front === "agents";
  const isLined = groups[0] && (!groups[0].bare || groups[0].front === "agents"); // its first title, or the avatars without one, is on the line of the header
  const hides = over && iconButton("panel-right", "Hide the right sidebar", ["side", "right"]);
  for (const { body, node: { front, open } } of made) if (open) show(bodyName(front), col({ moves, gap: SPACE, wide: true }, body));
  const panel = col({ key: over ? side : `panel ${side}`, w: width, ...(over && { tall: true }), fill: over ? "floating" : "side", ...(over ? { shadow: FLOATING } : { grow: 1, radius: CORNER.large, shadow: "panel" }), role: isLeft ? "navigation" : "complementary", label: NAMES[side] },
    row({ h: isLeft || (over && !isLined) ? 52 : hasFaces ? 5 : 10,
      pl: isLeft ? LIGHTS - FRAME - 8 : 8, pr: 10, wide: true, drag: true }, isLeft && row({ key: "home", h: 28, px: 8, radius: CORNER.medium, hover: "hover", role: "button", label: "guri", do: ["home"] }, text("guri", { size: 15, weight: 650, track: -0.01 })), !isLined && hides && [col({ grow: 1 }), hides]),
    { t: "places", side, in: made.map(({ node }) => node) },
    isLeft && row({ px: 10, pt: 6, pb: 8, gap: 4, wide: true }, row({ key: "me", h: 40, px: 8, gap: 9, radius: CORNER.medium, grow: 1, basis: 0, shrink: true, hover: "hover", role: "button", label: shownName(app, app.state.person), do: ["me"], ...(rows[chosen]?.apart === "me" && { ring: true }) },
      avatar(app, app.state.person, 26), text(shownName(app, app.state.person), { grow: 1, basis: 0, shrink: true, weight: 500, cut: true }), isCalled && callsMark("calls of others", { label: "Something for you in another workspace" }), arrow(isMenu, { size: 15 })), iconButton("sliders", "Settings", ["settings"], { key: "settings", ...(rows[chosen]?.apart === "settings" && { ring: true }) })),
    isLined && hides && row({ key: "hides", pin: [12, 10, null, null] }, hides));
  return over ? panel : col({ key: side, w: width + FRAME, tall: true, py: FRAME, ...(isLeft && { pl: FRAME }) }, panel, edge(side));
}
