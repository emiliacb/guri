/**
 * What a path with `view` returns, as `View` in guri.js says it: a list, a board or pages. It is plain data of a plugin, so it is read here before
 * any screen draws it. The browser loads this file too.
 */

import { whole } from "./places.js";
import { when } from "./thread.js";

/** The texts go in one line. */
export const line = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

export const byId = (list, id) => list.find((one) => one.id === id);

/** The view that keeps a channel, by its name, and then it is not with the others. */
export const viewOf = (views, name) => views.find(({ channel }) => channel && `${name}/`.startsWith(`#${channel}/`));

/** How a person reads the name of a channel. A page is its title, and nobody has to know that it is a channel. */
export function titleOf(views, name) {
  if (viewOf(views, name)?.kind !== "pages") return name;
  const last = name.slice(1).split("/").at(-1);
  return last[0].toUpperCase() + last.slice(1);
}

/** The channel that a row opens, which it says in its first action. */
export const channelIn = ({ actions: [first] = [] }) => first?.path === "GET /channels/:channel" ? first.input?.channel : undefined;

function listed(value, what) {
  if (!Array.isArray(value)) throw new Error(`the ${what} have to be a list`);
  return value;
}

/** Every action gets a key: its own, or its number. */
const actionsOf = (actions = []) => actions.map((action, i) => ({ ...action, title: line(action.title), confirm: line(action.confirm), key: [...line(action.key)].length === 1 ? line(action.key) : String(i + 1) }));

/** All the rows in one list, each one with the id of its `parent`. */
const rowsOf = (rows, parent) => listed(rows, "rows").flatMap(({ id, title, text, count, status, inside = [], actions }) => {
  if (id === undefined || !line(title)) throw new Error("each row needs an id and a title");
  return [{ id, title: line(title), name: line(title), text: line(text), count: Number.isInteger(count) ? count : undefined, status: line(status) || undefined, actions: actionsOf(actions), parent }, ...rowsOf(inside, id)];
});

const columnsOf = (columns) => listed(columns, "columns").map(({ title, cards = [], drop }) => ({
  title: line(title), drop,
  cards: listed(cards, "cards").map(({ id, title: name, text, note, at, agent, mark, since, live, last, needs, image, link, actions }) => {
    if (id === undefined || !line(name)) throw new Error("each card needs an id and a title");
    return { id, title: line(name), text: line(text), note: line(at ? `${note} ${when(at)}` : note), agent, mark: Boolean(mark), since, live: Boolean(live), last, needs: Boolean(needs), image, link: line(link), actions: actionsOf(actions) };
  }),
}));

/** The tree in one list, each page with its `depth`, its `version`, which is another one when what it says changes, and `where` it is: the titles of the ones that it is inside of. */
const pagesOf = (pages, root, above = []) => listed(pages, "pages").flatMap(({ name, title, channel, link, version, also = [], inside = [] }) => {
  if (channel === undefined || !line(name)) throw new Error("each page needs a channel and a name");
  return [{ name: line(name), title: line(title) || line(name), channel, link: line(link ?? name).toLowerCase(), version, also, depth: above.length, where: line(title) === root ? "" : [root, ...above].filter(Boolean).join(" / ") }, ...pagesOf(inside, root, [...above, line(title) || line(name)])];
});

/** The page that a [[name]] goes to: the one that is called so, or else one that `also` was. */
export function pageOf(pages, name) {
  const word = whole(name.trim().toLowerCase());
  return pages.find(({ link }) => link === word) ?? pages.find(({ also }) => also.includes(word));
}

/**
 * It throws if something is wrong.
 * @param {any} [data] without a `kind` it is a list
 * @returns {{ kind: string, title: string, items: any[], columns?: any[], filters?: any, pages?: any[], page?: any }} only a list has `items`
 */
export function readView({ kind = "list", title, rows = [], columns = [], filters, pages = [], page } = {}) {
  const read = {
    list: () => ({ items: rowsOf(rows) }),
    board: () => ({ items: [], columns: columnsOf(columns), filters }),
    pages: () => ({ items: [], pages: pagesOf(pages, line(title)), page: page && { ...page, title: line(page.title), body: { text: "", ...page.body }, chats: page.chats ?? [], outline: page.outline ?? [], lists: (page.lists ?? []).map(({ rows: links, ...list }) => ({ ...list, rows: links.map(({ text, at, ...link }) => ({ ...link, text: [text, at && when(at)].filter(Boolean).join(", ") })) })) } }),
  };
  if (!Object.hasOwn(read, kind)) throw new Error(`no screen can show a view of the kind ${line(kind)}`);
  return { kind, title: line(title), ...read[kind]() };
}
