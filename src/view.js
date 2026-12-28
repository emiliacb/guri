/**
 * What a path with `view` returns, as `View` in guri.js says it: a list, a board or pages. It is plain data of a plugin, so it is read here before
 * any screen draws it. The browser loads this file too.
 */

import { fold } from "./places.js";
import { when } from "./thread.js";

/** How a time in a list of parts is written, in the clock of who looks. */
const TIMES = {
  at: (ms) => when(ms).replace(" at ", ", "), // Bun and a browser join them differently
  time: (ms) => new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }),
  day: (ms) => new Date(ms).toLocaleDateString("en-GB", { weekday: "long" }),
};
const written = (part) => typeof part === "object" ? Object.entries(part).map(([as, ms]) => TIMES[as](ms)).join("") : part;

/** The texts go in one line. One can come in parts, where `{ at }`, `{ time }` and `{ day }` are times. */
export const line = (value) => String((Array.isArray(value) ? value.map(written).join("") : value) ?? "").replace(/\s+/g, " ").trim();

/** A time as it is written here. An hour alone is the next one that there is. */
function timeOf(written) {
  const [, hour, minute] = written.match(/^(\d\d?):(\d\d)$/) ?? [];
  if (!(hour < 24 && minute < 60)) return Date.parse(/^\d{4}-\d\d-\d\d$/.test(written) ? `${written}T00:00` : written.replace(" ", "T")); // a day alone would be the one of London
  const at = new Date();
  if (at.setHours(hour, minute, 0, 0) <= Date.now()) at.setDate(at.getDate() + 1);
  return at.getTime();
}

/** A written time with one of its parts moved, like Date or Hours, for the pickers of the terminal and the window. As it is if it is no time. */
export function stepped(written, part, by) {
  const text = written.trim();
  const local = /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d$/.test(text) ? text : new Date(timeOf(text)).toLocaleString("sv");
  const at = new Date(`${local.replace(" ", "T")}Z`); // as if it was in UTC, where no hour is missing
  if (Number.isNaN(at.getTime())) return written;
  const day = at.getUTCDate();
  at[`setUTC${part}`](at[`getUTC${part}`]() + by);
  if ((part === "Month" || part === "FullYear") && at.getUTCDate() !== day) at.setUTCDate(0); // a month without that day would give the next one
  return at.toISOString().slice(0, 16).replace("T", " ");
}

/** The day and the hour that a picker is on: the ones that are written, the day alone while its hour is half written, or now. */
export function pickedIn(written) {
  const all = [written, written.trim().slice(0, 10)].map((one) => stepped(one, "Date", 0));
  return (all.find((one) => /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(one)) ?? new Date().toLocaleString("sv")).slice(0, 16).split(" ");
}

/** What the form of an action gives to its path: what was changed, with the times in UTC. */
export const givenBy = ({ input, fields }, values) => ({ ...input, ...Object.fromEntries(fields.flatMap(({ name, value, time, kind }) => {
  const said = kind === "long" ? (text) => String(text ?? "").trim() : line; // of a long one, its lines are part of it
  if (values[name] === undefined || said(values[name]) === said(value)) return [];
  const at = time === undefined ? NaN : timeOf(values[name].trim());
  return [[name, Number.isNaN(at) ? values[name] : new Date(at).toISOString().slice(0, 16)]];
})) });

/** How a screen writes the name of something that can be done, which a plugin can give without a capital letter. */
export const capital = (text) => text.replace(/^./u, (letter) => letter.toUpperCase());

export const byId = (list, id) => list.find((one) => one.id === id);

/** The view that keeps a channel, by its name, and then it is not with the others. */
export const viewOf = (views, name) => views.find(({ channel }) => channel && `${name}/`.startsWith(`#${channel}/`));

/** What a part of the name of a channel opens: its `channel`, or the `view` that keeps all that is inside it, if that one is of pages or the person has no such channel. */
export function wayTo(app, path) {
  const view = app.views().find(({ channel }) => channel && path === `#${channel}`);
  const place = app.places().find(({ name }) => name === path);
  return view && (view.kind === "pages" || !place) ? { view: view.path } : { channel: place?.id };
}

/** The name of a page as a person reads it: as it was written, or with a first capital letter if it has none. */
export const pageTitle = (name) => /\p{Lu}/u.test(name) ? name : capital(name);

/** How a person reads the name of a channel. A page is its title, and nobody has to know that it is a channel. */
export function titleOf(views, name) {
  const view = viewOf(views, name);
  if (view?.kind !== "pages") return name;
  return pageTitle(name.slice(1).split("/").at(-1));
}

