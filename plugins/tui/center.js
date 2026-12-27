/** How the terminal draws what is in the place of the conversation: a list, a board or a page. What there is, and what the keys do, is in createCenter(). */
import { lasted, linksIn, pageOf, when } from "guri/ui";
import { rowOf, textOf } from "./hits.js";
import { areaRows, lineRow } from "./line.js";
import { headingsAt, markdownRows, paint, wrap } from "./markdown.js";
import { face, scrolled } from "./sidebar.js";
import { clean, fit, short } from "./text.js";

const COLUMN = 22; // the narrowest column of a board, and with less they go one below the other
const LIST = 30; // the same for the lists below a page
const TREE = 24; // columns of the pages, next to the one that is open
const BESIDE = 80; // columns from which they are next to it
const NOTE_ROWS = 3; // of what a card says
const LEAST = 3; // rows of a page that is written
const SPACE = "\xa0"; // it keeps the name of a link in one row

/** @typedef {{ rows: import("./hits.js").Row[], index?: any }} Line the rows of one thing, and the id of what they choose */
/** @typedef {{ chosen?: any, run: (id: any, key?: string) => void, small: any, colorOf: (name: string) => string | undefined, place: any, extra: import("./hits.js").Row[], naming: any, dragged?: any, writing?: { text: string, at: number, save: () => void, cancel: () => void } }} Ways `writing` is the page while it is written, with where the cursor is, `extra` is what goes below a page, over its lists, `place` where it is scrolled to */

const sizeOf = (row) => Bun.stringWidth(typeof row === "string" ? row : row.text);
const filled = (row, width) => rowOf(row, " ".repeat(Math.max(0, width - sizeOf(row))));
const said = ({ note, failed }, width) => note ? [{ rows: [...wrap(clean(note), width - 1).map((row) => paint(failed ? 31 : 90, ` ${row}`)), ""] }] : [];

/** One thing in two rows: its name, and what it says with what else can be done with it. */
function itemLines({ id, title, text, actions, header, news }, width, { chosen, run }) {
  if (header) return { rows: ["", paint(36, fit(` ${clean(header)}`, width))] };
  const others = actions.slice(1).map((action) => ({ text: paint(4, short(clean(action.title), 20)), run: () => run(id, action.key) }));
  const room = width - 2 - others.map((one) => sizeOf(one) + 2).reduce((a, b) => a + b, 0);
  const does = actions.length ? { run: () => run(id) } : {};
  return { index: id, rows: [
    rowOf({ text: paint(id === chosen ? 7 : 1, fit(` ${clean(title)}`, width - 3)) + (news ? " ●" : ""), ...does }),
    rowOf({ text: paint(90, fit(` ${clean(text)}`, Math.max(1, room))), ...does }, ...others.flatMap((one) => ["  ", one])),
  ] };
}

const profileLines = ({ name, role, about }, width, { colorOf, leave }) => [{ rows: [
  rowOf({ text: paint(4, " ‹ Back"), run: leave }), "",
  ` ${face(name, colorOf(name))} ${paint(1, short(clean(name), width - 6))}`, paint(90, ` ${clean(role)}`), "",
  ...about.split("\n").flatMap((line) => wrap(clean(line), width - 2)).map((row) => ` ${row}`),
] }];

/** A change, with what there was before it below when it is open. */
function changeLines({ id, title, open, versions, restores }, width, { chosen, run }) {
  const name = { text: paint(id === chosen ? 7 : 1, fit(` ${versions.length ? open ? "▾" : "▸" : " "} ${clean(title)}`, width - 1)), ...(versions.length && { run: () => run(id) }) };
  const had = open ? versions.flatMap((one) => [paint(90, `   ${clean(one.title)}`), ...wrap(clean(one.text), width - 4).map((row) => `   ${row}`), ""]) : [];
  if (restores) had.push(rowOf("  ", { text: paint(7, " Restore what it said before "), run: () => run(id, "r") }), "");
  return { index: id, rows: [rowOf(name), ...had] };
}

