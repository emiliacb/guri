/** What is in the center: a list or a board of a plugin, or what was changed before. */
import { ADDS, linesOf as changedLines, foldedText, isChange, lasted, partId, plainText } from "guri/ui";
import { linesOf } from "./chats.js";
import { CORNER, FLOATING, LOW, SPACE, act, arrow, avatar, button, col, dot, icon, row, text } from "./elements.js";
import { imageNode, markdownNodes } from "./markdown.js";

const COLUMN = 140; // of a board, at least. A narrower window goes through them
const PICTURE = { width: 420, height: 150 }; // of a card, at most

export const titled = (words) => words.charAt(0).toUpperCase() + words.slice(1);

export const WIDTH = 640; // as .page in the browser
const PAGE = { scroll: "y", grow: 1, basis: 0, wide: true, middle: true, px: 20, pt: 36, pb: 44 };

/** The first action is a click, and the others have a button. All of them are in one box. */
function rowNode({ id, title, text: about, actions, news, depth }, first, last, isChosen, moves) {
  const radius = [first, first, last, last].map((is) => is ? CORNER.large - 1 : 0);
  return row({ key: `row ${id}`, radius, minh: last ? 56 : 57, pt: 9, pb: last ? 9 : 10, pl: 14, pr: news ? 14 : 10, wide: true, ...(!last && { sides: [0, 0, 1, 0] }), ...(actions.length && { ...moves, hover: "hover", role: "button", label: title, do: ["center", "run", id, 0], alt: ["options", id, undefined, "center"] }) }, isChosen && col({ pin: [0, 0, last ? 0 : 1, 0], radius, ring: true }),
    col({ gap: 2, grow: 1, basis: 0, shrink: true, ...(depth && { pl: 18 * depth }) }, text(title, { weight: 500, cut: true }), about && text(about, { size: 13, tabular: true, color: "quiet", wrap: true })),
    row({ gap: 6, pl: 14, pr: news ? 10 : 0 }, actions.slice(1).map((action, i) => button(titled(action.title), ["center", "run", id, i + 1], "", { small: true, key: `${action.title} ${id}` }))),
    news && dot("quiet", { label: "Something new", role: "status" }));
}

/** A row that is a single line, with its columns at the right and its menu, which a press with the other button opens too. The mouse `moves` it into another one, or to the favorites. */
function lineNode({ id, title, icon: kind, facts, at, depth, held, aimed }, isChosen, moves) {
  const column = (words, w) => row({ w, minw: w, end: true }, words && text(words, { size: 13, tabular: true, color: "quiet", cut: true, shrink: true }));
  const more = `more ${id}`;
  return row({ key: `row ${id}`, radius: CORNER.medium, h: 34, gap: 8, pl: 8 + 22 * depth, pr: 4, wide: true, group: true, hover: "hover", ring: isChosen, ...(aimed && { fill: "hover" }), ...(held && { opacity: 0.4 }), ...moves, role: "button", label: title, do: ["center", "run", id, 0], alt: ["options", id, undefined, "center"] },
    icon(kind, { size: 16 }),
    row({ grow: 1, basis: 0, shrink: true }, text(title, { weight: 500, cut: true, shrink: true })),
    facts.map((fact) => column(fact, 84)), column(at, 104),
    row({ w: 24, minw: 24, h: 24 }, row({ pin: [0, 0, 0, null], hovered: true }, act("more", "What to do with it", ["options", id, more, "center"], { key: more }))));
}

export const said = ({ note, failed }, props) => note && text(note, { ...(failed ? { size: 13, color: "bad" } : { color: "quiet" }), wrap: true, role: "status", ...props });

/** @param {(id: any) => any} movesOf what the mouse can do with a line: take it, or leave another one in it */
export function listTree({ title, rows, about, adds, ...view }, chosen, movesOf) {
  const groups = [];
  for (const one of rows) if (one.header || !groups.length) groups.push({ name: one.header, rows: one.header ? [] : [one] }); else groups.at(-1).rows.push(one);
  return col({ key: "list", ...PAGE }, col({ maxw: WIDTH, wide: true },
    row({ gap: 12, wide: true }, row({ grow: 1, basis: 0, shrink: true }, text(title, { size: 20, line: 27, weight: 600, track: -0.02, role: "heading" })), adds.map(({ title: name, key }) => button(titled(name), ["center", "follow", ADDS, key], "", { small: true, icon: "plus", key: `${ADDS} ${key}`, ring: chosen === ADDS }))),
    about && text(about, { size: 13, color: "quiet", wrap: true, pt: 4 }), col({ h: about ? 14 : 20 }), said(view),
    groups.map((group, i) => [group.name && text(titled(group.name), { size: 13, weight: 600, color: "quiet", pt: i || view.note ? 22 : 2, pb: 6 }), group.rows[0]?.icon ? group.rows.map((one) => lineNode(one, one.id === chosen, movesOf(one.id))) : col({ key: `group ${group.name}`, wide: true, border: "line", radius: CORNER.large, fill: "lying", pad: 1 }, group.rows.map((one, i) => rowNode(one, !i, i === group.rows.length - 1, one.id === chosen, movesOf(one.id))))])));
}

