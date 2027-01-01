/** How the sidebars are drawn. What there is in them, and what the keys and the mouse do, is in createSidebars(). */
import { arrowOf, lasted } from "guri/ui";
import { codeOf } from "./colors.js";
import { rowOf, textOf, under } from "./hits.js";
import { lineRow } from "./line.js";
import { paint, wrap } from "./markdown.js";
import { clean, fit, short, tint } from "./text.js";
import { CALLS, HELD, OPTIONS, tabsRow, titleRow } from "./titles.js";

const STOP = "■";
const LOCK = "🔒"; // a private channel

/** @typedef {{ rows: import("./hits.js").Row[], index?: number }} Line the rows of one thing, and which of the list it is */

/** The first letter of who a private conversation is with has their color. */
function painted(style, text, color) {
  const at = color ? text.search(/[\p{L}\p{N}]/u) : -1;
  return at < 0 ? paint(style, text) : paint(style, text.slice(0, at)) + tint(color, text[at]) + paint(style, text.slice(at + 1));
}

/** The agent of a chat: its letter over its color. */
export function face(name, color) {
  const text = ` ${name.slice(0, 1).toUpperCase()} `;
  const back = codeOf(color, true);
  return back ? paint(`${back};97`, text) : paint(7, text);
}

/** One row of the list, with its marks at the end, which do something of their own. */
function itemRow(row, { chosen, current, held, dragged, over, onSettings }, width, on) {
  const { title, text, more, unfolded, depth = 0, header, folded, count, fresh, notifies, color, apart, does: shows } = row;
  const isAlias = Boolean(apart && (row.channel || row.favorite)); // another way to a channel, or to a row of a view
  const style = chosen ? 7 : current || fresh ? 1 : shows && !apart && !row.listed ? "2;90" : header ? 36 : 90;
  const marks = held || dragged ? [{ text: HELD }] : [
    ...(text ? [{ text: short(clean(text), Math.floor(width / 3)) }] : []),
    ...(row.private ? [{ text: LOCK }] : []),
    ...((header ? folded && count : shows && !isAlias && count) ? [{ text: String(count) }] : []),
    ...((!shows || isAlias) && !header && !(row.empty && row.does) && (current || chosen) ? [{ text: OPTIONS, run: on.menu }] : []),
    ...(more ? [{ text: arrowOf(unfolded), run: on.unfold }] : []),
    ...(apart === "me" ? [{ text: arrowOf(false) }, { text: "⚙", run: on.settings, look: onSettings ? 7 : 90 }] : []),
    ...(row.adds ? [{ text: "+", run: row.adds }] : []),
  ];
  const lines = ` ${"  ".repeat(depth)}`;
  const size = marks.map((mark) => Bun.stringWidth(mark.text) + 1).reduce((a, b) => a + b, 0);
  const room = Math.max(1, width - 2 - size);
  const whole = `${lines}${header ? `${arrowOf(!folded)} ` : ""}${clean(title)}`;
  const name = notifies ? short(whole, Math.max(1, room - 2)) : fit(whole, room);
  const does = { run: on.open, menu: on.menu, drag: on.drag };
  return rowOf(
    { text: over ? paint(4, name) : chosen ? paint(7, name) : paint(90, name.slice(0, lines.length)) + painted(style, name.slice(lines.length), color), ...does },
    ...(notifies ? [{ text: paint(chosen ? 7 : 35, fit(` ${CALLS}`, room - Bun.stringWidth(name))), ...does }] : []),
    ...marks.map(({ text: mark, run, look = style }) => ({ text: paint(look, ` ${mark}`), ...does, ...(run && { run }) })),
    { text: paint(marks.at(-1)?.look ?? style, " "), ...does },
  );
}

/** A chat: its name, which is not the one of its agent, and below what it needs or does. One that works has its clock and what stops it. */
function jobRows({ title, text, fresh, notifies, live, agent, progress, color }, { chosen, current, now }, width, on) {
  const style = chosen ? 7 : current || fresh ? 1 : 90;
  const marks = [...(live ? [{ text: lasted(now - progress.since) }, { text: STOP, run: on.stop }] : []), ...(notifies ? [{ text: CALLS, look: chosen ? 7 : 35 }] : []), ...(current || chosen ? [{ text: OPTIONS, run: on.menu }] : [])];
  const size = marks.map((mark) => Bun.stringWidth(mark.text) + 1).reduce((a, b) => a + b, 0);
  const does = { run: on.open, menu: on.menu, drag: on.drag };
  const words = clean(text).replace(/\n/g, " ");
  const [first = "", ...rest] = fresh ? wrap(words, width - 6) : [words];
  const said = [first, ...(rest.length ? [rest.join(" ")] : [])]; // what it asks has two lines
  return [
    rowOf({ text: face(agent ?? "#", color), ...does }, { text: paint(style, fit(` ${clean(title)}`, Math.max(1, width - 5 - size))), ...does }, ...marks.map(({ text: mark, run, look = style }) => ({ text: paint(look, ` ${mark}`), ...does, ...(run && { run }) })), { text: paint(style, " "), ...does }),
    ...said.map((line) => rowOf({ text: paint(chosen ? 7 : 90, fit(`    ${line}`, width - 1)), ...does })),
  ];
}

