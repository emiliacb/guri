/**
 * What is in the center instead of a conversation: a view of a plugin that is a list or a board, or the page that a channel is. A list and a board
 * cover the conversation, and the input too. A page is written in its input. The browser loads this file too.
 */
import { changesOf } from "./changes.js";
import { canEdit } from "./editing.js";
import { workOf } from "./jobs.js";
import { ACROSS, STEP, hint, hintsOfActions } from "./keys.js";
import { threadOf } from "./thread.js";
import { channelIn, viewOf } from "./view.js";

const EMPTY = {
  list: "Nothing here yet. Ask an agent for it in any conversation.",
  board: "No agent has work yet. Ask one for something in any conversation, and here you see how it goes.",
  pages: "Nothing here yet. What you write below is the first part of the page.",
};
const TABS = "tabs"; // the stop over the columns of a board
const LINK = /\[\[([^[\]\n]+)\]\]/g;
const CODE = /(?<!`)(`+)(?!`)[^]*?(?<!`)\1(?!`)/g;

/** The names of the pages that a text links to, but not in a code. */
export const linksIn = (text) => [...text.replace(CODE, " ").matchAll(LINK)].map(([, name]) => name.trim());

/**
 * @typedef {{ id: string | number, column?: number, does: { title: string, name?: string, key?: string, run: () => void }[] }} Stop something to choose. Enter or a click does the first thing. `name` is what the mouse presses
 * @param {object} options
 * @param {any} options.app
 * @param {(path: string, action: any, stays: boolean) => void} options.act does an action of a view
 * @param {(path: string, input: object) => Promise<any>} options.edit
 * @param {(channel: number | string) => void} options.go
 * @param {(start: string) => void} options.seek
 * @param {(message: any) => void} options.change writes a message again
 * @param {(text: string) => void} options.copy
 * @param {any} options.changes what createChanges() has
 * @param {() => void} options.redraw
 */
export function createCenter({ app, changes, act, edit, go, seek, change, copy, redraw }) {
  const { state } = app;
  let at; // the id of the chosen stop
  let by; // what chose it: the "keys", which are in the page or in the messages and not in the input, or the "mouse", and then they are still for the input
  let naming; // the field for the name of a new page
  const unfolded = new Set(); // the changes that say what there was before

  const covers = () => Boolean(state.center);
  const hasKeys = () => covers() || by === "keys";
  const keeper = () => viewOf(app.views().filter(({ kind }) => kind === "pages"), app.placeName(state.channel));

  /** The changes of something, of kind `log`. */
  function logShown(place) {
    const { log, error } = changes.of(place) ?? {};
    const now = app.messages(state.channel).find(({ id }) => id === place.message)?.content.text;
    const rows = changesOf(log ?? [], now).map((one) => ({ ...one, open: unfolded.has(one.id) }));
    return { kind: "log", title: place.title, rows, note: error || (!log ? "…" : rows.length ? "" : "Nothing was changed yet."), failed: Boolean(error) };
  }

  function openLog(place) {
    unfolded.clear();
    at = undefined;
    changes.ask(place);
    Object.assign(state, { center: { log: place }, notice: "" });
  }

  /** What each kind of view has, and how many things there are in it. */
  const READ = {
    list({ items }) {
      const rows = [...new Set([undefined, ...items.map(({ status }) => status)])].flatMap((header) => [...(header ? [{ header }] : []), ...items.filter(({ status }) => status === header)]);
      return [{ rows: rows.map((one) => one.header ? one : { ...one, news: app.unseen(channelIn(one)) > 0 }) }, rows.length];
    },
    board({ columns }) {
      const { tabs } = workOf(app.places(), app.agents(), { only: state.only });
      const only = tabs.find(({ current }) => current)?.path;
      const seen = columns.map((column) => ({ ...column, cards: column.cards.filter(({ agent }) => !only || agent === only) }));
      return [{ tabs, columns: seen }, seen.flatMap(({ cards }) => cards).length];
    },
    pages({ pages, page }) {
      if (page?.channel !== state.channel) return [{ pages, page: undefined }]; // the one of another channel can be there until this one comes
      const tasks = page.tasks.map((id) => app.places().find((one) => one.id === id)).filter((one) => one && one.task.state !== "done");
      return [{ pages, page: { ...page, tasks } }, page.parts.length];
    },
  };

  /** What to draw, or nothing for a conversation. `note` is what to say when there is nothing else, or what `failed`. */
  function shown() {
    if (state.center?.log) return logShown(state.center.log);
    const path = state.center?.path ?? keeper()?.path;
    if (!path) return;
    const { kind = "list", title, loaded, error, ...view } = app.view(path, true);
    const [what, count] = READ[kind](view);
    const note = !loaded || count === undefined ? "…" : count ? "" : EMPTY[kind];
    return { path, kind, title: title || app.views().find((one) => one.path === path)?.title || "", ...what, note: error || note, failed: Boolean(error) };
  }

  /** A page that is not there is created. */
  function follow(name) {
    const page = shown().pages.find(({ link }) => link === name.toLowerCase());
    if (page) return go(page.channel ?? `#${keeper().channel}`);
    create(name);
  }

  /** Opens the field for the name of a new page, which can be `inside` another one, or for another name of the one that it `renames`. */
  function ask({ start = "", ...options } = {}) {
    const { renames: channel, inside } = options;
    const rename = (name) => name === start.toLowerCase() || edit("PATCH /channels/:channel", { channel, name });
    naming = { start, hint: "name of the page", ...options, save: (name) => channel ? rename(name.toLowerCase()) : create(name, inside) };
  }

  /** Makes a page and opens it. Nothing if it went wrong, which edit() says. */
  async function create(name, inside) {
    const output = await edit(`${shown().path.replace("GET", "POST")}/pages`, { name, inside });
    if (output) go(output.join);
    return output;
  }

  /** @returns {Stop} */
  const stopOf = (message) => ({ id: `message ${message.id}`, does: [
    canEdit(message) && { title: "changes it", name: "Edit", key: "e", run: () => change(message) },
    { title: "copies it", name: "Copy", key: "c", run: () => copy(message.content.text) },
    message.edited && { title: "shows its changes", name: "Changes", key: "h", run: () => openLog({ path: "GET /messages/:id/log", input: { id: message.id }, message: message.id, title: `Changes of what ${message.author} wrote` }) },
  ].filter(Boolean) });
  const stop = (id, title, run, more) => ({ id, ...more, does: [{ title, run }] });
  const stopsOf = (rows, path, column) => rows.filter(({ actions }) => actions?.length).map(({ id, actions }) => ({
    id, column, does: actions.map((action, i) => ({ title: action.title, key: action.key, run: () => act(path, action, i > 0) })),
  }));

  /** What there is to choose in each kind of view, in its order. */
  const STOPS = {
    log: ({ rows }) => rows.map(({ id, open, versions }) => versions.length ? stop(id, open ? "hides what it had" : "shows what it had before", () => { if (!unfolded.delete(id)) unfolded.add(id); }) : { id, does: [] }),
    list: ({ rows, path }) => stopsOf(rows, path),
    board: ({ columns, path }) => [{ id: TABS, does: [] }, ...columns.flatMap(({ cards }, column) => stopsOf(cards, path, column))],
    pages({ pages, page = { parts: [], tasks: [] } }) {
      const linked = new Set(); // each link is there once
      const linksOf = ({ content }) => linksIn(content.text).filter((name) => !linked.has(name) && linked.add(name));
      return [
        ...pages.map(({ channel, link }) => stop(`page ${channel}`, "opens it", () => follow(link), { channel })),
        stop("new", "makes a new page", () => ask()),
        ...page.parts.flatMap((part) => [...linksOf(part).map((name) => stop(`link ${name}`, `goes to ${name}`, () => follow(name))), stopOf(part)]),
        ...page.tasks.map(({ id }) => stop(`task ${id}`, "opens it", () => go(id))),
      ];
    },
  };

  /** @returns {Stop[]} */
  function stops() {
    const view = shown();
    if (view) return STOPS[view.kind](view);
    const all = state.channel === null ? [] : threadOf(app.messages(state.channel), false);
    return all.filter(({ message }) => message?.content.text && !message.content.child).map(({ message }) => stopOf(message));
  }

  /** Without one chosen, a conversation starts at its last message. */
  function chosen() {
    if (!hasKeys() && !by) return;
    const all = stops();
    return all.find(({ id }) => id === at) ?? (shown() ? all.find(({ id }) => id !== TABS) ?? all[0] : all.at(-1));
  }

  /** The one that an arrow goes to, or nothing out of the columns, which only a board has. On its tabs it goes to the board of another agent. */
  function next(all, from, key) {
    const step = STEP[key] ?? ACROSS[key];
    if (STEP[key]) {
      const above = from.id === TABS ? all[1]?.column : from.column;
      const same = all.filter(({ id, column }) => id === TABS || column === above);
      return same.at((same.indexOf(from) + step) % same.length);
    }
    if (from.id === TABS) {
      const { tabs } = shown();
      const tab = tabs[tabs.findIndex(({ current }) => current) + step];
      if (tab) state.only = tab.path;
      return from;
    }
    const beyond = all.filter(({ column }) => (column - from.column) * step > 0);
    const column = beyond.at(step > 0 ? 0 : -1)?.column;
    return beyond.find((one) => one.column === column);
  }

  /** Leaves the keys for the input. */
  function rest() { by = undefined; }

  /** Does something of a stop: the first thing, or the one of a key. */
  function run(id, key) {
    const does = stops().find((one) => one.id === id)?.does ?? [];
    rest();
    does.find((one) => !key || one.key === key)?.run();
  }

  return {
    shown,
    covers,
    /** Whether the keys choose there, and are not for the input. */
    hasKeys,
    stops,
    chosen: () => chosen()?.id,
    /** The channel of the page that is chosen in the list of pages. */
    page: () => chosen()?.channel,
    open(path) {
      const view = app.views().find((one) => one.path === path);
      at = undefined;
      if (view?.kind === "pages") go(`#${view.channel}`);
      else Object.assign(state, { center: { path }, notice: "" });
    },
    openLog,
    /** Gives the keys to what is on the page, or to the messages. */
    pick() {
      at = undefined;
      by = !covers() && stops().length > 0 ? "keys" : undefined;
    },
    /** A click on a message, to see what can be done with it. */
    choose(id) {
      at = id;
      by = stops().some((one) => one.id === id) ? "mouse" : undefined;
    },
    rest,
    leave() {
      const had = hasKeys() || Boolean(by);
      rest();
      state.center = undefined;
      return had;
    },
    run,
    /** @returns {boolean | undefined} nothing if the key is not for the center */
    press(key) {
      if (!hasKeys()) return void rest();
      const all = stops();
      const chosenId = chosen()?.id;
      const from = all.find(({ id }) => id === chosenId);
      if (STEP[key] || ACROSS[key]) {
        const to = from && next(all, from, key);
        if (!to && covers() && ACROSS[key]) return; // for the sidebars
        at = (to ?? from)?.id;
      } else if (from && (key === "enter" || from.does.some((one) => one.key === key))) run(from.id, key === "enter" ? undefined : key);
      else if (covers() && (key === "#" || key === "@")) seek(key);
      else if (!covers() && key.length === 1 && key >= " ") {
        rest();
        return false;
      } else if (key.startsWith("ctrl+") || key < " ") return;
      return true;
    },
    /** What can be done with the chosen one, or nothing if the keys are for the input. The mouse presses each one. */
    ways() {
      const { id, does = [] } = chosen() ?? {};
      if (by === "mouse") return does.map(({ name, key }) => ({ text: name, run: () => run(id, key) }));
      const goes = id === TABS ? [hint("left right", "change the agent"), hint("down", "goes in")] : [];
      return hasKeys() ? [...goes, ...hintsOfActions(does), hint("escape", "goes back")] : undefined;
    },
    ask,
    naming: () => naming,
    leaveName() { naming = undefined; },
  };
}
