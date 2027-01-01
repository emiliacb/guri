/**
 * What is in the center instead of a conversation: a view of a plugin that is a list or a board, or the page that a channel is. A list and a board
 * cover the conversation, and the input too. A page does the same until somebody writes it. The browser loads this file too.
 */
import { canDelete, canEdit, canKeep, saveText } from "./editing.js";
import { rowIn } from "./favorites.js";
import { createFiltering } from "./filtering.js";
import { handWith, placeOf, seenOf, sorted } from "./filters.js";
import { isOver } from "./jobs.js";
import { ACROSS, STEP, hints, hintsOfActions } from "./keys.js";
import { createInto } from "./into.js";
import { createLog } from "./log.js";
import { codesOf, copiedCode, parseMarkdown } from "./markdown.js";
import { isMissing, linkOf, linksIn, outlineOf, pagesOf, pagesPath, pathsOf, placeIn } from "./links.js";
import { aboutOf, textOf } from "./page-text.js";
import { CHOOSE, EMPTY, placesOf } from "./none-open.js";
import { profileOf } from "./profile.js";
import { nameOf } from "./named.js";
import { REFUSES, offerOf, threadOf } from "./thread.js";
import { actionsOf, byId, capital, channelIn, givenBy, line, nested, pageOf, viewOf } from "./view.js";
import { shownName, withNames } from "./who.js";

const HIDDEN = "No chat fits these filters.";
const BAR = "bar"; // the column of the stops over a board, whose cards have the number of theirs
const PANEL = -1; // the one of its filters
const FILTERS = "filters";
const TEXT = "text"; // the stop of what a page says
export const ADDS = "adds"; // the one of what a list makes, which is over it

/** How the text of a page is seen: as it is written, with its marks only where the cursor is, or as it is read. */
export const MODES = [{ name: "source", title: "Source" }, { name: "live", title: "Live preview" }, { name: "preview", title: "Preview" }];

/**
 * @typedef {{ id: string | number, column?: number | "bar", message?: any, does: { title: string, name?: string, key?: string, run: () => void }[] }} Stop something to choose. Enter or a click does the first thing. `name` is what the mouse presses
 * @param {object} options
 * @param {any} options.app
 * @param {(path: string, action: any, stays: boolean) => void} options.act does an action of a view
 * @param {(asked: { title: string, fields: any[], save: (values: object) => Promise<string | void> }) => void} [options.form] asks for the fields of an action. Without it they are asked one after the other in the small field
 * @param {(path: string, input: object) => Promise<any>} options.edit
 * @param {(channel: number | string) => void} options.go
 * @param {(start: string) => void} options.seek
 * @param {(message: any) => void} options.change writes a message or a page again
 * @param {(message: any, thread?: boolean) => void} options.quote answers a message, there or in a thread
 * @param {(id: number) => void} options.takeOut removes a message that waits
 * @param {(quoted: { id: number, channel?: number }) => void} options.find goes to the message that another one quotes
 * @param {(text: string) => void} options.copy
 * @param {any} options.changes what createChanges() has
 * @param {any[]} [options.modes] the ones of MODES that the screen has
 * @param {() => boolean} [options.listsTitles] shows or hides the titles of a page, and says whether the keys go to their list. Without it they are no stop
 * @param {boolean} [options.showsHalf] whether a page has on the screen what is half written in it, and not what is saved
 * @param {boolean} [options.picksCodes] whether each code of a message or a page is chosen apart, to copy it, as `code <message or page> <number>`
 * @param {(path: string) => string} [options.readPicture] for createNavigation()
 * @param {(section?: string) => void} [options.openSettings] for createNavigation()
 * @param {(favorite: string) => import("./options.js").Option} options.favorite what puts a row in the favorites, or takes it out
 * @param {() => { id: string, title: string, isBeside: boolean } | undefined} options.column what createSidebars() says of the navigation of what is here
 * @param {() => void} [options.askPage] opens the field for the name of a new page
 * @param {() => void} options.redraw
 */
