/** How the terminal draws what is in the place of the conversation: a list, a board or a page. What there is, and what the keys do, is in createCenter(). */
import { ADDS, arrowOf, foldedText, isChange, isFor, isMissing, lasted, lineOf, linesOf, mapLinks, outlineOf, partId, plainText } from "guri/ui";
import { placeIn } from "./drag.js";
import { emptyLines, panelLines } from "./filters.js";
import { rowOf, textOf } from "./hits.js";
import { areaRows, lineRow } from "./line.js";
import { blockAt, codeRows, headingsAt, markdownRows, paint, wrap } from "./markdown.js";
import { face, scrolled } from "./sidebar.js";
import { clean, fit, short } from "./text.js";
import { CALLS } from "./titles.js";

const COLUMN = 22; // the narrowest column of a board, and with less they go one below the other
const LIST = 30; // the same for the lists below a page
const NOTE_ROWS = 3; // of what a card says
const LEAST = 3; // rows of a page that is written
const TITLES = 24; // the column of the titles of a page, with its space
const TEXT = 56; // of a page beside them. With less, they are behind a row that shows them
const SPACE = "\xa0"; // it keeps the name of a link in one row

/** @typedef {{ rows: import("./hits.js").Row[], index?: any }} Line the rows of one thing, and the id of what they choose */
/** @typedef {{ chosen?: any, run: (id: any, key?: string) => void, menu: (id: any) => void, rowOf?: (id: any) => any, choose: (id: any) => void, small: any, colorOf: (name: string) => string | undefined, now: number, me?: string, place: any, titleOf: (address: string) => string | undefined, extra: import("./hits.js").Row[], reading: (passed: number, count: number, isEnd: boolean, isScrolled: boolean) => number, went?: string, asked?: { hint: string, row?: any }, dragged?: any, redraw?: () => void, hasColumn?: boolean, writing?: { text: string, at: number, save: () => void, cancel: () => void }, retitle?: () => void, retitled?: string }} Ways `rowOf` is a row of the list as the sidebars have it, `hasColumn` says that the filters of a board are beside it, `writing` is the page while it is written, with where the cursor is, `titleOf` what an address of a page is called, `extra` is what goes below a page, over its lists, `place` where it is scrolled to */

const sizeOf = (row) => Bun.stringWidth(typeof row === "string" ? row : row.text);
const filled = (row, width) => rowOf(row, " ".repeat(Math.max(0, width - sizeOf(row))));
const said = ({ note, failed }, width) => note ? [{ rows: [...wrap(clean(note), width - 1).map((row) => paint(failed ? 31 : 90, ` ${row}`)), ""] }] : [];

const ICONS = { archive: "▤", code: "λ", film: "▷", folder: "▪", image: "▨", sound: "♪", table: "▦" };
const NAME = 24; // columns for the name of a line, before it loses the last of the ones at its right

/** How wide each column at the right of the lines is, without the ones that do not fit. */
function columnsOf(rows, width) {
  const lines = rows.filter(({ icon }) => icon).map(({ facts, at }) => [...facts, at]);
  const wide = Array.from({ length: Math.max(0, ...lines.map((one) => one.length)) }, (_, i) => Math.max(...lines.map((one) => Bun.stringWidth(clean(one[i] ?? "")))));
  while (wide.length && width - wide.reduce((a, b) => a + b + 2, 0) < NAME) wide.pop();
  return wide;
}

/** A thing in one row, with its columns. What else can be done with it is in its menu. The mouse takes it into another one, or to the favorites. */
function oneLine({ id, title, icon, facts, at, depth, held }, width, wide, { chosen, dragged }, does) {
  const all = [...facts, at];
  const right = wide.map((size, i) => `  ${clean(all[i] ?? "").padStart(size)}`).join("");
  const name = `${" ".repeat(1 + 2 * depth)}${ICONS[icon] ?? "≡"} ${clean(title)}${held || dragged?.id === id ? " ↔" : ""}`;
  const words = fit(name, width - 1 - Bun.stringWidth(right));
  return rowOf({ text: id === chosen || dragged?.over === id ? paint(7, words + right) : words + paint(90, right), ...does });
}

