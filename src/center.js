/**
 * What is in the center instead of a conversation: a view of a plugin that is a list or a board, or the page that a channel is. A list and a board
 * cover the conversation, and the input too. A page is written in its input. The browser loads this file too.
 */
import { workOf } from "./jobs.js";
import { channelIn, viewOf } from "./view.js";

const EMPTY = {
  list: "Nothing here yet. Ask an agent for it in any conversation.",
  board: "No agent has work yet. Ask one for something in any conversation, and here you see how it goes.",
  pages: "Nothing here yet. What you write below is the first part of the page.",
};
const LINK = /\[\[([^[\]\n]+)\]\]/g;

/** The names of the pages that a text links to. */
export const linksIn = (text) => [...text.matchAll(LINK)].map(([, name]) => name.trim());

/**
 * @typedef {{ id: string | number, column?: number, does: { title: string, key?: string, run: () => void }[] }} Stop something to choose. Enter or a click does the first thing
 * @param {object} options
 * @param {any} options.app
 * @param {(path: string, action: any, stays: boolean) => void} options.act does an action of a view
 * @param {(path: string, input: object) => Promise<any>} options.edit
 * @param {(channel: number | string) => void} options.go
 * @param {(start: string) => void} options.seek
 * @param {() => void} options.redraw
 */