/** How a place is said where its # or @ is not: its `name` alone with the `icon` of what it is, or the `face` of who a private conversation is with, its whole `title`, and the `picture` that a channel has over its icon. */
export function signedOf(app, channel) {
  const title = app.titleOf(channel);
  const full = app.placeName(channel);
  const face = full.startsWith("@") ? full : undefined;
  return { title, name: title.replace(/^#/, ""), face, icon: face ? undefined : (title !== full && viewOf(app.views(), full)?.icon) || "hash", picture: pictureIn(app, full) };
}

/** The file of the picture of a channel by its name, or nothing for its icon. */
export const pictureIn = (app, name) => app.places().find((one) => one.name === name)?.picture;

/** The channel that a row opens, which it says in its first action. */
export const channelIn = ({ actions: [first] = [] }) => first?.path === "GET /channels/:channel" ? first.input?.channel : undefined;

function listed(value, what) {
  if (!Array.isArray(value)) throw new Error(`the ${what} have to be a list`);
  return value;
}

/** What a screen may open: nothing else goes to the computer, and a line break in what a terminal copied could run it when it is pasted. */
export const addressOf = (text) => /^https?:\/\/[^\s\p{C}]+$/u.test(text) ? text : undefined;

/** Every action gets a key: its own, or its number. */
export const actionsOf = (actions = []) => actions.map((action, i) => ({
  ...action, title: line(action.title), confirm: line(action.confirm), key: [...line(action.key)].length === 1 ? line(action.key) : String(i + 1),
  open: action.open === true || addressOf(action.open), save: action.save === true,
  ...(action.fields && { fields: action.fields.map((field) => field.time === undefined ? field : { ...field, value: new Date(field.time).toLocaleString("sv").slice(0, 16) }) }),
}));

const besideOf = ({ about, groups = [], actions, ...beside }) => ({
  ...beside, about: String(about ?? ""), actions: actionsOf(actions),
  groups: groups.map(({ title, facts, empty }) => ({ title: line(title), empty: line(empty), facts: facts.map((fact) => fact.map(line)) })),
});

/** All the rows in one list, each one with the id of its `parent`. */
const rowsOf = (rows, parent) => listed(rows, "rows").flatMap(({ id, title, text, count, status, inside = [], actions = [], beside, folds, drop, stays, icon, facts = [], at }) => {
  if (id === undefined || !line(title)) throw new Error("each row needs an id and a title");
  return [{ id, title: line(title), name: line(title), text: line(text), count: Number.isInteger(count) ? count : undefined, status: line(status) || undefined, actions: actionsOf(folds ? [{ title: "show what is inside", folds: true }, ...actions] : actions), parent, ...(drop && { drop }), ...(stays && { stays }), ...(beside && { beside: besideOf(beside) }), ...(icon && { icon: line(icon), facts: listed(facts, "facts of a row").map(line), at: Number.isFinite(at) ? when(at) : "" }) }, ...rowsOf(inside, id)];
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
  return [{ name: line(name), title: line(title) || line(name), channel, link: line(link ?? name), version, also, depth: above.length, where: [root, ...above].filter(Boolean).join(" / ") }, ...pagesOf(inside, root, [...above, line(title) || line(name)])];
});

/** The page that a [[name]] goes to: the one that is called so, or else one that `also` was. */
export function pageOf(pages, name) {
  const word = name.trim();
  const isIt = (one) => fold(one) === fold(word);
  return pages.find(({ link }) => link === word) ?? pages.find(({ link }) => isIt(link)) ?? pages.find(({ also }) => also.some(isIt));
}

const listsOf = (lists = []) => lists.map(({ rows, ...list }) => ({ ...list, rows: rows.map(({ text, at, ...row }) => ({ ...row, text: [text, at && when(at)].filter(Boolean).join(", ") })) }));

/**
 * It throws if something is wrong.
 * @param {any} [data] without a `kind` it is a list
 * @returns {{ kind: string, title: string, items: any[], columns?: any[], filters?: any, pages?: any[], start?: any[], lists?: any[], page?: any, about?: string }} only a list has `items`
 */
export function readView({ kind = "list", title, about, rows = [], columns = [], filters, pages = [], start, lists, page } = {}) {
  const read = {
    list: () => ({ items: rowsOf(rows), ...(about && { about: line(about) }) }),
    board: () => ({ items: [], columns: columnsOf(columns), filters }),
    pages: () => ({ items: [], pages: pagesOf(pages, line(title)), start: listsOf(start), lists: listsOf(lists), page: page && { ...page, title: line(page.title), body: { text: "", ...page.body }, chats: page.chats ?? [], lists: listsOf(page.lists) } }),
  };
  if (!Object.hasOwn(read, kind)) throw new Error(`no screen can show a view of the kind ${line(kind)}`);
  return { kind, title: line(title), ...read[kind]() };
}

/** The rows of a list that are `inside` one, or at its top, each one with its `depth`. What is inside of one that `folds` is seen when it is opened. */
export const nested = (rows, inside) => rows.reduce((seen, one) => {
  const above = byId(seen, one.parent);
  if (one.parent === inside || (above && !above.actions[0]?.folds)) seen.push({ ...one, depth: above ? above.depth + 1 : 0 });
  return seen;
}, []);
