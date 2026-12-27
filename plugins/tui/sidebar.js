/** How the sidebars are drawn. What there is in them, and what the keys and the mouse do, is in createSidebars(). */
import { PARTS, lasted } from "guri/ui";
import { rowOf, textOf } from "./hits.js";
import { lineRow } from "./line.js";
import { paint, wrap } from "./markdown.js";
import { clean, fit, short, tint } from "./text.js";

const NEWS = "●"; // there is something new for the person
const PINNED = "★";
const OPTIONS = "…";
const STOP = "■";
const SECTIONS = { channels: { title: "Channels", start: "#" }, direct: { title: "Direct messages", start: "@" } };

/** @typedef {{ rows: import("./hits.js").Row[], index?: number }} Line the rows of one thing, and which of the list it is */

/** The titles of the tabs in one row, from the first one that lets the current one be seen. The marks at the ends go to the tabs that do not fit. */
function tabsRow(tabs, onBar, held, width, choose) {
  const at = tabs.findIndex(({ current }) => current);
  const titles = tabs.map(({ title, current, news }) => ` ${short(clean(title), width - (held || news ? 6 : 4))}${news ? ` ${NEWS}` : ""}${current && held ? " ↔" : ""} `);
  const sizeOf = (list) => Bun.stringWidth(list.join(""));
  let first = 0;
  while (first < at && sizeOf(titles.slice(first, at + 1)) + (first ? 1 : 0) + (at < tabs.length - 1 ? 1 : 0) > width) first++;
  let last = at;
  while (last < tabs.length - 1 && sizeOf(titles.slice(first, last + 2)) + (first ? 1 : 0) + (last < tabs.length - 2 ? 1 : 0) <= width) last++;
  const part = (i) => ({ text: paint(i !== at ? 90 : onBar ? 7 : 1, titles[i]), run: () => choose(tabs[i].path) });
  const more = (i, text) => tabs[i] ? [{ text: paint(90, text), run: () => choose(tabs[i].path) }] : [];
  const row = rowOf(...more(first - 1, "‹"), ...tabs.slice(first, last + 1).map((_, i) => part(first + i)), ...(last < tabs.length - 1 ? more(last + 1, "›") : []));
  return rowOf(row, " ".repeat(Math.max(0, width - Bun.stringWidth(row.text))));
}

/** The @ of who a private conversation is with has their color. */
function painted(style, text, color) {
  const at = color ? text.indexOf("@") : -1;
  return at < 0 ? paint(style, text) : paint(style, text.slice(0, at)) + tint(color, "@") + paint(style, text.slice(at + 1));
}

/** The agent of a chat: its letter over its color. */
export function face(name, color) {
  const text = ` ${name.slice(0, 1).toUpperCase()} `;
  return color ? `${Bun.color(color, "ansi-16m").replace("[38;", "[48;")}\x1b[97m${text}\x1b[0m` : paint(7, text);
}

/** One row of the list, with its marks at the end, which do something of their own. */
function itemRow(row, { chosen, current, held, dragged, over }, width, on) {
  const { title, text, more, unfolded, depth = 0, header, folded, count, unseen, news, color, apart, does: shows } = row;
  const hasNews = Boolean(unseen > 0 || (news && !unfolded));
  const style = chosen ? 7 : current ? 1 : shows && !apart ? "2;90" : header ? 36 : hasNews ? 39 : 90;
  const marks = held || dragged ? [{ text: "↕" }] : [
    ...(row.pinned ? [{ text: PINNED }] : []),
    ...(text ? [{ text: short(clean(text), Math.floor(width / 3)) }] : []),
    ...(hasNews ? [{ text: NEWS }] : []),
    ...((header ? folded && count : shows && count) ? [{ text: String(count) }] : []),
    ...(!shows && !header && !row.empty && (current || chosen) ? [{ text: OPTIONS, run: on.menu }] : []),
    ...(more ? [{ text: unfolded ? "▾" : "▸", run: on.unfold }] : []),
    ...(apart === "me" ? [{ text: "▴" }] : []),
    ...(row.adds ? [{ text: "+", run: row.adds }] : []),
  ];
  const lines = ` ${"│ ".repeat(depth)}`; // one for each level, below the sign of the first one
  const size = marks.map((mark) => Bun.stringWidth(mark.text) + 1).reduce((a, b) => a + b, 0);
  const name = fit(`${lines}${header ? `${folded ? "▸" : "▾"} ` : ""}${clean(title)}`, Math.max(1, width - 2 - size));
  const does = { run: on.open, menu: on.menu, drag: on.drag, wheel: on.wheel };
  return rowOf(
    { text: over ? paint(4, name) : chosen ? paint(7, name) : paint(90, name.slice(0, lines.length)) + painted(style, name.slice(lines.length), color), ...does },
    ...marks.map(({ text: mark, run }) => ({ text: paint(style, ` ${mark}`), ...does, ...(run && { run }) })),
    { text: paint(style, " "), ...does },
  );
}