/** What a list is, and what makes something new in it. */
function topLines({ about, adds }, width, { chosen, run, asked, small }) {
  if (!about && !adds.length) return [];
  const makes = adds.flatMap(({ title, key }) => ["  ", { text: paint(chosen === ADDS ? 7 : 4, `+ ${clean(title)}`), run: () => run(ADDS, key) }]);
  const size = makes.reduce((sum, one) => sum + sizeOf(one), 0);
  return [{ index: ADDS, rows: [
    rowOf(paint(90, fit(` ${clean(about)}`, Math.max(1, width - 1 - size))), ...makes),
    ...(asked?.row === ADDS ? fieldRows(" ", width, { asked, small }) : []), "",
  ] }];
}

const fieldRows = (indent, width, { asked, small }) => [paint(36, `${indent}${asked.hint}`), `${indent}${lineRow(small, width - indent.length - 1, "")}`];

/** One thing in two rows: its name, and what it says with what else can be done with it. */
function itemLines(row, width, on, wide) {
  const { id, title, text, actions, header, news, notifies, depth, icon } = row;
  const { chosen, run, menu, asked, dragged } = on;
  const does = actions?.length ? { run: () => run(id), menu: () => menu(id), drag: { where: "center", into: true, id, row: on.rowOf(id) } } : {};
  if (icon) return { index: id, rows: [oneLine(row, width, wide, on, does), ...(asked?.row === id ? fieldRows(" ".repeat(3 + 2 * depth), width, on) : [])] };
  if (header) return { rows: ["", paint(36, fit(` ${clean(header)}`, width))] };
  const indent = " ".repeat(1 + 2 * (depth ?? 0));
  const others = actions.slice(1).map((action) => ({ text: paint(4, short(clean(action.title), 20)), run: () => run(id, action.key) }));
  const room = width - 2 - others.map((one) => sizeOf(one) + 2).reduce((a, b) => a + b, 0);
  return { index: id, rows: [
    rowOf({ text: paint(id === chosen ? 7 : news ? 1 : 39, fit(`${indent}${clean(title)}`, width - 3)) + (dragged?.id === id ? " ↔" : notifies ? paint(35, ` ${CALLS}`) : ""), ...does }),
    rowOf({ text: paint(90, fit(`${indent}${clean(text)}`, Math.max(1, room))), ...does }, ...others.flatMap((one) => ["  ", one])),
    ...(asked?.row === id ? fieldRows(indent, width, on) : []),
  ] };
}

const profileLines = ({ name, called, role, about, does, doing, idle }, width, on) => [{ rows: [
  rowOf({ text: paint(4, " ‹ Back"), run: on.leave }), "",
  ` ${face(name, on.colorOf(name))} ${paint(1, short(clean(called), width - 6))}`, paint(90, ` ${clean(role)}`), "",
] }, ...does.map(({ id, title }) => ({ index: id, rows: [
  rowOf(" ", { text: paint(id === on.chosen ? 7 : 4, title), run: () => on.run(id) }),
  ...(on.asked && id === "picture" ? [paint(36, ` ${on.asked.hint}`), ` ${lineRow(on.small, width - 2, "")}`] : []),
] })), { rows: [
  ...(does.length ? [""] : []),
  paint(36, " Doing now"), ...(idle ? [paint(90, ` ${idle}`)] : []),
] }, ...doing.map((chat) => chatLine(chat, width, on)), { rows: [
  "", ...about.split("\n").flatMap((line) => wrap(clean(line), width - 2)).map((row) => ` ${row}`),
] }];

const LOOKS = { added: { sign: "+", color: 32, mark: "1;4" }, removed: { sign: "−", color: 31, line: 9, mark: "1;4;9" }, same: { sign: " " } };

