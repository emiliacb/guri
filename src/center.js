/**
 * What is in the center instead of a conversation: a view of a plugin that is a list or a board, or the page that a channel is. A list and a board
 * cover the conversation, and the input too. A page does the same until somebody writes it. The browser loads this file too.
 */
import { changesOf } from "./changes.js";
import { canEdit, saveText } from "./editing.js";
import { workOf } from "./jobs.js";
import { hint } from "./keys.js";
import { threadOf } from "./thread.js";
import { channelIn, readView, viewOf } from "./view.js";

const EMPTY = {
  list: "Nothing here yet. Ask an agent for it in any conversation.",
  board: "No agent has work yet. Ask one for something in any conversation, and here you see how it goes.",
  pages: "Nothing here yet. Write the page, or ask an agent to do it.",
};
const TABS = "tabs"; // the stop over the columns of a board
const TEXT = "text"; // the stop of what a page says
const SEARCH = "search"; // the stop that finds words in the pages
const LINK = /\[\[([^[\]\n]+)\]\]/g;
const CODE = /(?<!`)(`+)(?!`)[^]*?(?<!`)\1(?!`)/g;

/** The names of the pages that a text links to, but not in a code. */
export const linksIn = (text) => [...text.replace(CODE, " ").matchAll(LINK)].map(([, name]) => name.trim());

/**
 * @typedef {{ id: string | number, column?: number, message?: any, does: { title: string, name?: string, key?: string, run: () => void }[] }} Stop something to choose. Enter or a click does the first thing. `name` is what the mouse presses
 * @param {object} options
 * @param {any} options.app
 * @param {(path: string, action: any, stays: boolean) => void} options.act does an action of a view
 * @param {(path: string, input: object) => Promise<any>} options.edit
 * @param {(channel: number | string) => void} options.go
 * @param {(start: string) => void} options.seek
 * @param {(message: any) => void} options.change writes a message or a page again
 * @param {(agent: string, text: string) => void} options.tell opens the conversation with an agent, with a text to go on with
 * @param {(list: (text: string) => any[], how: { heading: string, hint: string }) => void} options.pickFrom
 * @param {(text: string) => void} options.copy
 * @param {any} options.changes what createChanges() has
 * @param {() => void} options.redraw
 */
export function createCenter({ app, changes, act, edit, go, seek, change, tell, pickFrom, copy, redraw }) {
  const { state } = app;
  let at; // the id of the chosen stop
  let picking = false; // whether the keys are in the page or in the messages, and not in the input
  let clicked = false; // a message was chosen with the mouse, and the keys are still for the input
  let naming; // the field for the name of a new page
  const unfolded = new Set(); // the changes that say what there was before

  const covers = () => Boolean(state.center);
  /** Whether what is written goes somewhere: to the conversation, or to the page that is being changed. */
  const hasInput = () => !covers() && (!keeper() || Boolean(state.editing));
  const keeper = () => viewOf(app.views().filter(({ kind }) => kind === "pages"), app.placeName(state.channel));

  /** The changes of something, of kind `log`. */
  function logShown(place) {
    const { log, error } = changes.of(place) ?? {};
    const now = place.now ?? app.messages(state.channel).find(({ id }) => id === place.message)?.content.text;
    const rows = changesOf(log ?? [], now).map((one) => ({ ...one, open: unfolded.has(one.id), restores: Boolean(unfolded.has(one.id) && place.restore && one.before) }));
    return { kind: "log", title: place.title, rows, note: error || (!log ? "…" : rows.length ? "" : "Nothing was changed yet."), failed: Boolean(error) };
  }

  function openLog(place) {
    unfolded.clear();
    at = undefined;
    changes.ask(place);
    Object.assign(state, { center: { log: place }, notice: "" });
  }

  /** What to draw, or nothing for a conversation. `note` is what to say when there is nothing else, or what `failed`. */
  function shown() {
    if (state.center?.log) return logShown(state.center.log);
    const path = state.center?.path ?? keeper()?.path;
    if (!path) return;
    const { kind = "list", title, items, columns = [], pages = [], page, loaded, error } = app.view(path, true);
    const row = app.views().find((one) => one.path === path);
    const { tabs } = workOf(app.places(), app.agents(), { only: state.only });
    const only = tabs.find(({ current }) => current)?.path;
    const isHere = kind !== "pages" || page?.channel === state.channel; // the page of another channel can be there until the one of this one comes
    const what = {
      list: () => ({ rows: [undefined, ...new Set(items.map(({ status }) => status).filter(Boolean))].flatMap((status) => [...(status ? [{ header: status }] : []), ...items.filter((one) => one.status === status).map((one) => ({ ...one, news: app.unseen(channelIn(one)) > 0 }))]) }),
      board: () => ({ tabs, columns: columns.map((column) => ({ ...column, cards: column.cards.filter(({ agent }) => !only || agent === only) })) }),
      pages: () => ({ pages, page: isHere ? { ...page, text: textOf(path, page), tasks: page.tasks.map((id) => app.places().find((one) => one.id === id)).filter((one) => one && one.task.state !== "done") } : undefined }),
    }[kind]();
    const isEmpty = { list: () => !items.length, board: () => what.columns.every(({ cards }) => !cards.length), pages: () => !what.page?.body.text }[kind]();
    return { path, kind, title: title || row?.title || "", ...what, note: error || (loaded && isHere ? isEmpty ? EMPTY[kind] : "" : "…"), failed: Boolean(error) };
  }

  /** The text of a page, as a message that anybody can change: what saves it is another path, and there is something to change before it is written. */
  function textOf(path, { channel, title, body: { text, images, from }, changed }) {
    const input = { channel: channel ?? undefined };
    return {
      id: `page ${channel}`, channel, title, author: changed?.by ?? state.person, content: { text, images, quiet: true }, edited: { versions: from, author: changed?.by },
      save: (now, over) => app.call(`${path.replace("GET", "PATCH")}/pages`, { ...input, text: now, from: over }),
      last: async () => textOf(path, readView(await app.call(path, input)).page),
    };
  }

  /** The agents are asked in their own conversation, so what they answer is not in the page. */
  function askAgent({ link }) {
    const bots = shown().page.agents;
    const ask = (name) => tell(name, `In the page [[${link}]] of ${shown().title}, `);
    if (bots.length < 2) return ask(bots[0]);
    pickFrom((text) => bots.filter((name) => name.includes(text.trim().replace("@", "").toLowerCase())).map((name) => ({ title: `@${name}`, help: "", run: () => ask(name) })), { heading: "Ask an agent", hint: "which agent" });
  }

  /** A page that is not there is created. */
  function follow(name) {
    at = undefined;
    const page = shown().pages.find(({ link }) => link === name.toLowerCase());
    if (page) return go(page.channel ?? `#${keeper().channel}`);
    create(name);
  }

  /** Finds the pages that have some words, while they are written. */
  function search() {
    const path = `${shown().path}/search`;
    let asked = "";
    let found; // nothing until the first answer
    pickFrom((text) => {
      const q = text.trim();
      if (q !== asked) {
        asked = q;
        app.call(path, { q }).then((pages) => { if (q === asked) found = pages; }, ({ message }) => { if (q === asked) state.notice = message; }).finally(redraw);
      }
      if (q && found && !found.length) return [{ title: "No page has that", help: "", header: true }];
      return (found ?? []).map(({ title, text: help, link }) => ({ id: link, title, help, run: () => follow(link) }));
    }, { heading: "Search the pages", hint: "words in the pages" });
  }

  /** What a page said before is its text again, as one more change of it. */
  const restore = (page, text) => saveText(app, page, text, page.edited.versions).then((theirs) => {
    if (theirs) state.notice = `${theirs.edited.author} changed it before you. Look at the page, and open its changes again`;
    state.center = undefined;
  }, ({ message }) => { state.notice = message; }).finally(redraw);

  /** Opens the field for the name of a new page, which can be `inside` another one, or for another name of the one that it `renames`. */
  function ask(options) { naming = { start: "", hint: "name of the page", ...options }; }

  /** Makes a page and opens it. Nothing if it went wrong, which edit() says. */
  async function create(name, inside) {
    const output = await edit(`${shown().path.replace("GET", "POST")}/pages`, { name, inside });
    if (output) go(output.join);
    return output;
  }

  /** @returns {Stop} */
  const stopOf = (message) => ({ id: `message ${message.id}`, message, does: [
    ...(canEdit(message) ? [{ title: "changes it", name: "Edit", key: "e", run: () => change(message) }] : []),
    { title: "copies it", name: "Copy", key: "c", run: () => copy(message.content.text) },
    ...(message.edited ? [{ title: "shows its changes", name: "Changes", key: "h", run: () => openLog({ path: "GET /messages/:id/log", input: { id: message.id }, message: message.id, title: `Changes of what ${message.author} wrote` }) }] : []),
  ] });

  /** What there is to choose, in its order. @returns {Stop[]} */
  function stops() {
    const { path, kind, rows, columns, pages, page } = shown() ?? {};
    const doing = (actions) => actions.map(({ title, key }, i) => ({ title, key, run: () => act(path, actions[i], i > 0) }));
    if (kind === "log") {
      return rows.map(({ id, open, versions, before, restores }) => ({ id, does: [
        ...(versions.length ? [{ title: open ? "hides what it had" : "shows what it had before", run: () => { if (!unfolded.delete(id)) unfolded.add(id); } }] : []),
        ...(restores ? [{ title: "restores what it said before", key: "r", run: () => state.center.log.restore(before) }] : []),
      ] }));
    }
    if (kind === "list") return rows.filter(({ actions }) => actions?.length).map(({ id, actions }) => ({ id, does: doing(actions) }));
    if (kind === "board") return [{ id: TABS, does: [] }, ...columns.flatMap(({ cards }, column) => cards.filter(({ actions }) => actions.length).map(({ id, actions }) => ({ id, column, does: doing(actions) })))];
    if (!kind) return state.channel === null ? [] : threadOf(app.messages(state.channel), false).flatMap(({ message }) => message?.content.text && !message.content.child ? [stopOf(message)] : []);
    return [
      { id: SEARCH, does: [{ title: "searches the pages", run: search }] },
      ...pages.map(({ channel, link }) => ({ id: `page ${channel}`, channel, does: [{ title: "opens it", run: () => follow(link) }] })),
      { id: "new", does: [{ title: "makes a new page", run: () => ask() }] },
      ...(page?.outline ?? []).map((_, i) => ({ id: `heading ${i}`, does: [{ title: "goes to it", run: () => { at = `heading ${i}`; } }] })),
      ...(page ? [
        { id: TEXT, message: page.text, does: [
          { title: page.body.text ? "changes the page" : "writes the page", key: "e", run: () => change(page.text) },
          ...(page.agents.length ? [{ title: "asks an agent", key: "a", run: () => askAgent(pages.find(({ channel }) => channel === page.channel)) }] : []),
          ...(page.body.text ? [{ title: "copies it", key: "c", run: () => copy(page.body.text) }] : []),
          ...(page.body.edited ? [{ title: "shows its changes", key: "h", run: () => openLog({ path: "GET /messages/:id/log", input: { id: page.body.id }, now: page.body.text, title: `Changes of ${page.title}`, restore: (text) => restore(page.text, text) }) }] : []),
        ] },
        ...[...new Set(linksIn(page.body.text))].map((name) => ({ id: `link ${name}`, does: [{ title: `goes to ${name}`, run: () => follow(name) }] })),
        ...page.lists.flatMap(({ rows: links }, list) => links.map(({ title, link }, i) => ({ id: `row ${list} ${i}`, does: [{ title: `goes to ${title}`, run: () => follow(link) }] }))),
      ] : []),
      ...(page?.tasks ?? []).map(({ id }) => ({ id: `task ${id}`, does: [{ title: "opens it", run: () => go(id) }] })),
    ];
  }

  const hasKeys = () => !hasInput() || picking;
  /** Without one chosen, a conversation starts at its last message, and a page at its text. */
  function chosen() {
    if (!hasKeys() && !clicked) return;
    const all = stops();
    return all.find(({ id }) => id === at) ?? (shown() ? all.find(({ id }) => id === TEXT) ?? all.find(({ id }) => id !== TABS) ?? all[0] : all.at(-1));
  }

  /** The one that an arrow goes to, or nothing out of the columns, which only a board has. On its tabs it goes to the board of another agent. */
  function next(all, from, key) {
    const step = key === "up" || key === "left" ? -1 : 1;
    if (key === "up" || key === "down") {
      const above = from.id === TABS ? all[1]?.column : from.column;
      const same = all.filter(({ id, column }) => id === TABS || column === above);
      return same[(same.findIndex(({ id }) => id === from.id) + step + same.length) % same.length];
    }
    if (from.id === TABS) {
      const { tabs } = shown();
      const tab = tabs[tabs.findIndex(({ current }) => current) + step];
      if (tab) state.only = tab.path;
      return from;
    }
    const columns = [...new Set(all.filter(({ id }) => id !== TABS).map(({ column }) => column))];
    const column = columns[columns.indexOf(from.column) + step];
    return column === undefined ? undefined : all.find((one) => one.column === column);
  }

  /** Leaves the keys for the input. */
  function rest() { picking = clicked = false; }

  /** Does something of a stop: the first thing, or the one of a key. */
  function run(id, key) {
    const { does } = stops().find((one) => one.id === id) ?? { does: [] };
    rest();
    (key ? does.find((one) => one.key === key) : does[0])?.run();
  }

  return {
    shown,
    covers,
    hasInput,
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
      picking = hasInput() && stops().length > 0;
    },
    /** A click on a message, to see what can be done with it. */
    choose(id) {
      at = id;
      picking = false;
      clicked = stops().some((one) => one.id === id);
    },
    rest,
    leave() {
      const had = hasKeys() || clicked;
      rest();
      at = state.center = undefined;
      return had;
    },
    run,
    /** @returns {boolean | undefined} nothing if the key is not for the center */
    press(key) {
      if (!hasKeys()) return void rest();
      const from = chosen();
      const isArrow = ["up", "down", "left", "right"].includes(key);
      if (isArrow) {
        const to = from && next(stops(), from, key);
        if (!to && !hasInput() && (key === "left" || key === "right")) return; // for the sidebars
        at = (to ?? from)?.id;
      } else if (from && (key === "enter" || from.does.some((one) => one.key === key))) run(from.id, key === "enter" ? undefined : key);
      else if (!hasInput() && (key === "#" || key === "@")) seek(key);
      else if (key === "/" && stops()[0]?.id === SEARCH) run(SEARCH);
      else if (hasInput() && key.length === 1 && key >= " ") {
        rest();
        return false;
      } else if (key.startsWith("ctrl+") || key < " ") return;
      return true;
    },
    /** What can be done with the chosen one, or nothing if the keys are for the input. The mouse presses each one. */
    ways() {
      const { id, does = [] } = chosen() ?? {};
      if (clicked) return does.map(({ name, key }) => ({ text: name, run: () => run(id, key) }));
      const goes = id === TABS ? [hint("left right", "change the agent"), hint("down", "goes in")] : [];
      return hasKeys() ? [...goes, ...does.map(({ key, title }, i) => i ? { text: `${key} ${title}`, key } : hint("enter", title)), ...(hasInput() || covers() || at !== undefined ? [hint("escape", "goes back")] : [])] : undefined;
    },
    ask,
    naming: () => naming,
    leaveName() { naming = undefined; },
    /** Without a name nothing happens, and with an error the field stays. */
    async giveName(text) {
      const mine = naming;
      const name = text.trim();
      if (!name || mine.sent) return;
      mine.sent = true;
      const isSame = name.toLowerCase() === mine.start.toLowerCase();
      const done = isSame || (mine.renames ? await edit("PATCH /channels/:channel", { channel: mine.renames, name: name.toLowerCase() }) : await create(name, mine.inside));
      if (done && naming === mine) naming = undefined;
      mine.sent = false;
      redraw();
    },
  };
}