export function createCenter({ app, column, favorite, askPage, changes, act, form, edit, go, seek, change, quote, takeOut, find, copy, redraw, modes = MODES, showsHalf = false, pointed = false, picksCodes = false, listsTitles, readPicture, openSettings }) {
  const { state } = app;
  let at; // the id of the chosen stop
  let by; // what chose it: the "keys", which are in the page or in the messages and not in the input, or the "mouse", and then they are still for the input
  let went; // the title that was gone to, until the arrows move again
  let marked; // where the arrows chose, when it is not the conversation and the screen is `pointed` at with a mouse: there nothing is chosen until they do
  let naming; // the field of what an action asks
  let held; // the `id` of the card that the arrows move, the column `to` where they took it, and the place `at` there if they chose one
  let moving; // the same for one that was left there, until the board says it. With `was`, the columns from before
  let found = 0; // how many times a message was looked for
  let wanted; // the heading of a link that was followed, until its page is there
  const filtering = createFiltering({ app, edit, redraw });
  const into = createInto({ app, edit, redraw, rows: () => shown()?.rows ?? [], path: () => state.center.path });
  const log = createLog({ changes, choose: (id) => { at = id; }, called: (name, since) => shownName(app, name, since) });

  const covers = () => Boolean(state.center);
  /** Whether what is written goes somewhere: to the conversation, or to the page that is being changed. */
  const hasInput = () => !covers() && (!keeper() || Boolean(state.editing));
  const hasKeys = () => !hasInput() || by === "keys";
  const keeper = () => viewOf(app.views().filter(({ kind }) => kind === "pages"), app.placeName(state.channel));

  /** The one that was chosen for this page, or the one in which the person opens them. */
  function modeOf({ channel, mode, archived }) {
    const name = archived ? "preview" : state.mode?.channel === channel ? state.mode.name : mode;
    return modes.some((one) => one.name === name) ? name : modes.at(-1).name;
  }

  /** Where Edit takes: the way that the person chose to open pages, or else Live preview if the screen has it. */
  const writesOf = ({ mode }) => mode !== "source" && modes.some(({ name }) => name === "live") ? "live" : "source";

  let isStale = (_message) => false; // whether the field has a text from before the one that is saved

  /** Only what is on the screen is verified, and only what is saved can be. */
  const canVerify = (message) => Boolean(message.content.text) && !state.half?.[message.id] && !(showsHalf && isStale(message));

  function show(name) { state.mode = { channel: shown().page.channel, name }; }

  /** The row of a view that is open with its conversation, while that one is on the screen. */
  function beside() {
    const open = state.beside;
    if (!open || state.center || open.channel !== state.channel) return;
    const row = byId(app.view(open.path, true).items, open.id);
    return row?.beside && { path: open.path, title: row.title, ...row.beside, hides: app.hides(open.channel) };
  }

  function openBeside(path, { id, beside: { channel, only } }) {
    go(channel);
    state.beside = { path, id, channel, after: app.last() };
    // Its first run can be older than the last messages of the channel.
    app.reach(channel, only[0][0]).catch(({ message }) => { state.notice = message; });
  }

  /** The fields of an action, one after the other in the small field. */
  function askEach([field, ...rest], save, row, given = {}) {
    const [long, { choices }] = [field.kind === "long", field];
    naming = { start: choices ? choices.find(({ value }) => value === field.value)?.title ?? "" : long ? String(field.value ?? "") : line(field.value), long, hint: field.title, row, time: field.time !== undefined, choices, chosen: choices?.findIndex(({ value }) => value === field.value), turn: 0, save: async (text) => {
      if (choices && !choices[naming.chosen]) return void (state.notice = "Choose one of the list");
      given[field.name] = choices ? choices[naming.chosen].value : text;
      if (rest.length) return void askEach(rest, save, row, given);
      const wrong = await save(given);
      if (wrong) state.notice = wrong;
      return true;
    } };
  }

  /** What is written in the field of something that is chosen, or a `step` in its choices. */
  function chooseIn(text, step) {
    const { choices, chosen, turn } = naming;
    if (!step) {
      const typed = nameOf(text);
      const exact = choices.findIndex(({ title }) => nameOf(title) === typed);
      naming.chosen = exact < 0 ? choices.findIndex(({ title, help }) => nameOf(title).startsWith(typed) || title.startsWith("@") && nameOf(help).startsWith(typed)) : exact;
    } else {
      const next = (Math.max(chosen, 0) + step + choices.length) % choices.length;
      Object.assign(naming, { chosen: next, start: choices[next].title, turn: turn + 1 });
    }
  }

  /** Does an action of a view, after asking for its fields. */
  function perform(path, action, stays = true, row = undefined) {
    if (!action.fields) return act(path, action, stays);
    const save = (values) => app.call(action.path, givenBy(action, values)).then(() => {
      if (row !== undefined && row !== ADDS && action.fields[0].value === undefined) state.unfolded[`${path} ${row}`] = { open: true, channel: state.channel };
      return app.refresh(path);
    }, ({ message }) => message);
    if (form) return void form({ title: action.title, fields: action.fields, save });
    askEach(action.fields, save, row);
  }

  function openLog(place) {
    log.clear();
    at = marked = undefined;
    changes.ask(place);
    Object.assign(state, { center: { log: place }, notice: "" });
  }

  /** Who somebody is, in the place of the conversation. Nothing for a name that nobody has, like the one of guri. */
  function openProfile(name) {
    if (!app.agents().some((one) => one.name === name)) return;
    at = by = marked = undefined;
    Object.assign(state, { center: { profile: name }, notice: "" });
  }

  /** @param {string | number} of the name of somebody, or the id of a channel @param {string} [data] the bytes of an image, in base64. Without them it is the little animal or the icon again */
  const setPicture = (of, data = "-") => app.call(...typeof of === "number" ? ["PATCH /channels/:channel", { channel: of, picture: data }] : ["PATCH /agents/:name", { name: of, picture: data }]).then(() => true, ({ message }) => { state.notice = message; }).finally(redraw);

  /** Asks for the path of a file, where nothing else can choose one. */
  function askPicture(name) {
    naming = { start: "", hint: "Path of an image", save: async (path) => {
      try { return await setPicture(name, readPicture(path)); } catch ({ message }) { state.notice = message; }
    } };
  }

  const timeOf = ({ last, since }) => last ?? since;

  /** The columns, with the card that goes to another one already there. */
  function placed(columns) {
    if (moving?.was && moving.was !== columns) moving = undefined;
    const { id, to } = held ?? moving ?? {};
    const from = columns.findIndex(({ cards }) => byId(cards, id));
    if (from < 0) return columns;
    const card = { ...byId(columns[from].cards, id), held: Boolean(held) };
    if (from === to) return columns.with(to, { ...columns[to], cards: columns[to].cards.map((one) => one.id === id ? card : one) });
    const older = columns[to].cards.findIndex((one) => timeOf(one) < timeOf(card));
    return columns.with(from, { ...columns[from], cards: columns[from].cards.filter((one) => one.id !== id) })
      .with(to, { ...columns[to], cards: columns[to].cards.toSpliced(older < 0 ? columns[to].cards.length : older, 0, card) });
  }

  /** All the cards of a board in their order, and the ones that its filters leave, with the held one in its place. */
  function boardOf({ columns, filters }) {
    const chosen = filters && filtering.read(filters);
    const all = placed(columns).map((column) => ({ ...column, cards: (chosen ? sorted(column.cards, chosen) : column.cards).map((card) => ({ ...card, text: withNames(app, card.text), note: withNames(app, card.note) })) }));
    const seen = chosen ? all.map((column) => ({ ...column, cards: seenOf(column.cards, chosen) })) : all;
    const card = held?.at !== undefined && byId(seen[held.to].cards, held.id);
    return { all, seen: card ? seen.with(held.to, { ...seen[held.to], cards: seen[held.to].cards.filter((one) => one !== card).toSpliced(held.at, 0, card) }) : seen };
  }

  /** Whether a card can be left at a place of a column. In another column that is only if the order is by hand. */
  function takesPlace(id, to) {
    const { columns, filters } = shown();
    const isThere = held?.id === id ? held.from === to : byId(columns[to].cards, id); // a held one is drawn where it would go
    return Boolean(filters && (filters.sort === "hand" || isThere));
  }

  /** Orders a card by hand, from what is seen. */
  function order(id, to, at) {
    const { all, seen } = boardOf(app.view(state.center.path));
    const { cards } = seen[to];
    if (at !== placeOf(cards, id)) filtering.change({ sort: "hand", hand: handWith(all.map((column) => column.cards), cards.filter((one) => one.id !== id), id, at) });
  }

  /** Leaves a card in a column, by its number, and `at` a place of it if there is one. It goes back if the gateway does not take it. */
  async function move(id, to, at) {
    held = undefined;
    const { path } = state.center;
    if (at !== undefined) order(id, to, at);
    const { columns } = app.view(path);
    const { drop, cards } = columns[to];
    if (!drop || byId(cards, id)) return redraw();
    const mine = moving = { id, to };
    redraw();
    const moved = await edit(drop.path, { ...drop.input, [drop.as]: id });
    if (moved) app.refresh(path);
    if (moving === mine) moving = moved && { ...mine, was: app.view(path).columns };
    redraw();
  }

  /** Shows a row of a list: its conversation, or what it has inside. */
  function openRow(path, row) {
    at = marked = undefined;
    if (row.beside) openBeside(path, row);
    else Object.assign(state, { center: { path, inside: row.id }, showsColumn: false, notice: "" });
  }

  /** What each kind of view has, and how many things there are in it. */
  const READ = {
    list({ items: all, path, about = "" }) {
      const inside = byId(all, state.center?.inside);
      const { isBeside, isPlace } = column() ?? {};
      const isInColumn = (one) => isBeside && isPlace(one);
      const items = nested(into.placed(all), inside?.id).filter((one) => !isInColumn(one));
      const rows = [...new Set([undefined, ...items.map(({ status }) => status)])].flatMap((header) => [...(header ? [{ header }] : []), ...items.filter(({ status }) => status === header)]);
      const adds = actionsOf(app.views().find((one) => one.path === path)?.adds);
      return [{ ...(inside && { title: inside.title }), rows: into.marked(rows).map((one) => one.header ? one : { ...one, news: app.unseen(channelIn(one)) > 0, notifies: app.notifies(channelIn(one)) }), about: inside ? "" : about, adds: inside ? [] : adds }, inside || !all.some(isInColumn) ? rows.length : all.length, rows.length ? "" : CHOOSE];
    },
    board(view) {
      const { all, seen } = boardOf(view);
      const [cards, { length }] = [all, seen].map((columns) => columns.flatMap((column) => column.cards));
      return [{ columns: seen, filters: view.filters && filtering.shown(cards, length), isKnown: !view.asked && !view.stale }, cards.length, length ? "" : HIDDEN];
    },
    pages({ path, pages, page }) {
      if (page?.channel !== state.channel) return [{ pages, page: undefined }]; // the one of another channel can be there until this one comes
      const chats = page.chats.map((id) => byId(app.places(), id)).filter((one) => one && !isOver(one.progress));
      const text = textOf(app, path, page);
      const half = state.half?.[text.id];
      const outline = outlineOf(half?.written ?? text.content.text);
      return [{ pages, page: { ...page, ...(half && !showsHalf && { body: { ...page.body, text: half.written } }), about: aboutOf(app, page), isUnsaved: Boolean(half), mode: modeOf(page), writes: writesOf(page), text, outline, chats } }, page.body.text.length];
    },
  };

  /** What to draw, or nothing for a conversation. `note` is what to say when there is nothing else, or what `failed`. */
  const shown = () => app.part("the center", read, ({ message }) => ({ path: state.center?.path ?? keeper()?.path, kind: "list", title: "", rows: [], about: "", adds: [], note: `Something broke here: ${message}`, failed: true }));
  function read() {
    if (state.center?.log) return log.shown(state.center.log, state.center.log.now ?? byId(app.messages(state.channel), state.center.log.message)?.content.text);
    if (state.center?.profile) return profileOf(app, state.center.profile);
    const path = state.center?.path ?? keeper()?.path;
    if (!path) return;
    const [open, own] = [column(), app.views().find((one) => one.path === path)];
    if (state.center?.path && !open && !own) { // a plugin that was taken away, or a list that is no longer a link
      state.center = undefined;
      return read();
    }
    if (state.center?.path && open?.list) return placesOf(path, open);
    const { kind = "list", title, loaded, error, ...view } = app.view(path, true);
    if (state.center?.path && own?.kind === "pages") return placesOf(path, open ?? { ...own, isBeside: true }, { pages: [], start: [], ...view, loaded, error, canAdd: app.can("member") });
    const [what, count, hidden = ""] = READ[kind]({ ...view, path });
    const note = !loaded || count === undefined ? "…" : count ? hidden : state.center?.inside === undefined ? EMPTY[kind] : EMPTY.pages;
    return { path, kind, title: title || own?.title || "", ...what, note: error || note, failed: Boolean(error) };
  }

  /** To what is between [[ and ]], from a page or from a message. A page that is not there is created. */
  function follow(link) {
    const { name, heading } = linkOf(link);
    const { pages = pagesOf(app), page: open } = shown() ?? {};
    const page = name ? pages && pageOf(pages, name) : open ?? pages?.find(({ channel }) => channel === state.channel);
    at = undefined;
    if (!page) return isMissing(pages, { name }) && create(name);
    wanted = heading ? { channel: page.channel, heading } : undefined;
    go(page.channel);
  }

  /** The heading of the link that was followed, when its page is there. First nothing is, so one that was already asked for is asked for again. */
  function reach() {
    const { page } = shown() ?? {};
    if (!wanted || !page || page.channel !== wanted.channel) return;
    if (!wanted.isNext) {
      wanted.isNext = true;
      queueMicrotask(redraw);
      return;
    }
    const place = placeIn(page.body.text, wanted.heading);
    wanted = undefined;
    if (place) [at, went, marked] = [place, place, undefined];
  }

  /** To a page by its id, when its name can be the one of another. */
  function open(channel) {
    at = undefined;
    go(channel);
  }

  /** What a page said before is its text again, as one more change of it. */
  const restore = (page, text) => saveText(app, page, text, page.edited.versions).then((theirs) => {
    if (theirs) state.notice = `${shownName(app, theirs.edited.author)} changed it before you. Look at the page, and open its changes again`;
    state.center = undefined;
  }, ({ message }) => { state.notice = message; }).finally(redraw);

  /** Makes a page and opens it. Nothing if it went wrong, which edit() says. */
  async function create(name, inside) {
    const output = await edit(pathsOf(app).create, { name, inside });
    if (output) go(output.join);
    redraw(); // a page that was already there sends nothing, so nothing else draws it
    return output;
  }

  const saveSticker = (message) => app.call("POST /stickers", { message }).then(({ name }) => `:${name}: is one of your stickers now`, (error) => error.message).then((text) => { state.notice = text; }).finally(redraw);

  const linksOf = ({ content }) => content.child || !pagesPath(app) ? [] : linksIn(content.text ?? "");

  /** The yes is only in the settings, which show all that the plugin can do. */
  const answersTo = (name) => [
    { title: "shows what the plugin can do, to use it", name: "Look at it", image: "plug", key: "a", run: () => openSettings("plugins") },
    { title: "refuses the plugin", name: "Refuse", image: "x", key: "d", run: () => act(undefined, { title: "refuse", confirm: REFUSES, path: "DELETE /drafts/:name", input: { name } }) },
  ];

  /** @returns {Stop} */
  const stopOf = (message) => ({ id: `message ${message.id}`, message, does: [
    canEdit(message) && { title: "changes it", name: "Edit", image: "edit", key: "e", run: () => change(message) },
    message.waiting && message.author === state.person && { title: "removes it", name: "Remove", image: "trash", key: "r", run: () => takeOut(message.id) },
    canKeep(app, message) && { title: "saves the sticker", name: "Save", image: "plus", key: "s", run: () => saveSticker(message.id) },
    { title: "copies it", name: "Copy", image: "copy", key: "c", run: () => copy(message.content.text) },
    { title: "quotes it", name: "Quote", image: "reply", key: "q", run: () => quote(message) },
    (message.thread || app.can("member")) && { title: message.thread ? "opens its thread" : "opens a thread", name: "Thread", image: "message", key: "t", run: () => message.thread ? go(message.thread.id) : quote(message, true) },
    ...(offerOf(message)?.acts ? message.content.draft ? answersTo(message.content.draft) : [["adds its task", "Add", "plus", "a", true], ["dismisses its task", "Dismiss", "x", "d", false]].map(([title, name, image, key, accept]) => ({ title, name, image, key, run: () => edit("PUT /messages/:id/offer", { id: message.id, accept, to: message.content.offer.to, goal: message.content.offer.goal }) })) : []),
    offerOf(message)?.file && { title: "takes what is attached", name: offerOf(message).file, image: message.content.attached.does === "open" ? "arrow-right" : "arrow-down", key: "o", run: () => perform(undefined, { path: message.content.attached.path, input: { id: message.id }, [message.content.attached.does]: true }) },
    offerOf(message)?.channel && { title: "goes to its task", key: "o", run: () => go(offerOf(message).channel) },
    openSettings && offerOf(message)?.settings && { title: "opens the settings that solve it", key: "o", run: () => openSettings(offerOf(message).settings) },
    message.content.quote?.channel && { title: "goes to the one that it quotes", key: "g", run: () => find(message.content.quote) },
    !(message.content.system && !message.person) && { title: "shows who wrote it", key: "p", run: () => openProfile(message.author) },
    ...linksOf(message).slice(0, 1).map(({ to }) => ({ title: `goes to ${to}`, key: "l", run: () => follow(to) })),
    message.edited && { title: "shows its changes", name: "Changes", image: "clock", key: "h", run: () => openLog({ path: "GET /messages/:id/log", input: { id: message.id }, message: message.id, title: `Changes of what ${message.called} wrote` }) },
    !message.waiting && canDelete(app, message) && { title: "deletes it", name: "Delete", image: "trash", key: "x", run: () => act(undefined, { title: "delete", confirm: "This message goes away for everybody, and it cannot be undone", path: "DELETE /messages/:id", input: { id: message.id } }) },
  ].filter(Boolean) });
  const stop = (id, title, run, more) => ({ id, ...more, does: [{ title, run }] });
  const codeStops = (text, of) => picksCodes ? codesOf(parseMarkdown(text)).map((code, i) => ({ id: `code ${of} ${i}`, does: [{ title: "copies it", name: "Copy", key: "c", run: () => copy(copiedCode(code.text)) }] })) : [];
  const stopsOf = (rows, path, column) => rows.filter(({ actions }) => actions?.length).map((row) => ({
    id: row.id, column, does: row.actions.map((action, i) => ({ title: action.title, key: action.key, run() {
      if (action.folds || (!i && row.beside)) openRow(path, row);
      else perform(path, action, i > 0, row.id);
    } })),
  }));

  const stopsOfLists = (lists) => lists.flatMap(({ rows }, list) => rows.map(({ title: name, link, channel }, i) => stop(`row ${list} ${i}`, `goes to ${name}`, () => channel ? open(channel) : follow(link))));

  /** What there is to choose in the page that is open. */
  const stopsIn = ({ channel, title, text, body, mode, outline, chats, lists, archived }, path) => [
    ...(archived ? [stop("restore", "brings it back", () => edit("PATCH /channels/:channel", { channel: archived, status: "" }))] : []),
    ...(listsTitles && outline.length ? [stop("outline", "shows or hides the titles", () => { if (listsTitles()) [at, by] = ["heading 0", "keys"]; })] : []),
    ...outline.map((_, i) => stop(`heading ${i}`, "goes to it", () => { at = went = `heading ${i}`; marked = undefined; })),
    { id: TEXT, message: text, does: [
      !archived && { title: "edits", key: "e", run: () => change(text) },
      ((next) => ({ title: `shows its ${next.title}`, key: "m", run: () => show(next.name) }))(modes[(modes.findIndex(({ name }) => name === mode) + 1) % modes.length]),
      body.text && { title: "copies it", key: "c", run: () => copy(body.text) },
      canVerify(text) && { title: "verifies it", key: "v", run: () => edit(pathsOf(app, path).verify, { channel, from: body.from }) },
      body.edited && { title: "shows its changes", key: "h", run: () => openLog({ path: "GET /messages/:id/log", input: { id: body.id }, now: text.content.text, title: `Changes of ${title}`, restore: archived ? undefined : (before) => restore(text, before) }) },
    ].filter(Boolean) },
    ...(mode === "source" ? [] : codeStops(body.text, "page")),
    ...[...new Set(linksIn(body.text).map(({ to }) => to))].map((to) => stop(`link ${to}`, `goes to ${to}`, () => follow(to))),
    ...chats.map(({ id }) => stop(`chat ${id}`, "opens it", () => go(id))),
    ...stopsOfLists(lists),
  ];

  const stopsOfFilters = ({ open, on, groups }) => [
    { id: FILTERS, column: BAR, does: [{ title: open ? "closes the filters" : "opens the filters", run: () => filtering.toggle() }] },
    ...(on ? [{ id: "clear", column: BAR, does: [{ title: "clears them", run() { at = FILTERS; filtering.clear(); } }] }] : []),
    ...groups.flatMap(({ many, rows }) => rows.map(({ id, checked, run: choose }) => ({ id, column: PANEL, does: [{ title: many && checked ? "takes it out" : "chooses it", run: choose }] }))),
  ];

  /** What there is to choose in each kind of view, in its order. */
  const STOPS = {
    profile: ({ name, does, doing }) => [
      ...(readPicture ? does.map(({ id }) => stop(id, id === "picture" ? "asks for an image" : "uses it", () => id === "picture" ? askPicture(name) : setPicture(name))) : []),
      ...doing.map(({ id }) => stop(`chat ${id}`, "opens it", () => go(id))),
    ],
    log: (view) => log.stops(view, state.center.log.restore),
    list: ({ rows, adds, path }) => [...(adds.length ? [{ id: ADDS, does: adds.map((action) => ({ title: action.title, key: action.key, run: () => perform(path, action, true, ADDS) })) }] : []), ...stopsOf(rows, path)],
    board: ({ columns, filters, path }) => [...(filters ? stopsOfFilters(filters) : []), ...columns.flatMap(({ cards }, column) => stopsOf(cards, path, column))],
    pages: ({ page, path }) => page ? stopsIn(page, path) : [],
    places: ({ adds, start = [] }) => [...adds.map(({ title, key }) => ({ id: ADDS, does: [{ title, key, run: () => askPage() }] })), ...stopsOfLists(start)],
  };

  /** Whether the way to the places around this one is to go back to them. */
  const goesBack = () => Boolean(state.center?.inside !== undefined || (!state.center && column() && !column().isBeside));

  /** @returns {Stop[]} */
  function stops() {
    const view = shown();
    if (view) return STOPS[view.kind](view);
    const all = state.channel === null ? [] : threadOf(app.messages(state.channel), false);
    const open = beside();
    return [
      ...(open ? [{ id: "beside", does: open.actions.map((action) => ({ title: action.title, key: action.key, run: () => perform(open.path, action) })) }] : []),
      ...(open?.hides ? [stop("whole", "shows the whole channel", () => { state.beside = undefined; })] : []),
      ...all.filter(({ message }) => message?.content.text && !message.content.child).flatMap(({ message }) => [...codeStops(message.content.text, message.id), stopOf(message)]), // the message is still the last one
    ];
  }

  /** Whether a stop is a card that can go to another column, or a row that can go into another one. */
  const canMove = (stop) => stop?.column >= 0 ? Boolean(shown().filters || shown().columns?.some(({ drop }) => drop)) : into.screens.canTake(stop?.id);

  /** A conversation starts at its last message, and a page at its text. */
  const first = (all) => shown() ? byId(all, TEXT) ?? all.find(({ id, column }) => id !== ADDS && (column === undefined || column >= 0)) ?? all[0] : beside() ? all[0] : all.at(-1);
  const whereIs = (view) => [view.kind, view.path, view.page?.channel].join(" ");

  function chosen(all = stops()) {
    if (!hasKeys() && !by) return;
    const view = shown();
    if (pointed && view) return marked === whereIs(view) ? byId(all, at) : undefined;
    return byId(all, at) ?? first(all);
  }

  /** Where a letter would be taken for something to write, it does nothing with the chosen one. */
  const takesLetters = () => !(pointed && shown()?.kind === "pages");

  /** The one that an arrow goes to, or nothing out of the columns, which only a board has. The filters are over the first one, and what is chosen in them before it. */
  function next(all, from, key) {
    const step = STEP[key] ?? ACROSS[key];
    if (STEP[key]) {
      const bar = from.column === BAR ? from : all[0].column === BAR ? all[0] : undefined;
      const under = from === bar ? all.find(({ column }) => column !== BAR)?.column : from.column;
      const same = all.filter((one) => one === bar || one.column === under);
      return same.at((same.indexOf(from) + step) % same.length);
    }
    if (from.column === BAR) {
      const beside = all[all.indexOf(from) + step];
      return beside?.column === BAR ? beside : undefined;
    }
    const beyond = all.filter(({ column }) => (column - from.column) * step > 0);
    const column = beyond.at(step > 0 ? 0 : -1)?.column;
    return beyond.find((one) => one.column === column);
  }

  /** Leaves the keys for the input. */
  function rest() {
    by = held = undefined;
    into.leave(), filtering.leave();
  }

  /** Does something of a stop: the first thing, or the one of a key. */
  function run(id, key, byKeys = false) {
    const does = byId(stops(), id)?.does ?? [];
    rest();
    does.find((one) => !key || one.key === key)?.run(byKeys);
  }

  const rowOf = (id) => rowIn(shown(), id);

  /** What can be done with a row of a list, as the options of a row of a sidebar. */
  function options(id) {
    const row = rowOf(id);
    if (!row) return [];
    return [byId(stops(), id)?.does.flatMap(({ title, key, run: does }, i) => row.actions[i].folds ? [] : [{ title: capital(title), key: i ? key : "", run: () => (does(), redraw()) }]) ?? [], [favorite(row.id)]];
  }

  return {
    shown,
    beside,
    options, rowOf,
    perform,
    covers,
    hasInput,
    /** Whether the keys choose there, and are not for the input. */
    hasKeys,
    stops,
    chosen: () => chosen()?.id,
    went: () => went,
    /** The title that is read, from the last one that `passed` the top of the screen. At the end of the page, where the ones below cannot go up, it is the one that was asked for, or the last. */
    reading(passed, count, isEnd, isScrolled) {
      const asked = String(at).startsWith("heading ") ? Number(at.slice("heading ".length)) : -1;
      return !isEnd ? passed : asked >= passed && asked < count ? asked : isScrolled ? count - 1 : passed;
    },
    /** What has to be on the screen: the chosen one, or the heading that was asked for, which is not chosen by that, or before them the block, which cannot be chosen. */
    seen() {
      reach();
      const text = String(at).startsWith("block ") && shown()?.page?.body.text;
      return text && placeIn(text, `^${at.slice("block ".length)}`) ? at : into.held()?.to ?? chosen()?.id ?? (String(at).startsWith("heading ") ? at : undefined);
    },
    takesLetters,
    open(path) {
      at = held = marked = undefined;
      into.leave();
      Object.assign(state, { center: { path }, showsColumn: false, notice: "" });
      if (column()?.isBeside && !app.views().some((one) => one.path === path)) {
        state.center = undefined; // what a view covered can be one of that list
        if (column()?.id !== path) state.center = { path };
      }
    },
    openRow,
    openLog,
    openProfile,
    setPicture,
    canVerify,
    /** Says how to know that the field of a page is stale. */
    follows(check) { isStale = check; },
    modes,
    /** Shows the page that is open in one of the modes, until another one is chosen for a page. */
    show,
    /** Gives the keys to what is on the page, or to the messages. */
    pick() {
      at = undefined;
      by = hasInput() && stops().length > 0 ? "keys" : undefined;
      if (!shown()) return;
      at = first(stops())?.id;
      marked = whereIs(shown());
    },
    /** A click on a message, to see what can be done with it. */
    choose(id) {
      at = id;
      by = byId(stops(), id) ? "mouse" : undefined;
    },
    /** Goes to a message, although it was the chosen one already. */
    find(id) {
      this.choose(id);
      found++;
    },
    found: () => found,
    rest,
    /** Somebody used the mouse: what the arrows chose outside the conversation is not chosen anymore. */
    forget() {
      marked = undefined;
      filtering.leave();
    },
    leave() {
      if (filtering.leave()) return true;
      if (covers() && state.filtering && [PANEL, BAR].includes(chosen()?.column)) {
        at = FILTERS;
        filtering.toggle(false);
        return true;
      }
      if (into.leave() || held) {
        held = undefined;
        return true;
      }
      const had = hasKeys() || Boolean(by);
      if (state.center?.inside !== undefined || (!by && (state.isNarrow || beside()) && goesBack() && !app.work(state.channel))) return this.back(), true;
      rest();
      at = state.center = undefined;
      return had;
    },
    run,
    openBeside,
    goesBack,
    /** From what is open to the places around it. */
    back() {
      const { path, inside } = state.center ?? { path: column().id };
      const above = inside === undefined ? undefined : byId(app.view(path).items, inside)?.parent;
      Object.assign(state, { center: { path, ...(above !== undefined && { inside: above }) }, beside: undefined });
      rest();
      at = undefined;
    },
    move, takesPlace,
    ...into.screens,
    /** Opens or closes the panel of the filters. */
    filter: filtering.toggle,
    /** Whether the arrows and Enter are for a card or a row that was taken or for the calendar of the filters. */
    holds: () => Boolean(held ?? into.held()) || filtering.isPicking(),
    /** @returns {boolean | undefined} nothing if the key is not for the center */
    press(key) {
      if (!hasKeys()) return void rest();
      if (filtering.isPicking()) {
        filtering.press(key);
        return true;
      }
      if (into.held()) return into.press(key, shown()), true;
      if (held) {
        const { columns } = shown();
        const { cards } = columns[held.to];
        if (ACROSS[key]) held = { ...held, at: undefined, to: Math.min(Math.max(held.to + ACROSS[key], 0), columns.length - 1) };
        else if (STEP[key] && takesPlace(held.id, held.to)) held.at = Math.min(Math.max(placeOf(cards, held.id) + STEP[key], 0), cards.length - 1);
        else if (key === "enter" || key === app.master()) void move(held.id, held.to, held.at);
        return true;
      }
      const all = stops();
      const from = chosen(all);
      if (key === app.master() && canMove(from)) {
        if (from.column === undefined) into.take(from.id); else held = { id: from.id, from: from.column, to: from.column };
        at = from.id;
        return true;
      }
      if (STEP[key] || ACROSS[key]) {
        went = undefined;
        const base = from ?? byId(all, at) ?? first(all);
        const to = !from && (STEP[key] || base?.column !== undefined) ? base : base && next(all, base, key);
        if (!to && !hasInput() && ACROSS[key]) return; // for the sidebars
        at = (to ?? base)?.id;
        if (shown()) marked = whereIs(shown());
      } else if (from && (key === "enter" || (takesLetters() && from.does.some((one) => one.key === key)))) run(from.id, key === "enter" ? undefined : key, true);
      else if (!hasInput() && (key === "#" || key === "@")) seek(key);
      else if (key === "/" && shown()?.kind === "pages") seek("");
      else if (hasInput() && key.length === 1 && key >= " ") {
        rest();
        return false;
      } else if (key.startsWith("ctrl+") || key < " ") return;
      return true;
    },
    /** What can be done with the chosen one, or nothing if the keys are for the input. The mouse presses each one. */
    ways() {
      if (filtering.isPicking()) return hints({ "left right up down": "choose a day", enter: "takes it", escape: "goes back" });
      if (into.held()) return hints({ "up down": "choose where it goes", enter: "leaves it there", escape: "puts it back" });
      if (held) return hints({ "left right": "move it", ...(takesPlace(held.id, held.to) && { "up down": "order it" }), enter: "leaves it there", escape: "puts it back" });
      const { id, does: all_ = [], column } = chosen() ?? {};
      const does = takesLetters() ? all_ : all_.slice(0, 1);
      if (by === "mouse") return does.filter(({ name }) => name).map(({ name, key }) => ({ text: name, run: () => run(id, key) }));
      if (!hasKeys()) return undefined;
      const row = rowOf(id);
      const all = [...hintsOfActions(row?.icon ? does.slice(0, 1) : does), ...hints(row ? { "ctrl+o": "options" } : {}), ...hints(canMove({ id, column }) ? { [app.master()]: "takes it" } : {})];
      const leaves = hasInput() || covers() || at !== undefined;
      return [...all.slice(0, 3), ...hints({ ...(leaves && { escape: "goes back" }) }), ...all.slice(3)]; // a screen can say only the first four
    },
    follow,
    create,
    naming: () => naming,
    chooseIn,
    takeChoice: (index) => { naming.chosen = index; },
    leaveName() { naming = undefined; },
  };
}