/** A line of a text in the rows that it needs, with its sign and with the words that changed marked. */
function changedRows(pieces, is, width, isChosen) {
  const { sign, color, line, mark } = LOOKS[is] ?? LOOKS.same;
  const said = pieces.map(({ text, isChanged }) => ({ text: clean(text), isChanged }));
  const look = (isChanged) => [color, isChanged ? mark : line].filter(Boolean).join(";");
  return wrap(said.map(({ text }) => text).join(""), width).map((row, i) => {
    let left = row.length;
    const words = [];
    while (left > 0 && said.length) {
      const [{ text, isChanged }] = said;
      const part = text.slice(0, left);
      if (part.length === text.length) said.shift();
      else said[0] = { text: text.slice(part.length), isChanged };
      left -= part.length;
      words.push(look(isChanged) ? paint(look(isChanged), part) : part);
    }
    const start = i ? " " : sign;
    return ` ${color ? paint(isChosen ? `${color};7` : color, start) : start} ${words.join("")}`;
  });
}

/** What changed in a text. The arrows go to where each change starts and to what is folded. */
function textLines(id, changes, width, { chosen, run }) {
  let isChosen = false;
  return linesOf(changes, changes.opened).map(({ is, count, lines }, part) => {
    const stop = partId(id, part);
    isChosen = stop === chosen || (isChosen && isChange({ is }));
    if (!lines) return { index: stop, rows: [rowOf("   ", { text: paint(isChosen ? 7 : 90, fit(` ${foldedText(count)}`, width - 4)), run: () => run(stop) })] };
    return { index: stop, rows: lines.flatMap((pieces) => changedRows(pieces, is, width - 4, isChosen)) };
  });
}

/** A change, with what there was before it below when it is open. */
function changeLines({ id, title, open, opens, versions, changes, restores }, width, on) {
  const name = { text: paint(id === on.chosen ? 7 : 1, fit(` ${opens ? arrowOf(open) : " "} ${clean(title)}`, width - 1)), ...(opens && { run: () => on.run(id) }) };
  const had = open ? versions.flatMap((one) => [paint(90, `   ${clean(one.title)}`), ...wrap(clean(one.text), width - 4).map((row) => `   ${row}`), ""]) : [];
  const last = [...(changes ? [""] : []), ...(restores ? [rowOf("  ", { text: paint(7, " Restore what it said before "), run: () => on.run(id, "r") }), ""] : [])];
  return [{ index: id, rows: [rowOf(name), ...had] }, ...(changes ? textLines(id, changes, width, on) : []), { rows: last }];
}

function cardLines({ id, title, text, note, agent, mark, needs, since, live, held, image, link }, width, { chosen, run, colorOf, now, dragged }, drag) {
  const clock = held || (dragged && dragged.id === id) ? " ↔" : live && since ? ` ${lasted(now - since)}` : "";
  const name = fit(` ${clean(title)}`, Math.max(1, width - 5 - clock.length - (mark ? 2 : 0)));
  const says = wrap(clean(note || text), width - 2);
  const rows = [
    `${agent ? face(agent, colorOf(agent)) : "   "}${paint(id === chosen ? 7 : 1, name)}${needs || mark ? paint(35, ` ${CALLS}`) : ""}${paint(33, clock)}`,
    ...says.slice(0, NOTE_ROWS).map((row, i) => paint(note ? 39 : 90, i === NOTE_ROWS - 1 && says.length > NOTE_ROWS ? fit(`${row}…`, width - 2) : row)),
    ...(image ? [paint(90, "▣ An image")] : link ? [paint(90, short(clean(link), width - 2))] : []),
  ];
  return { index: id, rows: [
    ...rows.map((row) => rowOf({ text: textOf(filled(row, width)), run: () => run(id), ...(drag && { drag: { ...drag, id } }) })),
    rowOf({ text: " ".repeat(width), ...(drag && { drag: { ...drag, after: true } }) }),
  ] };
}

/** Some lists next to each other, or one below the other if they would be narrower than `least`. `draw` gives the lines of one, as wide as it can be. */
function beside(all, width, least, chosen, draw) {
  const isWide = width >= all.length * least;
  const size = isWide ? Math.floor(width / all.length) : width;
  const lists = all.map((one, i) => draw(one, size, i));
  if (!isWide) return lists.flat();
  const rows = lists.map((lines) => lines.flatMap((line) => line.rows.map((row) => ({ row, index: line.index }))));
  const height = Math.max(...rows.map((list) => list.length));
  return Array.from({ length: height }, (_, i) => ({ rows: [rowOf(...rows.map((list) => filled(list[i]?.row ?? "", size)))], index: rows.map((list) => list[i]?.index).find((id) => id !== undefined && id === chosen) }));
}