const heading = (title, width) => paint(90, fit(` ${title}`, width - 1));

/** The channel that has all the list: the arrow gives it back, and the marks look for what it has inside, create one more and open its options. */
function rootRow({ id, name, title, alert, notifies }, { chosen }, width, on, seek) {
  const marks = [["⌕", () => seek({ inside: id })], ["+", () => seek(`${name}/`)], [OPTIONS, on.menu]];
  const back = ` ‹${alert ? CALLS : " "}`;
  const does = { run: on.open, menu: on.menu, drag: on.drag };
  const style = chosen ? 7 : 1;
  return rowOf({ text: paint(chosen ? 7 : alert ? 35 : 90, back), run: on.unfold }, { text: paint(style, fit(`${clean(title)}${notifies ? ` ${CALLS}` : ""}`, width - 11)), ...does }, ...marks.map(([text, run]) => ({ text: paint(chosen ? 7 : 90, ` ${text}`), run })), " ");
}

/** The rows with the name of each part of the work over its first one, and some air before it or before the row that folds one. */
const partLines = (items, width) => items.flatMap((item, i) => [
  ...(i && item.row.part && (item.row.heading || item.row.header) ? [{ rows: [""] }] : []), ...(item.row.heading ? [{ rows: [heading(item.row.heading, width)] }] : []), item,
]);

/** The conversation with an agent, in one line. */
function talkRow({ title, text, fresh, notifies }, { chosen, current }, width, on) {
  const marks = `${notifies ? ` ${CALLS}` : ""}${current || chosen ? ` ${OPTIONS}` : ""} `;
  const room = width - 1 - Bun.stringWidth(marks);
  const name = ` ${short(clean(title), Math.floor(room / 2))}  `;
  const said = fit(clean(text).replace(/\n/g, " "), Math.max(1, room - Bun.stringWidth(name)));
  const does = { run: on.open, menu: on.menu, drag: on.drag };
  return rowOf(...(chosen ? [{ text: paint(7, name + said), ...does }] : [{ text: paint(fresh || current ? 1 : 39, name), ...does }, { text: paint(90, said), ...does }]), { text: paint(chosen ? 7 : notifies ? 35 : 39, marks), ...does, ...((current || chosen) && { run: on.menu }) });
}

/** The part of some lines that fits. It follows what is chosen, or else what is open, and stays where the wheel left it until that changes. */
export function scrolled(lines, height, followed, place) {
  const rows = lines.flatMap(({ rows: inside }) => inside);
  const at = lines.findIndex(({ index }) => index !== undefined && index === followed.index);
  if (at >= 0 && place.id !== followed.id) {
    const start = lines.slice(0, at).flatMap(({ rows: before }) => before).length;
    const end = lines.slice(0, lines.findLastIndex(({ index }) => index === followed.index) + 1).flatMap(({ rows: inside }) => inside).length;
    place.top = String(followed.index).startsWith("heading ") ? start : Math.min(at <= 1 ? 0 : start, Math.max(place.top ?? 0, end - height)); // a title of a page goes to the top
  }
  place.id = followed.id;
  place.top = Math.max(0, Math.min(place.top ?? 0, rows.length - height));
  return rows.slice(place.top, place.top + height);
}

/** Where a part would go is a line below the row that is over that place, so nothing moves while it is chosen. */
const underlined = (row) => ({ ...rowOf(row), text: paint("4;36", Bun.stripANSI(textOf(row))) });
const underlineLast = (lines) => { if (lines.length) lines.push({ ...lines.at(-1), rows: lines.pop().rows.map((row, i, { length }) => i === length - 1 ? underlined(row) : row) }); };