export function createCenter({ app, act, edit, go, seek, redraw }) {
  const { state } = app;
  let at; // the id of the chosen stop
  let picking = false; // whether the keys are in the page, and not in the input
  let naming; // the field for the name of a new page

  const covers = () => Boolean(state.center);
  const keeper = () => viewOf(app.views().filter(({ kind }) => kind === "pages"), app.placeName(state.channel));

  /** What to draw, or nothing for a conversation. `note` is what to say when there is nothing else, or what `failed`. */
  function shown() {
    const path = state.center?.path ?? (state.asMessages === state.channel ? undefined : keeper()?.path);
    if (!path) return;
    const { kind = "list", title, items, columns = [], pages = [], page, loaded, error } = app.view(path, true);
    const row = app.views().find((one) => one.path === path);
    const { tabs } = workOf(app.places(), app.agents(), { only: state.only });
    const only = tabs.find(({ current }) => current)?.path;
    const isHere = kind !== "pages" || page?.channel === state.channel; // the page of another channel can be there until the one of this one comes
    const what = {
      list: () => ({ rows: [undefined, ...new Set(items.map(({ status }) => status).filter(Boolean))].flatMap((status) => [...(status ? [{ header: status }] : []), ...items.filter((one) => one.status === status).map((one) => ({ ...one, news: app.unseen(channelIn(one)) > 0 }))]) }),
      board: () => ({ tabs, columns: columns.map((column) => ({ ...column, cards: column.cards.filter(({ agent }) => !only || agent === only) })) }),
      pages: () => ({ pages, page: isHere ? { ...page, tasks: page.tasks.map((id) => app.places().find((one) => one.id === id)).filter(Boolean) } : undefined }),
    }[kind]();
    const isEmpty = { list: () => !items.length, board: () => what.columns.every(({ cards }) => !cards.length), pages: () => !what.page?.parts.length }[kind]();
    return { path, kind, title: title || row?.title || "", ...what, note: error || (loaded && isHere ? isEmpty ? EMPTY[kind] : "" : "…"), failed: Boolean(error) };
  }

  /** A page that is not there is created. */
  function follow(name) {
    const page = shown().pages.find(({ link }) => link === name.toLowerCase());
    if (page) return go(page.channel ?? `#${keeper().channel}`);
    create(name);
  }

  /** Makes a page and opens it. Nothing if it went wrong, which edit() says. */
  async function create(name) {
    const output = await edit(`${shown().path.replace("GET", "POST")}/pages`, { name });
    if (output) go(output.join);
    return output;
  }

  /** What there is to choose, in its order. @returns {Stop[]} */
  function stops() {
    const { path, kind, rows, columns, pages, page } = shown() ?? {};
    const doing = (actions) => actions.map(({ title, key }, i) => ({ title, key, run: () => act(path, actions[i], i > 0) }));
    if (kind === "list") return rows.filter(({ actions }) => actions?.length).map(({ id, actions }) => ({ id, does: doing(actions) }));
    if (kind === "board") return columns.flatMap(({ cards }, column) => cards.filter(({ actions }) => actions.length).map(({ id, actions }) => ({ id, column, does: doing(actions) })));
    if (kind !== "pages") return [];
    return [
      ...pages.map(({ channel, link }) => ({ id: `page ${channel}`, does: [{ title: "opens it", run: () => follow(link) }] })),
      { id: "new", does: [{ title: "makes a new page", run: () => { naming = { start: "", hint: "name of the page" }; } }] },
      ...[...new Set((page?.parts ?? []).flatMap(({ content }) => linksIn(content.text)))].map((name) => ({ id: `link ${name}`, does: [{ title: `goes to ${name}`, run: () => follow(name) }] })),
      ...(page?.tasks ?? []).map(({ id }) => ({ id: `task ${id}`, does: [{ title: "opens it", run: () => go(id) }] })),
    ];
  }

  const hasKeys = () => covers() || picking;
  const chosen = () => hasKeys() ? stops().find(({ id }) => id === at) ?? stops()[0] : undefined;

  /** The one that an arrow goes to, or nothing out of the columns, which only a board has. */
  function next(all, from, key) {
    const step = key === "up" || key === "left" ? -1 : 1;
    if (key === "up" || key === "down") {
      const same = all.filter(({ column }) => column === from.column);
      return same[(same.findIndex(({ id }) => id === from.id) + step + same.length) % same.length];
    }
    const columns = [...new Set(all.map(({ column }) => column))];
    const column = columns[columns.indexOf(from.column) + step];
    return column === undefined ? undefined : all.find((one) => one.column === column);
  }

  /** Does something of a stop: the first thing, or the one of a key. */
  function run(id, key) {
    const { does } = stops().find((one) => one.id === id) ?? { does: [] };
    picking = false;
    (key ? does.slice(1).find((one) => one.key === key) : does[0])?.run();
  }

  return {
    shown,
    covers,
    stops,
    chosen: () => chosen()?.id,
    open(path) {
      const view = app.views().find((one) => one.path === path);
      at = undefined;
      if (view?.kind === "pages") go(`#${view.channel}`);
      else Object.assign(state, { center: { path }, notice: "" });
    },
    /** Shows the messages of a page, or the page. */
    turn() { state.asMessages = state.asMessages === state.channel ? undefined : state.channel; },
    /** Which of the two is there, for a channel that is a page. */
    side: () => covers() || !keeper() ? undefined : state.asMessages === state.channel ? "messages" : "page",
    /** Gives the keys to what is on the page. */
    pick() { picking = !covers() && stops().length > 0; },
    leave() {
      const had = hasKeys();
      picking = false;
      state.center = undefined;
      return had;
    },
    run,
    /** @returns {boolean | undefined} nothing if the key is not for the center */
    press(key) {
      const from = chosen();
      if (!hasKeys()) return;
      const isArrow = ["up", "down", "left", "right"].includes(key);
      if (isArrow) {
        const to = from && next(stops(), from, key);
        if (!to && covers() && (key === "left" || key === "right")) return; // for the sidebars
        at = (to ?? from)?.id;
      } else if (from && (key === "enter" || from.does.slice(1).some((one) => one.key === key))) run(from.id, key === "enter" ? undefined : key);
      else if (covers() && (key === "#" || key === "@")) seek(key);
      else if (!covers() && key.length === 1 && key >= " ") {
        picking = false;
        return false;
      } else if (key.startsWith("ctrl+") || key < " ") return;
      return true;
    },
    /** What the keys do with the chosen one. */
    hint() {
      const [first, ...others] = chosen()?.does ?? [];
      return hasKeys() ? [first && `Enter ${first.title}`, ...others.map(({ key, title }) => `${key} ${title}`), "Escape goes back"].filter(Boolean).join(" · ") : undefined;
    },
    naming: () => naming,
    leaveName() { naming = undefined; },
    /** Without a name nothing happens, and with an error the field stays. */
    async giveName(text) {
      const mine = naming;
      if (!text.trim() || mine.sent) return;
      mine.sent = true;
      if (await create(text.trim())) naming = undefined;
      mine.sent = false;
      redraw();
    },
  };
}