function cardNode(app, { id, title, text: about, note, agent, mark, since, live, needs, held, image, link, actions }, isChosen, isDone, carries) {
  return col({ key: `card ${id}`, wide: true, px: 13, pt: 11, pb: 12, gap: 6, radius: CORNER.large, fill: needs ? "waits" : "lying", hover: "hover", ring: isChosen, shadow: held ? FLOATING : LOW, ...(carries && { carries }), role: "button", label: title, ...(actions.length && { do: ["center", "run", id, 0] }) },
    row({ gap: 8, wide: true }, agent && avatar(app, agent, 20, isDone && { opacity: 0.55 }), text(title, { line: 19.6, weight: 500, cut: true, grow: 1, basis: 0, shrink: true, ...(isDone && { color: "quiet" }) }), live && since ? text(lasted(app.now() - since), { size: 12, line: 16.8, tabular: true, color: "quiet" }) : mark && dot("quiet", { label: "It needs you", role: "status" })),
    about && text(about, { size: 13, line: 18.2, color: "quiet", wrap: true, anywhere: true, pretty: true }),
    note && text(plainText(note), { size: 13, line: 18.2, wrap: true, anywhere: true, pretty: true, lines: 3 }),
    image && imageNode(app, image.name, image.size, `image ${id}`, PICTURE), link && text(link, { size: 13, line: 18.2, color: "quiet", cut: true }));
}

/**
 * Where a card can be left among the ones of a column, with what is drawn there. It goes before the one that is `at` that place, or after it when it is left in the lower half, and `side` is where the line is if that does not count.
 * @param {{ i: number, title: string, isByHand: boolean }} column by its number. In an order that is not by hand, only its own cards have a place in it
 */
const placeNode = ({ i, title, isByHand }, at, { side, ...props }, ...inside) => col({ wide: true, ...props, takes: ["center", "move", i], place: { column: i, in: `column ${title}`, at, any: isByHand, side } }, inside);

/** @param {number} room how wide the place where it goes is @param {boolean} moves whether it is the same board as before @param {any} [clear] the button after what is said when it has no cards */
export function boardTree(app, { columns, filters, ...view }, chosen, room, moves, clear) {
  if (view.note) return col({ grow: 1, wide: true, px: 20, py: 18 }, row({ gap: 10, wide: true }, said(view, { shrink: true }), clear));
  const fits = room >= columns.length * (COLUMN + 14) + 26;
  const inside = room - 40;
  const whole = inside < 378 ? 1 : inside < 532 ? 2 : 3; // and a half of the next one, so it is known that there are more
  const wide = Math.max(COLUMN, (inside - 14 * whole) / (whole + 0.5));
  return col({ key: "board", moves, px: 20, pt: 18, pb: 14, grow: 1, basis: 0, wide: true, scroll: fits ? "y" : "xy", drags: !fits }, row({ middle: false, gap: 14, ...(fits && { wide: true }) }, columns.map(({ title, cards, drop }, i) => {
    const place = (at, props, inside) => filters ? placeNode({ i, title, isByHand: filters.sort === "hand" }, at, props, inside) : col({ wide: true, ...props }, inside);
    return col({ key: `column ${title}`, pad: 8, pb: cards.length ? 4 : 8, radius: CORNER.large, fill: "sunk", ...((drop || filters) && { takes: ["center", "move", i] }), ...(fits ? { grow: 1, basis: 0, shrink: true } : { w: wide, minw: wide }) },
      place(0, { pb: 4, side: "under" }, row({ gap: 6, px: 4, baseline: true, middle: false }, text(title, { size: 13, weight: 600, color: "quiet", role: "heading" }), cards.length > 0 && text(cards.length, { size: 10.8333, tabular: true, color: "quiet" }))),
      col({ key: `cards ${title}`, wide: true }, cards.length ? cards.map((card, at) => place(at, { key: `place ${card.id}`, enter: "card", py: 4 }, cardNode(app, card, card.id === chosen, i === columns.length - 1, (drop || filters) && { to: "center", id: card.id, column: i, at }))) : text("Nothing", { size: 13, color: "quiet", px: 4, py: 4 })),
      cards.length > 0 && place(cards.length, { grow: 1, side: "over" }));
  })));
}