/** What a part shows when it is not all of it: some rows, that follow what is chosen, and below them how many more there are. */
function fewRows(lines, most, follow, place, inner) {
  const flat = lines.flatMap(({ rows, index }) => rows.map((row) => ({ rows: [row], index })));
  if (flat.length <= most) return lines;
  const more = (text) => ({ rows: [rowOf({ text: paint(90, fit(`  ${text}`, inner)), run: () => { place.all = !place.all; } })] });
  if (place.all) return [...flat, more(`${arrowOf(true)} fewer`)];
  scrolled(flat, most, follow, place);
  const wheel = (step) => { place.top += step; };
  return [...flat.slice(place.top, place.top + most).map(({ rows: [row], index }) => ({ index, rows: [under(row, inner, { wheel })] })), more(`${arrowOf(false)} ${flat.length - most} more`)];
}

/**
 * A side of the screen: the groups of parts that the person has there, each one below its title, and at the bottom of the left one the person. Or the column beside the center.
 * @param {any} list what navigation.sidebar() says
 * @param {"left" | "right" | "column"} where
 * @param {number} height
 * @param {number} width with the line that separates it, which one that `isAlone` in the center leaves out
 * @param {{ isAlone?: boolean, small: any, colorOf: (name: string) => string | undefined, now: number, place: { top?: number, id?: any, parts?: Record<string, any> }, dragged?: { id: any, over?: any, wasPart?: boolean }, taken?: { id: string, spot: any, moves: boolean, near?: string[] }, rowsOf: (part: string) => number | undefined, does: (row: any) => any, adds: (id: string) => (() => void) | undefined, only: (path?: string) => void, seek: (start: any) => void, grow: () => void, home: () => void }} options
 *   `small` is what is written in a small field, `place` where the list is, `dragged` a row and `taken` a part that the mouse has, `rowsOf` says how many rows a part has while the mouse changes it, `does` what the mouse does with a row, and `adds` what makes something new in a part
 * @returns {import("./hits.js").Row[]}
 */