/** A chat: its name, which is not the one of its agent, and below what it needs or does. One that works has its clock and what stops it. */
function jobRows({ title, text, news, part, agent, progress, color }, { chosen, current }, width, on) {
  const works = part === "working";
  const style = chosen ? 7 : current ? 1 : news ? 39 : 90;
  const marks = [...(works ? [{ text: lasted(Date.now() - progress.since) }, { text: STOP, run: on.stop }] : []), ...(news ? [{ text: NEWS }] : []), ...(current || chosen ? [{ text: OPTIONS, run: on.menu }] : [])];
  const size = marks.map((mark) => Bun.stringWidth(mark.text) + 1).reduce((a, b) => a + b, 0);
  const does = { run: on.open, menu: on.menu };
  return [
    rowOf({ text: face(agent ?? "#", color), ...does }, { text: paint(style, fit(` ${clean(title)}`, Math.max(1, width - 5 - size))), ...does }, ...marks.map(({ text: mark, run }) => ({ text: paint(style, ` ${mark}`), ...does, ...(run && { run }) })), { text: paint(style, " "), ...does }),
    rowOf({ text: paint(chosen ? 7 : 90, fit(`    ${clean(text).replace(/\n/g, " ")}`, width - 1)), ...does }),
  ];
}

const heading = (title, width, { end = [], pins } = {}) => rowOf({ text: paint(90, fit(` ${title}`, width - 1 - end.length * 2)), pins }, ...end);

/** The channel that has all the list: the arrow gives it back, and the marks look for what it has inside, create one more and open its options. */
function rootRow({ id, name, title, alert, unseen }, { chosen, current }, width, on, seek) {
  const marks = [["⌕", () => seek({ inside: id })], ["+", () => seek(`${name}/`)], [OPTIONS, on.menu]];
  const back = ` ‹${alert ? NEWS : " "}`;
  const does = { run: on.open, menu: on.menu };
  const style = chosen ? 7 : 1;
  return rowOf({ text: paint(chosen ? 7 : alert ? 39 : 90, back), run: on.unfold }, { text: paint(style, fit(`${clean(title)}${unseen > 0 ? ` ${NEWS}` : ""}`, width - 11)), ...does }, ...marks.map(([text, run]) => ({ text: paint(chosen ? 7 : 90, ` ${text}`), run })), " ");
}

/** The channels, and below them who the person writes to. Each part has what finds or creates one more. */
function channelLines(items, width, seek, hold) {
  const section = ({ title, start }) => ({ rows: [heading(title, width, { end: [{ text: paint(90, "+ "), run: () => seek(start) }], pins: start === SECTIONS.direct.start })] });
  const first = items.findIndex(({ row }) => row.name.startsWith("@"));
  const cut = first < 0 ? items.length : first;
  return [section(SECTIONS.channels), ...items.slice(0, cut), { rows: [""] }, section({ ...SECTIONS.direct, ...(hold && { title: hold.pins ? "Let go to pin" : "Hold to pin…" }) }), ...items.slice(cut)];
}

/** The chats below the name of their part, or below the row that folds it. */
function partLines(items, width) {
  const parts = Object.keys(PARTS).map((part) => ({ part, inside: items.filter(({ row }) => row.part === part) })).filter(({ inside }) => inside.length);
  return parts.flatMap(({ part, inside }, i) => [...(i ? [{ rows: [""] }] : []), ...(inside[0].row.header ? [] : [{ rows: [heading(PARTS[part], width)] }]), ...inside]);
}

/** The conversation with an agent, in one line. */
function talkRow({ title, text, unseen }, { chosen, current }, width, on) {
  const marks = `${unseen > 0 ? ` ${NEWS}` : ""}${current || chosen ? ` ${OPTIONS}` : ""} `;
  const room = width - 1 - Bun.stringWidth(marks);
  const name = ` ${short(clean(title), Math.floor(room / 2))}  `;
  const said = fit(clean(text).replace(/\n/g, " "), Math.max(1, room - Bun.stringWidth(name)));
  const does = { run: on.open, menu: on.menu };
  return rowOf(...(chosen ? [{ text: paint(7, name + said), ...does }] : [{ text: paint(1, name), ...does }, { text: paint(90, said), ...does }]), { text: paint(chosen ? 7 : 39, marks), ...does, ...((current || chosen) && { run: on.menu }) });
}

/** The first and the last row that are seen of a long list, dimmer where there is more. */
const faded = (rows, place, all) => rows.map((row, i) => (i === 0 && place.top > 0) || (i === rows.length - 1 && place.top + rows.length < all) ? { ...rowOf(row), text: paint(2, Bun.stripANSI(textOf(row))) } : row);

/** The part of some lines that fits. It follows what is chosen, or else what is open, and stays where the wheel left it until that changes. */
export function scrolled(lines, height, followed, place) {
  const rows = lines.flatMap(({ rows: inside }) => inside);
  const at = lines.findIndex(({ index }) => index !== undefined && index === followed.index);
  if (at >= 0 && place.id !== followed.id) {
    const start = lines.slice(0, at).flatMap(({ rows: before }) => before).length;
    const end = lines.slice(0, lines.findLastIndex(({ index }) => index === followed.index) + 1).flatMap(({ rows: inside }) => inside).length;
    place.top = Math.min(at <= 1 ? 0 : start, Math.max(place.top ?? 0, end - height));
  }
  place.id = followed.id;
  place.top = Math.max(0, Math.min(place.top ?? 0, rows.length - height));
  return rows.slice(place.top, place.top + height);
}