export function profileTree(app, { name, called, role, about, does, doing, idle }, chosen) {
  return col({ key: "profile", ...PAGE }, col({ maxw: WIDTH, wide: true, gap: 14 },
    row({}, button("Back", ["center", "leave"], "", { small: true, sign: 14, icon: "chevron-left", key: "go back" })),
    row({ gap: 12 }, avatar(app, name, 34), col({ shrink: true }, text(called, { size: 20, line: 27, weight: 600, role: "heading", wrap: true, anywhere: true }), text(role, { color: "quiet" }))),
    does.length > 0 && row({ gap: 8 }, does.map(({ id, title }) => button(title, ["center", id, name], "", { small: true, key: id }))),
    col({ gap: 6, wide: true }, text("Doing now", { size: 13, weight: 600, color: "quiet", role: "heading" }),
      doing.length ? linesOf(app, doing, doing.find(({ id }) => `chat ${id}` === chosen)?.id) : text(idle, { color: "quiet" })),
    text(about, { size: 15, line: 22.5, wrap: true, anywhere: true, pretty: true })));
}

/** Some lists of pages next to each other: each one with what is said of it. */
export const listsNode = (lists, chosen) => row({ middle: false, flow: true, gap: 24, wide: true }, lists.map(({ title: name, rows }, list) => col({ grow: 1, basis: 260, shrink: true }, col({ pb: 6 }, text(name, { size: 12, weight: 600, color: "quiet" })),
  rows.map(({ title, text: about }, i) => row({ key: `row ${list} ${i}`, gap: 10, py: 3, radius: CORNER.mark, wide: true, group: true, role: "button", label: title, ...(chosen === `row ${list} ${i}` && { ring: true }), do: ["center", "follow", `row ${list} ${i}`] },
    text(title, { size: 13, cut: true, shrink: true, ...(about && { maxw: 150 }) }), about && text(about, { size: 13, color: "quiet", cut: true, grow: 1, basis: 0, shrink: true }))))));

/** What the column has, where there is no room for one, or what is said beside it. */
export function placesTree(view, chosen, rows) {
  const makes = view.adds.map(({ title }) => row({}, button(titled(title), ["center", "follow", ADDS], "", { small: true, icon: "plus", key: ADDS, ring: chosen === ADDS })));
  if (view.start) {
    const all = [text(view.title, { size: 28, line: 33.6, weight: 600, track: -0.022, role: "heading" }), said(view), makes, listsNode(view.start, chosen)];
    const below = !view.isBeside && [view.under && row({ px: 12, pt: 24, pb: 6 }, text(view.under, { size: 12, weight: 600, color: "quiet" })), rows()];
    return col({ key: "list", ...PAGE, px: 8, pt: 52 }, col({ maxw: 624, wide: true }, col({ px: 12, wide: true, gap: 20 }, all), below)); // the icon of a row is 12 points inside it, and starts where a page does
  }
  return view.isBeside ? col({ grow: 1, wide: true, px: 20, py: 18, gap: 12 }, said(view), makes)
    : col({ key: "list", ...PAGE, pt: 10 }, col({ maxw: WIDTH, wide: true, gap: SPACE }, said(view, { px: 8, py: 8 }), makes, rows()));
}

/** The data of the row that is open, over its conversation. */
export function besideTree({ about, groups, actions, hides }, chosen, narrow, isCornered) {
  const line = (props, ...inside) => row({ flow: true, gap: 16, wide: true, ...props }, inside);
  const fact = ([name, value], i) => row({ key: `fact ${i}`, gap: 6 }, text(name, { size: 13, color: "quiet" }), text(value, { size: 13, tabular: true, wrap: true }));
  const acts = row({ gap: 6, ...(narrow && { flow: true, wide: true }) }, actions.map(({ title, key }) => button(titled(title), ["center", "follow", "beside", key], "", { small: true, key: `${title} beside` })));
  const name = text(about, { size: 15, line: 22, weight: 600, wrap: true, role: "heading", lines: 2, ...(!narrow && { grow: 1, basis: 0, shrink: true }) });
  return col({ key: "about it", wide: true, gap: 6, pl: isCornered ? 58 : 20, pr: 20, pt: 12, pb: 12, sides: [0, 0, 1, 0], ...(["beside", "whole"].includes(chosen) && { ring: true }) },
    narrow ? [name, acts] : row({ middle: false, gap: 16, wide: true }, name, acts),
    groups.map(({ title, facts, empty }, i) => line({ key: `group ${i}` }, title && text(title, { size: 13, color: "quiet" }), facts.length ? facts.map(fact) : text(empty, { size: 13, color: "quiet" }))),
    hides && line({ key: "not all", gap: 10 }, text("Not all of this channel is shown.", { size: 13, color: "quiet" }), button("Show the whole channel", ["center", "follow", "whole"], "", { small: true, key: "whole channel" })));
}