export function sidebarRows({ groups, rows, current, chosen, held, carried }, where, height, width, { isAlone = false, small, colorOf, now, place, dragged, taken, rowsOf, does, adds, only, seek, grow, home }) {
  const isSide = where !== "column"; // where a part can go
  const inner = width - 1;
  const blank = " ".repeat(inner);
  const followed = chosen >= 0 ? chosen : current;
  const follow = { index: followed, id: rows[followed]?.id };
  const goesHere = taken?.moves && taken.spot.side === where;
  const isNear = (ids) => Boolean(goesHere && taken.near?.some((id) => ids.includes(id)));
  const placed = (line, over) => ({ ...line, rows: line.rows.map((row) => under(row || blank, inner, { over: { side: where, ...over } })) });

  function linesOf(row, index) {
    const { depth = 0 } = row;
    if (row.naming) return [` ${"  ".repeat(depth)}${lineRow(small, width - 3 - 2 * depth, row.naming.hint)} `];
    if (row.apart === "whose") {
      const { row: tabs, room } = tabsRow(row.tabs.map((tab) => ({ ...tab, front: tab.current, chosen: tab.current && index === chosen, does: { run: () => only(tab.path), ...(row.leads && { menu: does(row).menu }) } })), inner);
      return [rowOf(tabs, row.leads ? { text: " ".repeat(room), menu: does(row).menu } : " ".repeat(room))];
    }
    const isJob = row.part && !row.header;
    const color = isJob ? row.agent && colorOf(row.agent) : row.name.startsWith("@") && !row.depth ? colorOf(row.name.slice(1)) : undefined;
    const how = { now, chosen: index === chosen, current: index === current, held: held && index === chosen, dragged: row.id === dragged?.id, over: row.id === dragged?.over, onSettings: rows[chosen]?.apart === "settings" };
    const on = does(row);
    if (row.back) return [rootRow(row, how, width, on, seek)];
    if (row.part === "chat") return [talkRow(row, how, width, on)];
    if (isJob) return jobRows({ ...row, color }, how, width, on);
    return [itemRow({ ...row, color, depth }, how, width, on)];
  }

  const divides = where === "left" && (carried !== undefined || dragged?.wasPart);
  const links = groups.filter(({ titled }) => !titled).length;
  const divider = paint(39, "▔".repeat(inner)); // at the top of its row, because what is left on that row is a list already
  const lines = [];
  let root; // the channel that has all the list of its part, which stays over it, and the rows `from` there `to` its end
  const ends = []; // of the lists that have more to ask for, how many rows there are until there
  const countOf = (some) => some.flatMap((line) => line.rows).length;

  /** What a part has below its title. The row after it makes it taller. */
  function bodyOf({ ids, front, rows: own, most: wanted, note, failed, isShort, bare, heads }, first) {
    const says = note ? wrap(clean(note), width - 5).map((row) => paint(failed ? 31 : 90, fit(` ${row}`, inner))) : [];
    const all = [...partLines(own.map((row, i) => ({ row, index: first + i, rows: linesOf(row, first + i) })), width), ...(says.length ? [{ rows: bare ? says.map((text) => rowOf({ text, menu: does(heads[0]).menu })) : says }] : [])];
    const count = countOf(all);
    const inside = (place.parts ??= {})[front] ??= {};
    if (rowsOf(front) || inside.wanted !== wanted) inside.all = false;
    Object.assign(inside, { wanted, count });
    const most = rowsOf(front) ?? wanted;
    const seen = most ? fewRows(all, most, follow, inside, inner) : all;
    if (isShort) ends.push(seen !== all && !inside.all ? inside.top + most > count - 3 ? 0 : Infinity : countOf([...lines, ...seen]));
    const pulls = (line) => ({ ...line, rows: line.rows.map((row) => under(row, inner, isSide ? { tall: { part: front, rows: Math.min(most ?? count, count), all: count } } : {})) });
    const end = [...seen, { rows: [blank] }];
    return end.map((line, i) => i < seen.length - (seen === all ? 0 : 1) ? line : pulls(line)).map((line) => placed(line, { ids, is: "after" }));
  }

  let next = 0; // the index of the first row of a group
  groups.forEach((group, i) => {
    const first = next;
    const { ids, front, titled, folded } = group;
    const heads = group.bare ? [] : group.heads;
    next += heads.length + group.rows.length;
    const isLine = isNear(ids) && !taken.spot.join;
    if (isLine && taken.spot.link) underlineLast(lines);
    if (groups[i - 1]?.folded && (groups[i - 1].titled || titled)) lines.push(placed({ rows: [divides && i === links ? divider : ""] }, { ids, is: "before" }));
    if (isLine && !taken.spot.link) underlineLast(lines);
    const title = heads.length > 0 && titleRow(group, {
      isChosen: (id) => rows[chosen]?.id === id, isCurrent: (id) => rows[current]?.id === id, isHeld: (id) => heads.some((head) => head.id === id && head.of === carried), isOver: isNear(ids) && Boolean(taken.spot.join),
    }, inner, { side: where, adds: adds(front), does(head) { const { open, menu, drag } = does(head); return { run: open, menu, drag }; } });
    const isHere = followed >= first && followed < first + heads.length;
    if (title) lines.push(placed({ index: isHere ? followed : first, rows: [title] }, { ids, is: "before" }));
    if (!folded) lines.push(...bodyOf(group, first + heads.length));
    const back = group.rows.findIndex((row) => row.back);
    const at = back < 0 ? -1 : lines.findIndex(({ index }) => index === first + heads.length + back);
    if (at >= 0) root = { row: lines[at].rows[0], from: countOf(lines.slice(0, at)), to: countOf(lines) - 1 };
  });
  if (goesHere && !taken.near) underlineLast(lines);
  if (!groups.length) lines.push({ rows: [paint(90, fit(taken ? " Leave it here" : " Nothing here", inner))] });

  const { rows: head } = placed({ rows: where === "left" ? [rowOf({ text: paint(1, " guri "), run: home }, " ".repeat(Math.max(0, inner - 6))), ""] : groups[0]?.bare ? [] : [""] }, { ids: groups[0]?.ids, is: "before", link: where === "left" });
  if (divides && !links) head[1] = { ...head[1], text: paint(39, "▁".repeat(inner)) };
  if (groups.length && isNear(groups[0].ids) && !taken.spot.join) head.push(underlined(head.pop()));
  const foot = rows.flatMap((row, index) => row.apart === "me" ? linesOf(row, index) : []);
  const room = Math.max(0, height - head.length - foot.length);
  const isOver = () => root && root.from < place.top && place.top < root.to;
  let list = scrolled(lines, room, follow, place);
  const chosenAt = lines.findIndex(({ index }) => index === followed);
  if (isOver() && countOf(lines.slice(0, chosenAt)) === place.top) {
    place.top--;
    list = scrolled(lines, room, follow, place);
  }
  if (isOver()) list = list.with(0, root.row);
  if (ends.some((end) => place.top + list.length > end - 3)) grow();
  const filler = Array(Math.max(0, height - head.length - list.length - foot.length)).fill(blank);
  if (divides && links && links === groups.length && filler.length) filler[0] = divider;
  return [...head, ...list, ...filler, ...foot].slice(0, height).map((row) => {
    const filled = under(row, inner, isSide ? { over: { side: where } } : {});
    if (isAlone) return filled;
    const line = { text: paint(90, "│"), edge: where };
    return where !== "right" ? rowOf(filled, line) : rowOf(line, filled);
  });
}