/** The empty row before which a dragged card would be left, from the one over the first card, or nothing if it would not change its place. */
function slotOf(cards, index, dragged) {
  if (dragged?.over !== index || !dragged.places) return;
  const [to, from] = [placeIn(cards, dragged), cards.findIndex(({ id }) => id === dragged.id)];
  return to === undefined || to === from ? undefined : from >= 0 && to > from ? to + 1 : to;
}

const boardLines = ({ columns, filters }, width, on) => beside(columns, width, COLUMN, on.chosen, ({ title, cards, drop }, size, index) => {
  const drag = (drop || filters) && { where: "center", index };
  const slot = slotOf(cards, index, on.dragged);
  const lines = [
    { rows: [paint(on.dragged?.over === index ? 7 : 1, fit(clean(title), size - 1)), " ".repeat(size)].map((text) => rowOf({ text, ...(drag && { drag: { ...drag, first: true } }) })) },
    ...(cards.length ? cards.map((card) => cardLines(card, size, on, drag && { ...drag, on: card.id })) : [{ rows: [paint(90, "Nothing"), ""] }]),
  ];
  return slot === undefined ? lines : lines.with(slot, { ...lines[slot], rows: lines[slot].rows.with(-1, { ...lines[slot].rows.at(-1), text: paint(36, "─".repeat(size - 1)) + " " }) });
});

/** Where a card can be left in a board: the columns, from one to the one after the last, while they are next to each other. */
export function areasAt({ columns = [] }, width) {
  const size = Math.floor(width / columns.length);
  return size >= COLUMN ? columns.map((_, index) => ({ from: index * size, to: (index + 1) * size, drag: { where: "center", index } })) : [];
}

/** The pages that a list has, each one in a row. */
const listLines = (lists, width, on) => beside(lists, width, LIST, on.chosen, ({ title, rows }, size, list) => [{ rows: [paint(90, ` ${clean(title)}`)] }, ...rows.map(({ title: name, text }, i) => {
  const id = `row ${list} ${i}`;
  const link = short(clean(name), text ? Math.floor(size / 2) : size - 3);
  return { index: id, rows: [rowOf(" ", { text: paint(id === on.chosen ? 7 : "4;36", link), run: () => on.run(id) }, paint(90, `  ${short(clean(text), Math.max(1, size - 4 - Bun.stringWidth(link)))}`))] };
}), { rows: [""] }]);

/** A text with only the words of each link between [[ and ]], which stay in one row, and the `links` by those. */
export function markLinks(source) {
  const links = new Map();
  const text = mapLinks(clean(source), (link) => {
    const words = [link.words, link.to, `${link.to}|${link.words}`].map((one) => one.replaceAll(" ", SPACE)).find((one) => (links.get(one) ?? link).to === link.to);
    links.set(words, link);
    return `[[${words}]]`;
  });
  return { text, links };
}

/** The rows of a text of markLinks(), where each link can be pressed. The one of a page that is not there is gray. */
export const linkRows = (rows, links, { chosen, run, pages }) => rows.map((row) => rowOf(...row.split(/(\[\[[^[\]]+\]\])/).filter(Boolean).map((part) => {
  const link = links.get(part.slice(2, -2));
  return link && part.startsWith("[[") ? { text: paint(`link ${link.to}` === chosen ? 7 : isMissing(pages, link) ? 90 : 1, link.words), link: link.to, run: () => run(`link ${link.to}`) } : part;
})));

/** How wide the text of a page is. */
export const roomOf = (width) => width - 2;

/** The text of a page while it is written, in the place where it is read. */
function writtenLines(writing, width) {
  const rows = writing.text ? areaRows(writing, width + 1, Infinity) : [lineRow(writing, width, "Write")];
  while (rows.length < LEAST) rows.push("");
  const heading = headingCounter();
  return rows.map((row) => ({ index: row.includes("\x1b[7m") ? "cursor" : undefined, heading: heading(Bun.stripANSI(row)), rows: [` ${row}`] }));
}