const LOOKS = { added: { sign: "+", color: "good" }, removed: { sign: "−", color: "bad", strike: true }, same: { sign: "" } };

/** What changed in a text without Rubric, as it is written. */
function writtenTree(id, changes, chosen) {
  let isChosen = false;
  return changedLines(changes, changes.opened).map(({ is, count, lines }, part) => {
    const stop = partId(id, part);
    isChosen = stop === chosen || (isChosen && isChange({ is }));
    const { sign, color, strike } = LOOKS[is] ?? LOOKS.same;
    return col({ key: `part ${part}`, wide: true, ...(isChosen && { ring: true }) }, lines ? lines.map((pieces) => row({ middle: false, wide: true, ...(color && { fill: `${color}/7` }) }, col({ w: 26, middle: true }, text(sign, { size: 15, weight: 600, color: color ?? "text" })),
      { t: "text", runs: pieces.map(({ text: s, isChanged }) => ({ s, strike, ...(isChanged && { fill: `${color}/22`, weight: 600 }) })), size: 15, color: "text", wrap: true, anywhere: true, grow: 1, basis: 0, shrink: true }))
      : button(foldedText(count), ["center", "lines", id, part], "", { small: true, key: `fold ${stop}` }));
  });
}

const comparedKey = (id) => `compared ${id}`;

/** The key of what the arrows chose in the changes. */
export function changeKey(chosen) {
  const [, id, part] = /^part (\d+) (\d+)$/.exec(chosen) ?? [];
  return part ? `${comparedKey(id)}/part ${part}` : typeof chosen === "number" ? `changed ${chosen}` : chosen;
}

/** What changed in a text, line by line. */
function comparedTree(id, changes, chosen, hasRubric) {
  const at = changes.parts.findIndex((_, part) => partId(id, part) === chosen);
  return hasRubric ? { t: "changes", key: comparedKey(id), ...changes, ...(at >= 0 && { chosen: at }), opens: ["center", "lines", id] } : col({ key: comparedKey(id), wide: true }, writtenTree(id, changes, chosen));
}

/** One line for each change, which opens to what there was before. */
export function logTree(app, { rows, ...view }, chosen, hasRubric) {
  return col({ key: "log", scroll: "y", grow: 1, basis: 0, wide: true, middle: true, pad: 20 }, col({ maxw: 720, wide: true },
    row({}, button("Back", ["center", "leave"], "", { small: true, sign: 14, icon: "chevron-left", key: "go back" })), col({ h: 14 }), said(view),
    rows.map(({ id, title: line, open, opens, versions, changes, restores }) => col({ key: `change ${id}`, wide: true },
      row({ key: `changed ${id}`, minh: 36, px: opens ? 8 : 30, gap: 8, radius: CORNER.medium, wide: true, label: line, ...(id === chosen && { ring: true }), ...(opens && { hover: "hover", role: "button", expanded: open, do: ["center", "fold", id] }) }, opens && arrow(open, { size: 14 }), text(line, { wrap: true, grow: 1, basis: 0, shrink: true })),
      changes && col({ wide: true, pt: 4, pb: 8, pl: 4 }, comparedTree(id, changes, chosen, hasRubric)),
      open && col({ wide: true, gap: 10, pt: 4, pb: 12, pl: 30 }, versions.map((one, i) => row({ key: `had ${i}`, middle: false, gap: 12, wide: true }, col({ w: 2, fill: "strong" }), col({ grow: 1, basis: 0, shrink: true }, text(one.title, { size: 12, color: "quiet" }), col({ wide: true, gap: 8 }, markdownNodes(app, one, `had ${id} ${i}`))))), restores && row({}, button("Restore what it said before", ["center", "follow", id, "r"], "", { small: true, key: `restore ${id}` })))))));
}