/**
 * A side of the screen: its tabs, what is over the list, the list and what is at the bottom.
 * @param {any} list what navigation.sidebar() says
 * @param {"left" | "right"} where
 * @param {number} height
 * @param {number} width with the line that separates it
 * @param {{ small: any, colorOf: (name: string) => string | undefined, place: { top?: number, id?: any }, dragged?: { id: any, over?: number, hold?: { pins?: boolean } }, does: (row: any, index: number) => any, tab: (path?: string) => void, seek: (start: any) => void, grow?: () => void, home: () => void }} options
 *   `small` is what is written in a small field, `place` where the list is, and `does` what the mouse does with a row
 * @returns {import("./hits.js").Row[]}
 */
export function sidebarRows({ tabs, onBar, note, failed, rows, path, current, chosen, held, isShort }, where, height, width, { small, colorOf, place, dragged, does, tab, seek, grow, home }) {
  const inner = width - 1;
  const below = place.below ??= {}; // where the archived ones are
  const items = rows.map((row, index) => {
    if (row.naming) {
      const lines = `${"│ ".repeat(row.depth ?? 0)}`; // only the field of a page has a depth
      return { row, index, rows: [` ${lines}${lineRow(small, width - 3 - lines.length, row.naming.hint)} `] };
    }
    const isJob = row.part && !row.header;
    const color = isJob ? row.agent && colorOf(row.agent) : row.name.startsWith("@") && !row.depth ? colorOf(row.name.slice(1)) : undefined;
    const how = { chosen: index === chosen, current: index === current, held: held && index === chosen, dragged: row.id === dragged?.id, over: index === dragged?.over };
    if (row.back) return { row, index, rows: [rootRow(row, how, width, does(row, index), seek)] };
    if (row.bottom) return { row, index, rows: [itemRow(row, how, width, { ...does(row, index), wheel: (step) => { below.top += step * 3; } })] };
    const starts = row.starts ? [paint(90, fit(` ${row.starts}`, inner))] : [];
    return { row, index, rows: row.part === "chat" ? [talkRow(row, how, width, does(row, index))] : isJob ? jobRows({ ...row, color }, how, width, does(row, index)) : [...starts, itemRow({ ...row, color }, how, width, does(row, index))] };
  });
  const isFoot = ({ row }) => row.apart === "me";
  const hasPages = rows.some(({ apart }) => apart === "page"); // and then the links move with the list, to have the pages below theirs
  const isHead = ({ row }) => (row.link && !hasPages) || row.part === "chat";
  const root = items.find(({ row }) => row.back);
  const archived = items.filter(({ row }) => row.bottom);
  const middle = items.filter((item) => !isHead(item) && !isFoot(item) && item !== root && !archived.includes(item));
  const rule = paint(90, "─".repeat(inner));

  const head = [
    ...(where === "left" ? [rowOf({ text: paint(1, " guri "), run: home }, " ".repeat(Math.max(0, inner - 6))), ...items.filter(isHead).flatMap((item) => item.rows), ""] : []),
    ...(tabs.length ? [tabsRow(tabs, onBar, held && onBar, inner, tab), paint(90, "─".repeat(inner))] : []),
    ...(where === "right" ? items.filter(isHead).flatMap((item) => [...item.rows, paint(90, "─".repeat(inner))]) : []),
    ...(root ? [rule, ...root.rows] : []),
    ...(note ? wrap(clean(note), width - 3).map((row) => paint(failed ? 31 : 90, fit(` ${row}`, inner))) : []),
  ];
  const followed = chosen >= 0 ? chosen : current;
  const follow = { index: followed, id: rows[followed]?.id };
  const bottom = [...scrolled(archived, Math.max(3, Math.floor(height / 3)), follow, below), ...(root ? [rule] : []), ...items.filter(isFoot).flatMap((item) => item.rows)];
  const linked = middle.filter(({ row }) => row.link || row.apart === "page"); // over the title of the channels
  const places = middle.filter((item) => !linked.includes(item));
  const lines = where === "right" ? partLines(middle, width) : [...linked, ...(linked.length ? [{ rows: [""] }] : []), ...(path || root ? places : channelLines(places, width, seek, dragged?.hold))];
  const list = scrolled(lines, Math.max(0, height - head.length - bottom.length), follow, place);
  const size = lines.flatMap((one) => one.rows).length;
  if (isShort && place.top + list.length > size - 3) grow();
  const all = [...head, ...(root ? faded(list, place, size) : list), ...Array(Math.max(0, height - head.length - list.length - bottom.length)).fill(""), ...bottom].slice(0, height);

  return all.map((row) => {
    const filled = row === "" ? " ".repeat(inner) : row;
    const line = { text: paint(90, "│"), edge: where };
    return where === "left" ? rowOf(filled, line) : rowOf(line, filled);
  });
}