function cardLines({ id, title, text, note, agent, mark, since, live, held, image, link }, width, { chosen, run, colorOf, dragged }, drag) {
  const clock = held || (dragged && dragged.id === id) ? " ↔" : live && since ? ` ${lasted(Date.now() - since)}` : "";
  const name = fit(` ${clean(title)}`, Math.max(1, width - 5 - clock.length - (mark ? 2 : 0)));
  const says = wrap(clean(note || text), width - 2);
  const rows = [
    `${agent ? face(agent, colorOf(agent)) : "   "}${paint(id === chosen ? 7 : 1, name)}${mark ? " ●" : ""}${paint(33, clock)}`,
    ...says.slice(0, NOTE_ROWS).map((row, i) => paint(note ? 39 : 90, i === NOTE_ROWS - 1 && says.length > NOTE_ROWS ? fit(`${row}…`, width - 2) : row)),
    ...(image ? [paint(90, "▣ An image")] : link ? [paint(90, short(clean(link), width - 2))] : []),
  ];
  return { index: id, rows: [...rows.map((row) => rowOf({ text: row, run: () => run(id), ...(drag && { drag: { ...drag, id } }) })), ""] };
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

const boardLines = (columns, width, on) => beside(columns, width, COLUMN, on.chosen, ({ title, cards, drop }, size, index) =>
  [{ rows: [rowOf({ text: paint(on.dragged?.over === index ? 7 : 1, fit(clean(title), size - 1)), ...(drop && { drag: { where: "center", index } }) }), ""] }, ...(cards.length ? cards.map((card) => cardLines(card, size, on, drop && { where: "center", index })) : [{ rows: [paint(90, "Nothing"), ""] }])]);

/** Where a card can be left while the columns are next to each other: from a column to the one after the last. */
export const columnsAt = ({ columns = [] }, width) => width < columns.length * COLUMN ? [] : columns.map((_, index) => {
  const size = Math.floor(width / columns.length);
  return { from: index * size, to: (index + 1) * size, drag: { where: "center", index } };
});

/** The pages that a list has, each one in a row. */
const listLines = (lists, width, on) => beside(lists, width, LIST, on.chosen, ({ title, rows }, size, list) => [{ rows: [paint(90, ` ${clean(title)}`)] }, ...rows.map(({ title: name, text }, i) => {
  const id = `row ${list} ${i}`;
  const link = short(clean(name), text ? Math.floor(size / 2) : size - 3);
  return { index: id, rows: [rowOf(" ", { text: paint(id === on.chosen ? 7 : "4;36", link), run: () => on.run(id) }, paint(90, `  ${short(clean(text), Math.max(1, size - 4 - Bun.stringWidth(link)))}`))] };
}), { rows: [""] }]);

/** The headings of the page that is open. */
const outlineLines = ({ page }, width, { chosen, run }) => page?.outline.length ? [{ rows: ["", paint(90, " On this page")] }, ...page.outline.map(({ title, depth }, i) => {
  const id = `heading ${i}`;
  return { index: id, rows: [rowOf({ text: paint(id === chosen ? 7 : 90, fit(` ${"  ".repeat(depth)}${clean(title)}`, width - 1)), run: () => run(id) })] };
})] : [];

function treeLines({ pages, page }, width, { chosen, run, naming, small }) {
  const fieldAt = (depth) => ({ index: "field", rows: [` ${"  ".repeat(depth)}${lineRow(small, width - 3 - 2 * depth, naming.hint)}`] });
  return [
    { index: "new", rows: [rowOf(paint(90, fit(" Pages", width - 13)), { text: paint(chosen === "new" ? 7 : 90, " + New page "), run: () => run("new") })] },
    ...pages.flatMap(({ title, channel, depth }) => {
      if (naming?.renames === channel) return [fieldAt(depth)];
      const id = `page ${channel}`;
      const style = id === chosen ? 7 : channel === page?.channel ? 1 : 90;
      const row = { index: id, rows: [rowOf({ text: paint(style, fit(` ${"  ".repeat(depth)}${clean(title)}`, width - 1)), run: () => run(id) })] };
      return naming?.inside === channel ? [row, fieldAt(depth + 1)] : [row];
    }),
    ...(naming && !naming.inside && !naming.renames ? [fieldAt(0)] : []),
  ];
}

/** The words of a link stay in one row. */
const marked = (text) => clean(text).replace(/\[\[[^[\]\n]+\]\]/g, (link) => link.replaceAll(" ", SPACE));

/** The rows of a text where each [[name]] can be pressed. The one of a page that is not there is gray. */
function linkedRows(text, width, { chosen, run, pages }) {
  const names = linksIn(text);
  return markdownRows(marked(text), width).map((row) => rowOf(...row.split(/(\[\[[^[\]]+\]\])/).filter(Boolean).map((part) => {
    const name = part.match(/^\[\[(.+)\]\]$/)?.[1].replaceAll(SPACE, " ").trim();
    return names.includes(name) ? { text: paint(`link ${name}` === chosen ? 7 : pageOf(pages, name) ? "4;36" : "4;90", name), run: () => run(`link ${name}`) } : part;
  })));
}

/** How wide the text of a page is. */
export const roomOf = (width) => (width < BESIDE ? width : width - TREE) - 2;

/** The text of a page while it is written, in the place where it is read. */
function writtenLines(writing, width) {
  const rows = writing.text ? areaRows(writing, width + 1, Infinity) : [lineRow(writing, width, "Write…")];
  while (rows.length < LEAST) rows.push("");
  return rows.map((row) => ({ index: row.includes("\x1b[7m") ? "cursor" : undefined, rows: [` ${row}`] }));
}

/** How the link that the keys chose is painted, to find its row. */
const chosenLink = (chosen) => String(chosen).startsWith("link ") ? paint(7, String(chosen).slice("link ".length)) : "\0";

/** The text of a page. When a heading is chosen, all that is below it goes with it, so as much as there is room for is seen. */
function bodyLines({ body }, width, on) {
  const starts = headingsAt(marked(body.text), width);
  let next = 0;
  return linkedRows(body.text, width, on).map((row, i) => {
    if (starts.includes(i)) next++;
    const isChosen = `heading ${next - 1}` === on.chosen || textOf(row).includes(chosenLink(on.chosen));
    return { index: isChosen ? on.chosen : undefined, rows: [rowOf(" ", row)] };
  });
}

function pageLines(view, width, on) {
  const { title, body, changed, chats = [], lists = [] } = view.page ?? {};
  const { writing } = on;
  const isChosen = on.chosen === "text" && !writing;
  const does = (text, key) => ({ text: paint(isChosen ? 7 : 4, text), run: () => on.run("text", key) });
  const about = changed && { text: paint(90, ` ${body.edited ? "Changed" : "Written"} by ${clean(changed.by)}, ${when(changed.at)}`), ...(body.edited && { run: () => on.run("text", "h") }) };
  const acts = writing ? [{ text: paint(4, "Cancel"), run: writing.cancel }, "  ", { text: paint(4, "Save"), run: writing.save }] : ["        ", does("Edit", "e")]; // in the same columns
  return [
    ...(title ? [{ index: "text", rows: [rowOf(paint(1, fit(` ${clean(title)}`, Math.max(1, width - 16))), "  ", ...acts), rowOf(...(about ? [about] : [])), ""] }] : []),
    ...(view.page?.archived ? [{ index: "restore", rows: [rowOf(paint(90, " This page is archived.  "), { text: paint(on.chosen === "restore" ? 7 : 4, "Bring it back"), run: () => on.run("restore") }), ""] }] : []),
    ...(writing ? writtenLines(writing, width - 2) : body?.text ? bodyLines(view.page, width - 2, { ...on, pages: view.pages }) : []),
    ...(writing || body?.text ? [{ rows: [""] }] : []),
    ...(writing && !view.failed ? [] : said(view, width)),
    ...chats.map(({ id, name, progress }) => ({ index: `chat ${id}`, rows: [rowOf({ text: ` ${face(progress.agent, on.colorOf(progress.agent))}${paint(`chat ${id}` === on.chosen ? 7 : 1, ` ${clean(name.split("/").at(-1))} `)}`, run: () => on.run(`chat ${id}`) })] })),
    ...(chats.length ? [{ rows: [""] }] : []),
    ...(on.extra.length ? [{ rows: [...on.extra, ""] }] : []),
    ...listLines(lists, width, on),
  ];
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
  const isWide = view.kind === "pages" && width >= BESIDE;
  const at = on.naming ? "field" : on.writing ? "cursor" : on.chosen;
  const followed = { index: at, id: on.writing ? `cursor ${on.writing.at}` : at };
  if (String(on.place.id).startsWith("cursor ") !== Boolean(on.writing)) on.place.id = followed.id; // to open and to close the text leaves the page where it is
  const lines = {
    list: () => [...said(view, width), ...view.rows.map((row) => itemLines(row, width, on))],
    log: () => [...said(view, width), ...view.rows.map((row) => changeLines(row, width, on))],
    profile: () => profileLines(view, width, on),
    board: () => view.note ? said(view, width) : boardLines(view.columns, width, on),
    pages: () => [...(isWide ? [] : [...treeLines(view, width, on), { rows: [""] }]), ...pageLines(view, isWide ? width - TREE : width, on)],
  }[view.kind]();
  const rows = scrolled(lines, height, followed, on.place);
  const all = [...rows, ...Array(Math.max(0, height - rows.length)).fill("")];
  if (!isWide) return all;
  on.place.tree ??= {};
  const tree = scrolled([...treeLines(view, TREE, on), ...outlineLines(view, TREE, on)], height, followed, on.place.tree);
  return all.map((row, i) => rowOf(filled(tree[i] ?? "", TREE - 1), paint(90, "│"), row));
}