/** Says which title starts in each row of a text as it is written, asked in their order. */
function headingCounter() {
  let next = 0;
  let isCode = false;
  return (row) => {
    if (/^ *```/.test(row)) isCode = !isCode;
    else if (!isCode && /^ {0,3}#{1,6} /.test(row)) return next++;
  };
}

/** The text of a page. When a heading or a block is chosen, all that is below it goes with it, so as much as there is room for is seen. */
function bodyLines({ body }, width, on) {
  const { text, links } = markLinks(body.text);
  const starts = headingsAt(text, width, on.titleOf);
  const codes = codeRows(text, width, on.titleOf);
  const code = String(on.chosen).startsWith("code page ") ? Number(on.chosen.split(" ")[2]) : undefined;
  const [, id] = /^block (.+)$/.exec(on.chosen) ?? [];
  const from = id ? blockAt(text, width, on.titleOf, id) : -1;
  let next = 0;
  return linkRows(markdownRows(text, width, false, on.titleOf, false, code), links, on).map((row, i) => {
    const heading = starts.includes(i) ? next++ : undefined;
    const at = codes.findIndex(({ start, end }) => i >= start && i < end);
    const isChosen = `heading ${next - 1}` === on.chosen || row.hits.some(({ link }) => `link ${link}` === on.chosen) || (at >= 0 && at === code) || (from >= 0 && i >= from);
    return { index: isChosen ? on.chosen : undefined, heading, rows: [rowOf(" ", at < 0 ? row : { text: textOf(row), run: () => on.choose(`code page ${at}`) })] };
  });
}

/** The text of a page as it is written, with the marks. */
function sourceLines({ body }, width, { chosen }) {
  const headingIn = headingCounter();
  let last = -1;
  let isBelow = false; // the id of the block that is chosen
  return areaRows({ text: clean(body.text), at: -1 }, width + 1, Infinity).map((row) => {
    const heading = headingIn(row);
    last = heading ?? last;
    isBelow ||= String(chosen).startsWith("block ") && Bun.stripANSI(row).trimEnd().endsWith(`^${chosen.slice("block ".length)}`);
    const isChosen = `heading ${last}` === chosen || isBelow || row.includes(`[[${String(chosen).slice("link ".length)}`);
    return { index: isChosen ? chosen : undefined, heading, rows: [` ${row}`] };
  });
}

function titleName(title, width, { retitle, retitled }) {
  if (retitled) return { text: ` ${retitled}`, keeps: true, run: () => {} };
  const shown = paint(1, fit(` ${title}`, width));
  return retitle ? { text: shown, keeps: true, run: retitle } : shown;
}

/** A chat that was asked for in the page: whose it is, and what it needs or does. */
function chatLine({ id, name, progress }, width, on) {
  const index = `chat ${id}`;
  const title = short(` ${clean(name.split("/").at(-1))} `, Math.max(1, width - 5));
  const says = clean(plainText(lineOf(progress, on.now, progress.state === "working" ? "Working now" : undefined))).replace(/\n/g, " ");
  return { index, rows: [rowOf({ text: ` ${face(progress.agent, on.colorOf(progress.agent))}${paint(index === on.chosen ? 7 : 1, title)}${paint(isFor(progress, on.me) ? 39 : 90, short(` ${says}`, Math.max(1, width - 5 - Bun.stringWidth(title))))}`, run: () => on.run(index) })] };
}

/** The title of a page with its buttons, which stay while the text scrolls and are in the same place with the titles beside it. */
function headOf(view, width, on) {
  const { title } = view.page ?? {};
  const { writing } = on;
  if (!title) return [];
  const isChosen = on.chosen === "text" && !writing;
  const does = (text, key) => ({ text: paint(isChosen ? 7 : 4, text), run: () => on.run("text", key) });
  const acts = writing ? [{ text: paint(4, "Cancel"), run: writing.cancel }, "  ", { text: paint(4, "Done"), run: writing.save }] : view.page?.archived ? [] : [does("Edit", "e")];
  if (on.button) acts.push(" ", on.button);
  if (view.page?.isUnsaved && !writing) acts.unshift(paint(33, "Not saved"), "  ");
  return [rowOf(titleName(clean(title), Math.max(1, width - 20), on), "  ", ...acts)];
}

function pageLines(view, width, on) {
  const { title, body, about, mode, chats = [], lists = [] } = view.page ?? {};
  const { writing } = on;
  const says = about && wrap(clean(about), width - 10).map((text) => ({ text: paint(90, ` ${text}`), ...(body.edited && { run: () => on.run("text", "h") }) }));
  return [
    ...(title ? [{ index: "text", rows: [""] }] : []),
    ...(view.page?.archived ? [{ index: "restore", rows: [rowOf(paint(90, " This page is archived.  "), { text: paint(on.chosen === "restore" ? 7 : 4, "Bring it back"), run: () => on.run("restore") }), ""] }] : []),
    ...(writing ? writtenLines(writing, width - 2) : body?.text ? mode === "source" ? sourceLines(view.page, width - 2, on) : bodyLines(view.page, width - 2, { ...on, pages: view.pages }) : []),
    ...(writing || body?.text ? [{ rows: [""] }] : []),
    ...(writing && !view.failed ? [] : said(view, width)),
    ...chats.map((chat) => chatLine(chat, width, on)),
    ...(chats.length ? [{ rows: [""] }] : []),
    ...(on.extra.length ? [{ rows: [...on.extra, ""] }] : []),
    ...listLines(lists, width, on),
    ...(body?.text && !writing ? [{ rows: ["", ...says.map((one, i) => i === says.length - 1 ? rowOf(one, "  ", { text: paint(4, "Verify"), run: () => on.run("text", "v") }) : rowOf(one)), ""] }] : []),
  ];
}

/**
 * Shows or hides the titles of a page: at its side what the person chose stays for every page, and without room it is a list over the text.
 * @returns {boolean} whether the list over the text opened, where the keys go then
 */
export function toggleTitles(place, { saved, save }, went) {
  if (place.beside) {
    save({ titlesClosed: !saved.titlesClosed });
    return false;
  }
  place.titles = place.titles ? undefined : { since: went ?? "" };
  return Boolean(place.titles);
}

/** The rows of a page, with its titles at its right, or over its text if there is no room, which its button shows and hides. */
function titledRows(view, width, tall, followed, on) {
  const { writing, place } = on;
  const titles = view.page ? writing ? outlineOf(writing.text) : view.page.outline : [];
  const isWide = titles.length > 0 && width >= TEXT + TITLES;
  const isOpen = titles.length > 0 && !isWide && (place.titles?.since === (on.went ?? "") || (on.chosen !== on.went && /^heading /.test(on.chosen ?? "")));
  place.beside = isWide;
  const isClosed = Boolean(on.kept.saved.titlesClosed);
  const button = titles.length > 0 && {
    text: paint(on.chosen === "outline" ? 7 : (isWide ? !isClosed : isOpen) ? 1 : 90, " ≡ "),
    run() {
      if (isOpen) place.titles = undefined;
      else toggleTitles(place, on.kept, on.went);
      on.redraw?.();
    },
  };
  const isAtSide = isWide && !isClosed;
  const head = headOf(view, width, { ...on, button });
  const height = tall - head.length;
  const lines = pageLines(view, isAtSide ? width - TITLES : width, on);
  const flat = lines.flatMap(({ rows }) => rows);
  const written = (rows) => rows.reduce((sum, row) => sum + Bun.stripANSI(textOf(row)).replace(/\s/g, "").length, 0);
  if (isWide && place.top && place.wasClosed !== undefined && place.wasClosed !== isClosed) { // the lines are others: it stays at the text that was on top
    place.top = Math.max(0, flat.findIndex((_, i) => written(flat.slice(0, i + 1)) > place.passed));
  }
  place.wasClosed = isClosed;
  const starts = [];
  let total = 0;
  for (const { heading, rows } of lines) {
    if (heading !== undefined) starts[heading] = total;
    total += rows.length;
  }
  let read = 0;
  const titleRow = ({ title }, i, size) => ({
    text: paint(`heading ${i}` === on.chosen ? 7 : i === read ? 1 : 90, fit(`${i === read ? "▎" : " "}${clean(title)}`, size)),
    run() {
      place.titles = undefined;
      on.run(`heading ${i}`);
      [place.id, place.top] = [writing ? place.id : undefined, starts[i]]; // also one that was asked for already is gone to again
    },
  });
  /** The ones that fit, with the read one. */
  const listed = (size, most) => titles.map((one, i) => rowOf(titleRow(one, i, size))).slice(Math.max(0, Math.min(read - Math.floor(most / 2), titles.length - most))).slice(0, Math.max(0, most));
  const most = isOpen ? Math.min(titles.length, Math.floor(height / 2)) : 0;
  const over = most;
  const rows = scrolled(lines, height - over, followed, place);
  place.passed = written(flat.slice(0, place.top));
  if (titles.length) {
    const passed = Math.max(0, starts.findLastIndex((start) => start <= place.top + 1));
    read = on.reading(passed, titles.length, place.top >= total - (height - over), place.top > 0);
  }
  if (over) return [...head, ...listed(width - 1, most).map((row) => rowOf(" ", row)), ...rows];
  if (!isAtSide) return [...head, ...rows];
  const beside = ["", paint(90, " On this page"), ...listed(TITLES - 2, height - 2)];
  return [...head, ...Array.from({ length: height }, (_, i) => rowOf(filled(rows[i] ?? "", width - TITLES), "  ", beside[i] ?? ""))];
}

/**
 * All the rows of the center, as many as its height.
 * @param {any} view what createCenter() has in shown()
 * @param {number} width
 * @param {number} height
 * @param {Ways} on
 * @returns {import("./hits.js").Row[]}
 */
export function centerRows(view, width, height, on) {
  const at = on.writing ? "cursor" : on.chosen;
  const followed = { index: at, id: on.writing ? `cursor ${on.writing.at}` : at };
  if (String(on.place.id).startsWith("cursor ") !== Boolean(on.writing)) on.place.id = followed.id; // to open and to close the text leaves the page where it is
  const { filters } = view;
  const lines = {
    list() {
      const wide = columnsOf(view.rows, width);
      return [...topLines(view, width, on), ...said(view, width), ...view.rows.map((row) => itemLines(row, width, on, wide))];
    },
    log: () => [...said(view, width), ...view.rows.flatMap((row) => changeLines(row, width, on))],
    profile: () => profileLines(view, width, on),
    board: () => [
      ...(filters?.open && !on.hasColumn ? panelLines(filters, on) : []),
      ...(view.note ? filters?.on ? emptyLines(view.note, width, on) : said(view, width) : boardLines(view, width, on)),
    ],
    pages: () => [],
    places: () => [...(view.start ? [{ rows: [paint(1, fit(` ${clean(view.title)}`, width - 1)), ""] }] : []), ...said(view, width), ...view.adds.map(({ title }) => ({ index: ADDS, rows: [rowOf(" ", { text: paint(on.chosen === ADDS ? 7 : 4, `+ ${clean(title)}`), run: () => on.run(ADDS) })] })), ...(view.start?.length ? listLines(view.start, width, on) : [])],
  }[view.kind]();
  const rows = view.kind === "pages" ? titledRows(view, width, height, followed, on) : scrolled(lines, height, followed, on.place);
  return [...rows, ...Array(Math.max(0, height - rows.length)).fill("")];
}

/** What the column beside a board has. */
export const panelRows = ({ filters }, height, on) => scrolled(panelLines(filters, on), height, { index: on.chosen, id: on.chosen }, on.place);

/** The page that is written has what somebody else saves in it, and the cursor stays where it was. */
export function followPage({ page }, editor, editing) {
  const [before, after] = [editor.line.slice(0, editor.cursor), editor.line.slice(editor.cursor)];
  if (page) editing.follow(page.text);
  if (editor.line !== before + after) editor.cursor = editor.line.startsWith(before) ? before.length : Math.max(0, editor.line.length - after.length);
}
