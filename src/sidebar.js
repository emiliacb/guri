/**
 * The sidebars of every UI: what each one shows, and what the keys and the mouse do in them. The functions of a UI only draw it.
 *
 * The browser loads this file too, so it cannot use anything of Bun.
 */

import { awayOptions, hearerOptions, levelOptions, memberOptions } from "./alerts.js";
import { hasGoal, hasProgress, isFor, workOf } from "./jobs.js";
import { ACROSS, STEP, hints, hintsOfActions, moves } from "./keys.js";
import { pagesPath, pathsOf } from "./links.js";
import { canRename, inGroups, renameOf } from "./options.js";
import { USUAL } from "./seek.js";
import { startOf } from "./start.js";
import { channelText } from "./thread.js";
import { SEEN, aboveOf, fewer, inArchive, isWithin } from "./inside.js";
import { createLists, headOf, isAlias } from "./lists.js";
import { createMoving } from "./moving.js";
import { createParts } from "./parts.js";
import { actionsOf, addressOf, byId, capital, viewOf } from "./view.js";
import { isAgent, shownName, shownPlace, withNames } from "./who.js";

const isDirect = ({ name }) => name.startsWith("@");
const isFresh = ({ unseen, news }) => unseen > 0 || news;

/** The places of an app. Who has no conversation with the person yet is `empty`, goes after the ones where somebody wrote, and has their name as the id. */
export function withPeople(app) {
  const places = app.places();
  const people = app.agents().filter(({ name, model }) => !model && name !== app.state.person).map(({ name }) => `@${name}`);
  const missing = people.filter((name) => !places.some((one) => one.name === name)).map((name) => ({ id: name, name, empty: true, usual: "all" }));
  const isTalk = ({ name }) => places.some((one) => one.count && `${one.name}/`.startsWith(`${name}/`));
  const last = places.findLastIndex((one) => /^@[^/]+$/.test(one.name) && isTalk(one));
  const first = last < 0 ? places.findIndex(isDirect) : last + 1;
  const depth = ({ name }) => name.split("/").length;
  return places.toSpliced(first < 0 ? places.length : first, 0, ...missing).sort((a, b) => depth(a) - depth(b));
}

/** The rows of some items, each one with what it has inside below it if it `opens`. */
const tree = (items, opens, parent, depth = 0) => items.filter((one) => one.parent === parent).flatMap((one) => {
  const below = tree(items, opens, one.id, one.header ? depth : depth + 1);
  const more = below.length > 0;
  const unfolded = more && opens(one);
  const news = below.some(isFresh);
  const notifies = one.notifies || (!unfolded && below.some((row) => row.notifies));
  return [one.header ? { ...one, depth, news: news && !unfolded, notifies } : { ...one, depth, more, unfolded, news, notifies }, ...(unfolded ? below : [])];
});

const MORE = 50; // how many more rows of a long list are drawn each time
const ARCHIVE = "/archive of a channel"; // the id of the row that folds what is archived

const ROWS = { "+": 1, "-": -1 };
const NAMING = Symbol("naming"); // the row where a name is written

/**
 * @param {object} options
 * @param {any} options.app
 * @param {(channel: number) => void} options.go opens a channel
 * @param {(path: string, input: object) => Promise<any>} options.edit asks the gateway for a change, and says what went wrong
 * @param {(path: string, input: object) => Promise<any>} options.download brings the file that a path answers
 * @param {(start: string) => void} [options.seek] opens the field of the place
 * @param {() => void} [options.redraw]
 * @param {(channel: any) => { by?: Record<string, string> }} [options.peek] what createPeeks() gives
 * @param {(path: string) => void} [options.view] opens a view, or a list that is a link, in the center. The one that is there is in `state.center`
 * @param {(path: string, item: any) => void} [options.openRow] opens a row of a view in the center
 * @param {(name: string, inside?: number) => Promise<any>} [options.createPage] create() of the center
 * @param {any} [options.changes] what createChanges() has, and `log` shows one of them
 * @param {(place: any) => void} [options.log]
 * @param {(channel: number) => (() => void) | undefined} [options.copies] what copies the page of a channel, if it is the one that is open
 * @param {(channel: number) => import("./options.js").Option[]} [options.says] what the person can say of a chat with another one
 * @param {(channel: number, data?: string) => Promise<any>} options.setPicture the one of the center
 * @param {(channel: number) => void} [options.pickPicture] opens what chooses the file of a picture, in a UI that has it. In another one `readPicture` reads the path that is written
 * @param {() => import("./options.js").Option[][]} [options.mine] what the person can do with their session
 * @param {() => void} [options.settings] opens the settings, from a row after the one of the person
 * @param {(did: { text: string, undo?: () => void }) => void} [options.told] is told what was done with the parts that a person has in each side, as parts.js says
 * @param {(id: number) => boolean} [options.retitled] writes another name of a channel somewhere else than in its row, if it says so
 * @param {(path: string, action: any) => void} options.asks does an action of a view whose fields do not fit in a row
 * @param {(asked: { title: string, confirm: string, run: () => void }) => void} [options.sure] asks before something is taken away, in a UI that has where. Without it that is chosen as the options of a row
 * @param {(part: string, step: 1 | -1) => void} [options.resize] shows a row more or fewer of a part, in a UI that has them for the keys
 */
export function createSidebars({ app, go, edit, download, seek = () => {}, redraw = () => {}, peek = () => ({}), shortcuts, view, openRow, createPage, changes, log, copies, modesOf = () => [], says = () => [], mine = () => [], settings, retitled = () => false, setPicture, pickPicture, readPicture, adds, told, resize, opens, asks, sure }) {
  const { state } = app;
  let side; // the sidebar that has the keys: `where` is left or right, `id` the chosen row, `held` whether the arrows move it, `choosing` what there is to choose, one list over the other, `clicked` whether the mouse asked for it, so the keys go back to the text after, and `naming` the field that is open in it

  state.folded ??= {}; // the groups that this screen folded or unfolded, by name
  state.unfolded ??= {}; // the rows that this screen opened or closed to see what they have inside, by id

  const roots = []; // the channels that took all the list, one from inside the other, each one with how many of its rows are `taken`
  let last; // the conversation that was on the screen when the list was drawn

  const isNew = ({ id }) => app.unseen(id) > 0;
  /** A chat with an agent, or a subchannel with a goal that one opened, which is only at the right, and so not with the conversations. */
  const isChat = (place) => hasGoal(place) && (hasProgress(place) || Boolean(place.byBot)) && !keeperOf(place);
  /** What a person writes changes no state, so it is new by itself. What an agent writes while it works is not. */
  const isWritten = (one) => !isAgent(app, one.progress.agent) && isNew(one);
  const needs = (one) => hasProgress(one) && isFor(one.progress, app.me()?.name);
  /** Whether one at the right has something new: one with somebody in charge says it by its state. */
  const isNewWork = (one) => needs(one) || (isNew(one) && (!hasProgress(one) || isWritten(one)));
  const calls = (one) => needs(one) || (isNewWork(one) && app.notifies(one.id));
  /** The view where a channel is shown. */
  const keeperOf = ({ name }) => viewOf(app.views(), name);
  const canHavePicture = (row) => app.can("member") && /^#[^/]+$/.test(row.name) && !row.empty && !keeperOf(row);

  // ─── What there is ─────────────────────────────────────────────────────────────────────────────

  /** The channel that has all the list. Going to a conversation out of it gives the list back. */
  function rootNow() {
    const here = byId(app.places(), state.channel);
    const isListed = here && !keeperOf(here) && !isChat(here);
    const leaves = ({ id }) => !app.placeName(id) || (isListed && last !== state.channel && !isWithin(here.name, app.placeName(id)));
    while (roots.length && leaves(roots.at(-1))) roots.pop();
    last = state.channel;
    return roots.at(-1);
  }

  /** Gives all the list to a channel, with the keys if they asked for it. */
  function showAll(id, clicked, where = "left") {
    roots.push({ id, taken: MORE });
    delete state.folded[ARCHIVE.slice(1)];
    side = clicked ? undefined : { where, id };
  }

  /** The channels and then the private conversations, as the items of a view, or only what is inside the one that has all the list. The one on the screen, and the ones it is in, are open. The favorites are not here. With `every`, none is left out, and with a `kind` there are only the ones of that part. */
  function channels(every, kind) {
    const known = withPeople(app).sort((a, b) => isDirect(a) - isDirect(b));
    const here = app.placeName(state.channel);
    if (state.channel !== null && !byId(known, state.channel)) known.push({ id: state.channel, name: here });
    const isOfKind = (one) => !kind || isDirect(one) === (kind === "direct");
    const all = known.filter((one) => isOfKind(one) && !keeperOf(one) && !isChat(one) && (every || !parts.favored().includes(one.id))); // those are in their own view
    const items = all.map((item) => {
      const parent = aboveOf(all, item);
      return { ...item, title: parent ? item.name.slice(parent.name.length + 1) : shownPlace(app, item.name), parent: parent?.id };
    });
    const isOpen = ({ name }) => Boolean(name) && isWithin(here, name);
    if (every) return { items, isOpen };

    const root = rootNow();
    const top = root && byId(items, root.id);
    const fresh = items.filter(isNew);
    const mustSee = (one) => isOpen(one) || fresh.some(({ name }) => isWithin(name, one.name));
    const { seen, hidden } = fewer(items, { mustSee, top: top?.name, most: (parent) => parent === root?.id ? root.taken : SEEN });
    for (const [parent, { count }] of hidden) if (parent !== root?.id) seen.push({ id: `all ${parent}`, name: "", title: "Show all", parent, count, says: "shows them all", does: (clicked, where) => showAll(parent, clicked, where) });
    if (!top) return { items: seen, isOpen };

    const isMissed = (one) => isDirect(one) && isOfKind(one) && app.notifies(one.id) && !isChat(one) && !isWithin(one.name, top.name);
    const archived = inArchive(known, (one) => mustSee(one) && !isChat(one), top.name).filter(({ name }) => isWithin(name, top.name)).map((one) => ({ ...one, title: one.name.slice(top.name.length + 1), parent: ARCHIVE, bottom: true }));
    const archive = { id: ARCHIVE, name: "", title: "Archived", parent: top.id, header: true, bottom: true, folded: state.folded[ARCHIVE.slice(1)] ?? true, count: archived.length };
    return { isOpen, root: root.id, isShort: Boolean(hidden.get(root.id)?.isShort), items: [
      ...seen.filter((one) => one.parent !== undefined && one.id !== top.id), { ...top, title: shownPlace(app, top.name), parent: undefined, back: true, alert: known.some(isMissed) }, ...(archived.length ? [archive, ...archived] : []),
    ] };
  }

  /** Whether what a row has inside is seen. The way to the conversation on the screen is open, unless it was closed since it is there. */
  const opensWith = (isOpen) => (item) => {
    if (item.header) return !item.folded;
    if (item.back) return true;
    const { open, channel } = state.unfolded[item.id] ?? {};
    return open || (isOpen(item) && (open === undefined || channel !== state.channel));
  };

  const person = () => ({ id: "me", apart: "me", name: "", title: shownName(app, state.person), says: "shows what you can do here", does(clicked) { side = { where: "left", id: "me", clicked, choosing: [{ items: mine().flat(), chosen: 0 }] }; } });

  /** The conversation with an agent, over its chats: the same one that is at the left, with the last thing that the agent said there. */
  function talkWith(agent) {
    const name = `@${agent}`;
    const place = app.places().find((one) => one.name === name) ?? { id: name, name, empty: true, usual: "all" };
    return { ...place, title: shownName(app, agent), part: "chat", unseen: app.unseen(place.id), notifies: app.notifies(place.id), text: place.count ? withNames(app, peek(place).by?.[agent]) ?? "" : "No messages yet" };
  }

  /** The chats of the agent of a tab, which is in `state.only`, and over them its conversation. Each row says its `part`. */
  function work() {
    const { tabs, rows: all } = workOf(app.places(), app.agents(), { me: app.me()?.name, now: app.now(), only: state.only, isFolded: (part) => state.folded[part] ?? true });
    const rows = all.map((row) => !row.header && (hasProgress(row) || isChat(row)) ? { ...row, news: isNewWork(row), notifies: calls(row) } : row);
    const agent = tabs.find(({ current }) => current).path;
    const talk = agent && (agent !== app.me()?.name || app.places().some(({ name }) => name === `@${agent}`)) ? [talkWith(agent)] : []; // most write nothing to themselves
    return { tabs, rows: [...talk, ...rows], note: rows.length ? "" : agent ? `${shownName(app, agent)} has no chats with a goal yet` : "No chats with a goal yet", failed: false, isOpen: ({ id }) => !state.center && id === state.channel };
  }

  // ─── The parts that the person puts there ──────────────────────────────────────────────────────

  const parts = createParts({ app, edit, redraw, told, favors: (id) => moving.favors(id), isCarrying: () => moving.isCarrying(), firstOf: (id) => moving.ofPart(id), adds: (id) => [
    id === "channels" && { title: "New channel", is: "create", run: () => seek("#") },
    id === "direct" && { title: "Write to somebody", is: "create", run: () => seek("@") },
    parts.all().find((one) => one.id === id)?.kind === "pages" && { title: "New page", is: "create", run() {
      askPage();
      redraw();
    } },
    ...actionsOf(app.views().find(({ path }) => path === id)?.adds).map((action) => ({ title: action.title, is: "create", run() {
      if (hasView(id)) {
        view(id);
        asks(id, action);
      } else act(id, action, true, { where: ["left", "right"].find((one) => parts.places()[one].flat().includes(id)), part: id });
      redraw();
    } })),
  ] });
  const { groupsAt, openIn, groupsIn, hereIn, hasView, section, alone } = createLists({ app, parts, channels: (kind) => channels(false, kind), tree: (items, isOpen, top) => tree(items, opensWith(isOpen), top), work, isNew, isChat, isNewWork, calls, go, view, open: openRow, renaming: () => side?.naming && side.part, isOver: () => moving.isOver() || parts.isFavoring() });

  /**
   * What a side shows, or the `column` of what is in the center, by `groups` as lists.js says, and all of it in one list of `rows`, in the order in which it is seen. The title of a part is a row too.
   *
   * The rows inside another one go below it, with their `depth`, if it is `unfolded`. The channels go first, then the private conversations with something written, then
   * the people without one, and then the other agents. In a view, the rows with a `status` go below the `header` with its name, which can be `folded`.
   * `unseen` is how many messages of its channel are new, `failed` that one of them is a failure, `news` says that there is something new in what a row hides, `fresh` that a row has something new, and `notifies` that it has the mark of what notifies the person, there or in what it hides. The first row of each part of the work has its `heading`. `current` is the row that is open, `chosen` is -1 while no row has the keys, and `more` says that a row has others inside.
   * A channel with more inside than what is seen has a row below that shows the `count` of all of them. It gives the list to that channel, which is then the first row, with `back`, and with an
   * `alert` if something notifies in a private conversation, which is not seen there. The rows at the `bottom` do not move with the others, and `isShort` says that grow() has more.
   * A row with `naming` is a field to write a name, in the place of the one that gets it.
   * @param {"left" | "column" | "right"} where
   * @param {boolean} [visible] whether it can be seen now. A view that cannot is not asked for
   */
  function sidebar(where, visible = false) {
    const focused = side?.where === where;
    const groups = where === "column" ? groupsIn(visible || focused) : groupsAt(where, visible || focused);
    if (focused && side.naming && groups.length) {
      const isNamed = ({ id }) => id === side.naming.id || id === `favorite ${side.naming.id}`;
      const group = groups.find(({ rows }) => rows.some(isNamed)) ?? groups.find(({ front }) => front === side.part) ?? groups.at(-1);
      const at = group.rows.findIndex(isNamed);
      const { isBelow } = side.naming;
      const depth = group.rows[at] ? (group.rows[at].depth ?? 0) + (isBelow ? 1 : 0) : group.rows[0]?.depth;
      const end = group.rows.findIndex(({ header }) => header);
      group.rows.splice(at < 0 ? (end < 0 ? group.rows.length : end) : isBelow ? at + 1 : at, isBelow ? 0 : 1, { id: NAMING, name: "", title: "", depth, naming: side.naming });
    }
    const rows = [...groups.flatMap((group) => [...(group.bare ? [] : group.heads), ...group.rows]), ...(where === "left" ? [person(), ...(settings ? [{ id: "settings", apart: "settings", name: "", title: "Settings", says: "opens them", does: () => settings() }] : [])] : [])];
    const current = rows.indexOf(where === "column" ? hereIn(groups) : openIn(groups));
    const found = rows.findIndex(({ id }) => id === side?.id);
    const chosen = focused ? [found, current, rows.findIndex(({ header }) => !header), 0].find((one) => one >= 0 && one < rows.length) ?? -1 : -1;
    return {
      groups, rows, focused, current, chosen, isShort: groups.some(({ isShort }) => isShort), asks: rows.some(({ naming }) => naming),
      held: focused && found >= 0 && Boolean(side.held) && (rows[found].apart !== "part" || Boolean(parts.carried())), carried: parts.carried()?.id, says: focused && found >= 0 ? side.says ?? "" : "",
    };
  }

  /** What a key does with the part that is taken. */
  function carry(key) {
    const says = parts.step(key);
    const ends = key === "enter" || key === " ";
    if (says) side.says = says;
    else if (ends || key === "escape") {
      parts.leave(!ends);
      Object.assign(side, { held: false, says: ends ? "" : "Cancelled" });
    }
    side.where = parts.carried()?.to.side ?? sideOf(side.id) ?? side.where;
    return true;
  }
  const SIDES = ["left", "column", "right"];
  const sideOf = (id) => SIDES.find((where) => rowIn(where, id));

  const rowIn = (where, id) => byId(sidebar(where).rows, id);

  /** A channel that no side has to be showing, as a row. */
  function rowOf(id) {
    const row = byId(tree(channels(true).items, () => true), id);
    const hidden = row ?? byId(app.places(), id); // a page or a chat, which is in no list where to write another name
    return row ?? (hidden && { ...hidden, title: hidden.name.split("/").at(-1), listed: false });
  }

  /**
   * The conversation before or after the one on the screen, in the order in which they are seen, or nothing if there is no other. With `waits`, only one
   * with something new or that needs the person, which can also be a page, inside a row that is closed, or a chat.
   */
  function near(step, waits) {
    const { items, isOpen } = channels(waits);
    const favorites = waits ? [] : parts.favored().map((id) => byId(app.places(), id)).filter((one) => one && !keeperOf(one) && !isChat(one));
    const seen = [...favorites, ...tree(items, waits ? () => true : opensWith(isOpen))];
    const all = waits ? [...app.places().filter(keeperOf), ...seen, ...workOf(app.places(), app.agents(), { me: app.me()?.name, now: app.now(), isFolded: () => false }).rows.filter(isChat)] : seen;
    const at = all.findIndex(({ id }) => id === state.channel);
    const others = [...all.slice(at + 1), ...all.slice(0, Math.max(at, 0))];
    return (step > 0 ? others : others.reverse()).find((one) => !one.empty && !one.header && !one.does && (!waits || isNewWork(one)))?.id;
  }

  // ─── What is done with it ──────────────────────────────────────────────────────────────────────

  const isBare = (where) => where === "column" ? !section(false) : !parts.now()[where].length;
  /** Gives the keys to a sidebar, on a row. Without one, on the one that is open, or in what can be shown in a side that has nothing. */
  function enter(where, id) { side = { where, id, ...(id === undefined && isBare(where) && { choosing: [{ items: parts.door(where).flat(), chosen: 0 }] }) }; }

  /** Shows the work of another agent, or of all of them, and that side takes the keys. */
  function choose(where, path) {
    side = { where };
    state.only = path;
  }

  /** Opens a field in the row of a channel, or below it, wherever that is seen. Without one, in the `part`, which is shown if it was not. */
  function askIn(id, { start = "", ...naming }, part = partOf(id)) {
    const from = id === undefined ? undefined : sideOf(id) ?? sideOf(`favorite ${id}`);
    const where = from ?? (hasView(part) ? "column" : ["left", "right"].find((one) => parts.places()[one].flat().includes(part)) ?? "left");
    if (where === "column" && (state.isNarrow || section(false)?.id !== part)) view(part);
    side = { where, id: NAMING, part: from ? undefined : part, naming: { id, start, back: side?.naming ? side.naming.back : side, ...naming } };
    state.notice = "";
  }
  const partOf = (id) => { const name = app.placeName(id); return keeperOf({ name })?.path ?? (name.startsWith("@") ? "direct" : "channels"); };

  /** Opens the field for the name of a new page, which can be `inside` another one. */
  function askPage(inside) {
    if (inside !== undefined) unfold({ id: inside }, true);
    askIn(inside, { isBelow: inside !== undefined, hint: "name of the page", says: "creates it", back: undefined, save: (name) => createPage(name, inside) }, pagesPath(app));
  }

  /** Asks for the path of a file, where nothing else can choose one. */
  const askPicture = (id) => askIn(id, { isBelow: true, hint: "Path of an image", save(path) {
    state.notice = "";
    try { return setPicture(id, readPicture(path)); } catch ({ message }) { state.notice = message; }
  } });

  /** Does an action of a view, for the person. One with a `confirm` asks it before, and unless it `stays` the sidebar gives up the keys. */
  function act(view, action, stays, at = side) {
    const { title, confirm: key, path, input, fields } = action;
    if (fields) return void (fields.length > 1 || fields[0].kind || fields[0].time !== undefined ? asks(view, action) : askField(view, action, at));
    if (key) {
      const run = () => act(view, { ...action, confirm: "" }, true);
      if (sure) return void sure({ title: capital(title), confirm: key, run });
      const items = [{ title: capital(title), danger: true, run }, { title: "Cancel", run() {} }];
      side = { ...(side ?? { clicked: true }), choosing: [...side?.choosing ?? [], { items, about: key, chosen: 1, asks: true }] }; // the keys start in what takes nothing away
      return;
    }
    if (!stays) side = undefined;
    state.notice = "";
    if (typeof action.open === "string") return void opens()(action.open);
    if (action.save) return void download(path, input);
    const show = action.open && opens(); // before the path answers: a browser opens a tab only while the press lasts
    void edit(path, input).then((output) => {
      if (output) action.after?.();
      show?.(addressOf(output?.open));
      if (Number.isInteger(output?.join)) go(output.join);
      if (view) app.refresh(view);
    });
  }

  /** Asks before a page goes, with what goes and what stays. */
  function deletePage(channel, path) {
    const name = app.placeName(channel);
    const { length: count } = app.places().filter((one) => one.name.startsWith(`${name}/`) && !one.name.slice(name.length + 1).includes("/"));
    const goesUp = count ? `. ${count === 1 ? "The page inside it goes" : `The ${count} pages inside it go`} one level up` : "";
    act(path, { title: "Delete", confirm: `Delete ${shownPlace(app, name)}? Its text and all its versions go, and cannot be brought back${goesUp}`, path: pathsOf(app, path).delete, input: { channel }, after() {
      if (state.channel !== channel) return;
      go(null);
      view(path);
    } }, true);
  }

  /** The field of an action, in the place of the row if it has something to change there, or below it. */
  function askField(view, { path, input, fields: [{ name, title, value }] }, { where, id, part }) {
    const back = side?.naming ? side.naming.back : side;
    const start = value ?? "";
    const save = async (text) => {
      if (text === start) return true;
      state.notice = "";
      const output = await edit(path, { ...input, [name]: text });
      if (output && value === undefined) state.unfolded[id] = { open: true, channel: state.channel };
      app.refresh(view);
      return output;
    };
    side = { where, id: NAMING, part, naming: { id, isBelow: value === undefined, start, hint: title, back, save } };
  }

  const opened = ({ unfolded, folded }) => unfolded || folded === false;
  function unfold({ id, header, back, apart, of }, open) {
    if (apart === "part") parts.change({ part: of, folded: !open });
    else if (back) goBack(id);
    else if (header) state.folded[id.slice(1)] = !open;
    else state.unfolded[id] = { open, channel: state.channel };
  }

  /** Gives the list back to what had it before. The keys stay on the channel that leaves it. */
  function goBack(id) {
    roots.pop();
    if (side) side.id = id;
  }

  /** Shows more of the channel that has all the list, when what is seen gets near its end. */
  function grow() {
    const root = roots.at(-1);
    if (root) root.taken += MORE;
  }

  /** What Right does: it shows what a row has inside, and then goes there. */
  function goInside(row) {
    if (row.apart === "part" && row.front && row.folded === false) side.id = nextStop(sidebar(side.where), 1);
    else if (row.does) open(row);
    else if (!opened(row) && (row.more || row.header)) unfold(row, true);
    else if (row.more) side.id = sidebar(side.where).rows.find(({ parent }) => parent === row.id).id;
  }

  /** What Enter, Space and a click do with a row. Only Space `stays` there. */
  function open(row, { stays, clicked, action = 0 } = {}) {
    const { id, does, view, header, more, chooses, actions = [] } = row;
    if (clicked && more && !action && !row.back && (chooses ? row.isHere : id === state.channel && !state.center)) { // a click on the open one
      side = undefined;
      unfold(row, !opened(row));
    } else if (chooses && !action) {
      if (!stays) side = undefined;
      if (state.unfolded[id]?.open === false) delete state.unfolded[id];
      chooses();
    } else if (header || actions[action]?.folds || (view && clicked && more && !actions[action])) unfold(row, !opened(row));
    else if (actions[action]) act(view, actions[action], stays || action > 0);
    else if (view) goInside(row);
    else {
      const where = side?.where;
      if (!stays && !row.stays) side = undefined;
      if (does) return does(clicked, where);
      if (clicked && state.unfolded[id]?.open === false) delete state.unfolded[id]; // a click that opens it shows again what is inside
      go(id);
    }
  }

  /** What the mouse does with a row: with `index` it was dropped before that one. In a view, `action` is the number of another one. */
  function click(where, id, { index, action = 0 } = {}) {
    const { rows } = sidebar(where);
    const row = byId(rows, id);
    if (side || (row?.view && !row.header)) enter(where, id);
    if (index !== undefined) row && moving.drop(rows, row, index);
    else if (row) open(row, { clicked: true, action });
  }

  const moving = createMoving({ app, parts, edit, told: (did) => told?.(did), channels: () => channels(true).items });

  /** Whether the keys are in something of here. The column can go away with the last of what it has. */
  const isOpen = () => Boolean(side) && (side.where !== "column" || Boolean(section()));

  /** Where an arrow goes from where the keys are, in the order in which it is seen. */
  function nextStop(shown, step) {
    const after = shown.rows[shown.chosen + 1];
    if (shown.isShort && step > 0 && (after?.bottom || after?.apart)) grow();
    const stops = sidebar(side.where).rows.map(({ id }) => id);
    return stops[(stops.indexOf(side.id) + step + stops.length) % stops.length];
  }

  /** The options of a row, for a menu or for the drawer. Without a side, the ones of a channel, that can be out of sight. */
  function options(shown, id) {
    const lead = shown && rowIn(shown, id)?.leads; // the first line of a part without a title has its menu too
    const { usual } = app.me().sidebars;
    const chosen = usual ? app.titleOf(usual) : "Choose each time";
    const ofStart = () => [{ title: `${USUAL}…`, text: chosen, key: chosen, is: "usual", run: () => seek({ usual: true }) }, app.hosts(app.goesTo()).length > 0 && { title: "Run it in", is: "host", inside: app.hosts(app.goesTo()) }];
    return [...(shown ? [] : modesOf(id)), ...rowOptions(shown, id), ...(lead ? parts.options(lead) : []), ...(shown || state.channel !== null ? [] : inGroups([ofStart()]))];
  }

  function rowOptions(shown, id) {
    const where = shown ?? "left";
    const row = shown ? rowIn(where, id) : rowOf(id);
    if (row?.apart === "me") return mine();
    if (row?.apart === "part") return parts.options(row.of);
    if (!row && String(id).startsWith("part ")) return parts.options(id.slice("part ".length)); // a title that is not seen
    if (isAlias(row)) return rowOptions(undefined, row.channel);
    if (!row || row.naming || row.does || row.apart === "whose") return [];
    const { name, header, folded, progress } = row;
    const keeper = keeperOf(row);
    const isPage = keeper?.kind === "pages";
    const ask = (path, input) => () => edit(path, { channel: id, ...input });
    const drawn = (one) => ({ ...one, ...(one.inside ? { inside: one.inside.map(drawn) } : { run() { one.run(); redraw(); } }) });
    const inside = row.more && !row.back && { title: "See what is inside", is: "inside", run() {
      unfold(row, true);
      enter(where, id);
    } };
    const away = awayOptions(app.me(), (bridge) => edit("PUT /agents/:name/away", { name: app.me().name, bridge }));
    const places = app.hosts(id);
    const called = (one) => shownName(app, one);
    const leaveIt = () => ask("DELETE /channels/:channel/members/:name", { name: app.me().name })().then((output) => output && id === state.channel && go(null)).finally(redraw);
    const groups = () => [
      [{ title: "Open", is: "open", run: () => shown ? click(where, id) : go(id) }, inside, parts.favorite(id)],
      [...(progress ? says(id) : []), progress?.state === "working" && isAgent(app, progress.agent) && { title: "Stop it", is: "stop", run: ask("DELETE /channels/:channel/turn") }, progress && progress.state !== "archived" && { title: "Archive it", is: "archive", run: ask("POST /channels/:channel/archive") }],
      [{ title: "Notify me of", is: "alerts", inside: levelOptions(row, (level) => ask("PUT /channels/:channel/subscription", { level })()) }, away.length > 0 && { title: "If I do not see it, tell me", is: "away", inside: away }, ...hearerOptions(isPage ? [] : row.hearers ?? [], (plugin, on) => ask("PUT /channels/:channel/hearers/:plugin", { plugin, on })()), !isPage && places.length > 0 && { title: "Run it in", is: "host", inside: places }],
      row.agents && !isPage && app.can("member") ? memberOptions(row, app.agents(), {
        me: app.me().name, called, choose: (level, agent) => ask("PUT /channels/:channel/subscription", { agent, level })(),
        add: (person) => ask("PUT /channels/:channel/members/:name", { name: person })(), remove: (person) => ask("DELETE /channels/:channel/members/:name", { name: person })(), write: (person) => go(`@${person}`),
      }) : [],
      [
        (row.more || row.back) && !isPage && { title: "Search inside", is: "find", run: () => seek({ inside: id }) },
        !progress && app.can("member") && { title: `New ${isPage ? "page" : "channel"} inside`, is: "create", run: () => isPage ? askPage(id) : seek(`${name}/`) },
        app.can("member") && canRename({ ...row, listed: isPage || row.listed }) && { title: "Rename", is: "rename", run: () => retitled(id) || askIn(id, renameOf(app, id, edit)) },
        ...(canHavePicture(row) ? [{ title: "Change picture", is: "picture", run: () => pickPicture ? pickPicture(id) : askPicture(id) }, row.picture && { title: "Use the icon", is: "icon", run: () => setPicture(id) }] : []),
        isPage && { title: row.status === "archived" ? "Bring it back" : "Archive it", is: "archive", run: ask("PATCH /channels/:channel", { status: row.status === "archived" ? "" : "archived" }) },
        ...[isPage && copies?.(id)].filter(Boolean).map((run) => ({ title: "Copy the page", is: "copy", run })),
        row.takes?.includes(app.me().name) && !isPage && { title: "Leave the channel", is: "leave", ...(row.private || !app.can("member") ? { inside: [{ title: "Leave: you cannot come back alone", run: leaveIt }] } : { run: leaveIt }) },
        changes?.has(row) && { title: "Changes", is: "changes", run: () => log({ ...changes.placeOf(row), title: `Changes of ${shownPlace(app, name)}` }) },
        !shown && !isPage && adds && app.can("member") && { title: "Add", is: "add", inside: adds() },
        isPage && app.can("member") && { title: "Delete", is: "delete", danger: true, run: () => deletePage(id, keeper.path) },
      ],
    ];
    const favorite = moving.favoriteOf(row);
    const ofView = () => [row.actions.map((action, i) => !action.folds && { title: capital(action.title), key: i ? action.key : "", run: () => click(where, id, { action: i }) }), [favorite !== undefined && parts.favorite(favorite), inside]];
    const all = header ? [[{ title: folded ? "Unfold" : "Fold", run: () => click(where, id) }]] : row.view ? ofView() : groups();
    return inGroups(all).map((group) => group.map(drawn));
  }

  /** The options of a row, to choose one, or only what is inside the one that `is` that. Whether it has changes is asked now, and that option comes later, at the end. */
  function choicesOf(where, id, is) {
    if (is === "add") return [{ items: adds().map((one) => ({ ...one, run() { one.run(); redraw(); } })), chosen: 0 }];
    if (!options(where, id).length) { // a channel that nobody wrote in yet has no other options
      const inside = app.hosts(id).map((one) => ({ ...one, run() { one.run(); redraw(); } }));
      return inside.length ? [{ items: inside, chosen: Math.max(0, inside.findIndex(({ checked }) => checked)) }] : undefined;
    }
    const { inside, about } = options(where, id).flat().find((one) => is && one.is === is) ?? {};
    if (inside) return [{ items: inside, about, chosen: Math.max(0, inside.findIndex(({ checked }) => checked)) }];
    const row = byId(app.places(), id);
    if (row) changes?.ask(changes.placeOf(row));
    const items = () => options(where, id).flat();
    return items().length ? [{ get items() { return items(); }, chosen: 0 }] : undefined;
  }

  // ─── The keys ──────────────────────────────────────────────────────────────────────────────────

  /** What a key does while there is something to choose. To what an action asks, any other key is a no. */
  function pressChoice(key) {
    const { choosing, clicked } = side;
    const level = choosing.at(-1);
    const { inside, about, run } = level.items[level.chosen];
    if (moves(level, key, level.items.length)) return true;
    if (inside && (key === "enter" || key === "right")) choosing.push({ items: inside, about, chosen: Math.max(0, inside.findIndex(({ checked }) => checked)) });
    else if (key === "enter") choosing.length = 0;
    else if (level.asks || key === "left" || key === "escape") choosing.pop();
    if (!choosing.length) side = clicked || (key !== "enter" && !sidebar(side.where).rows.length) ? undefined : { ...side, choosing: undefined };
    if (key === "enter" && !inside) run();
    return true;
  }

  /**
   * What a key does in a sidebar: Up and Down choose, Right goes into a row and Left goes back, Enter opens the conversation and gives the keys to
   * the text, Space opens it and stays where it is, and / looks for a channel by its name. False if it is for the text, and then the sidebar gives up the keys.
   */
  function press(key) {
    if (side.choosing) return pressChoice(key);
    if (side.naming) return true;
    if (parts.carried()) return carry(key);
    const { where } = side;
    side.says = "";
    const shown = sidebar(where);
    const { rows, chosen, held } = shown;
    const row = rows[chosen];
    const enters = key === "enter" || key === " ";
    const action = row?.actions?.find((one) => one.key === key && !one.folds);

    side.id = row?.id; // it can change place now
    if (!key || key.startsWith("ctrl+")) { // an empty one is a shortcut that the person left
      if (key === "ctrl+o" && row) side.choosing = choicesOf(where, row.id);
      else if (key === "ctrl+r" && row) options(where, row.id).flat().find(({ is }) => is === "rename")?.run();
    } else if (key === "tab") enter(where === "right" ? "left" : where === "left" && column()?.isSeen ? "column" : "right");
    else if (!row) return leave();
    else if (held) {
      if (STEP[key]) moving.step(rows, row, STEP[key]);
      else side.held = false;
    } else if (STEP[key]) side.id = nextStop(shown, STEP[key]);
    else if (row?.apart === "part" && [" ", app.master()].includes(key)) Object.assign(side, { held: true, says: parts.take(row.of) });
    else if (row?.apart === "part" && resize && ROWS[key]) row.front && row.folded === false && resize(row.of, ROWS[key]);
    else if (row?.apart === "whose" && ACROSS[key]) state.only = (row.tabs[row.tabs.findIndex(({ current }) => current) + ACROSS[key]] ?? row.tabs.find(({ current }) => current)).path;
    else if (row?.apart === "part" && ACROSS[key] && row.front && row.folded !== undefined && row.folded === (key === "right")) row.does();
    else if (key === app.master() && moving.canMove(row)) side.held = true;
    else if (enters) open(row, { stays: key === " " });
    else if (key === "right" && row.apart === "part" && row.folded === false) side.id = shown.groups.find(({ front }) => front === row.of).rows[0]?.id ?? row.id;
    else if (key === "right" && where === "column" && !row.does && !row.more && !row.header) side = undefined; // to what is beside it
    else if (key === "right") goInside(row);
    else if (key === "left") {
      if (opened(row)) unfold(row, false);
      else if (where === "column" && !row.depth) enter("left");
      else side.id = row.depth ? row.parent : headIn(shown, row) ?? row.id;
    } else if (action) act(row.view, action, true);
    else if (key === "/") seek("#");
    else return leave();
    return true;
  }

  /** The title of the part that has a row. */
  const headIn = ({ groups }, row) => { const group = groups.find(({ rows }) => rows.includes(row)); return group && !group.bare ? headOf(group.front) : undefined; };

  function leave() {
    side = undefined;
    return false;
  }

  /** What the keys do on a row, for the line below. */
  function waysOf(row) {
    if (row.apart === "part") return [...hints({ enter: row.says, space: "takes it", ...(resize && row.front && row.folded === false && { "+ -": "more or fewer rows" }) }), ...shortcuts.hintsOf("Sidebars", "options")];
    if (row.apart === "whose") return [...hints({ "left right": "change the tab" }), ...(row.leads ? shortcuts.hintsOf("Sidebars", "options") : [])];
    if (row.does) return [...hints({ enter: row.says }), ...(isAlias(row) ? shortcuts.hintsOf("Sidebars", "options") : [])];
    if (row.header) return hints({ enter: row.folded ? "unfolds it" : "folds it" });
    const [opens, stays, menu, rename] = shortcuts.hintsOf("Sidebars", "enter", "space", "options", "rename");
    return [...(row.view ? hintsOfActions(row.actions) : [opens, stays]), options(side.where, row.id).length > 0 && menu, app.can("member") && canRename(row) && rename].filter(Boolean);
  }

  /**
   * The navigation of what is in the center: the `id` and the `title` of its part, whether its column `isBeside` it, or `isOver` it where there is no room and the person opened it, whether it `isSeen` in one way or the other, and whether it `hasRows` to choose.
   * @returns {{ id: string, title: string, icon?: string, hasRows: boolean, isBeside: boolean, isOver: boolean, isSeen: boolean } | undefined}
   */
  function column() {
    const { body, ...part } = section() ?? {};
    const isBeside = !state.isNarrow && (!state.hidesColumn || side?.where === "column");
    const isOver = Boolean(state.isNarrow && state.showsColumn && (!state.center || state.center.inside !== undefined));
    return body && { ...part, hasRows: body.rows.some((row) => !row.header && !row.naming), isBeside, isOver, isSeen: isBeside || isOver };
  }

  return {
    sidebar, column,
    /** Whether a part opens in the center and not in its place. */
    hasView,
    /** Whether something at each side notifies the person, for a UI that hides it. */
    calls() {
      return Object.fromEntries(["left", "right"].map((where) => [where, groupsAt(where, false).some(({ notifies }) => notifies)]));
    },
    press,
    choose,
    isOpen,
    where: () => isOpen() ? side.where : undefined, sideOf,
    parts, alone, moving,
    /** What startOf() says. */
    start: () => startOf(app, channels(true).items, tree),
    /** Whether the person left a side without any part. */
    isBare,
    close() {
      if (parts.carried()) parts.leave(true);
      side = undefined;
    },
    /** Hides the column, and the keys leave it too. */
    closeColumn() {
      this.close();
      if (state.isNarrow) state.showsColumn = false;
      else state.hidesColumn = true;
      return true;
    },
    /** What there is to choose in the drawer: the options of a row, or what an action asks before it is done. */
    question() {
      const { items, chosen, about } = side?.choosing?.at(-1) ?? {};
      return items && { about, items: items.map(({ title, key = "", checked, inside, danger }) => ({ title: `${checked ? "✓ " : ""}${title}${inside ? " ›" : ""}`, help: key, danger })), chosen };
    },
    /** Offers other options than the ones of a row. */
    /** Chooses one of them. */
    pick(index) {
      side.choosing.at(-1).chosen = index;
      press("enter");
    },
    options,
    near,
    /** Opens the options of a row, or of a channel without a side, for the mouse: then the keys go back to the text. */
    menu(where, id, is) {
      const choosing = choicesOf(where, id, is);
      side = choosing && { where, id, clicked: true, choosing };
    },
    /** The same with options that are of no row of a side. */
    offer(items) { if (items.length) side = { clicked: true, choosing: [{ items, chosen: 0 }] }; },
    act,
    enter,
    /** Shows what a row has inside, or not. */
    unfold(where, id) {
      const row = rowIn(where, id);
      if (row) unfold(row, !opened(row));
    },
    grow,
    askPage,
    leaveName() { side = side?.naming?.back; },
    naming: () => side?.naming,
    click,
    /** The part where the keys are, what there is to know of the chosen row, and what they do there. */
    hints() {
      const { where, choosing, naming } = side;
      if (parts.carried()) return { part: parts.titleOf(parts.carried().id), info: side.says, ways: hints({ "up down": "move it", "left right": "change the sidebar", enter: "leaves it", escape: "cancels" }) };
      if (choosing) return { part: choosing.at(-1).asks ? "Are you sure?" : "Options", ways: hints({ enter: "chooses", "up down": "move", escape: "goes back" }) };
      if (naming) return { part: naming.isBelow === undefined ? "Another name" : naming.hint, ways: hints({ enter: naming.isBelow === undefined ? "renames it" : naming.says ?? "saves it", escape: "cancels" }) };
      const shown = sidebar(where); // not before: the options of the channel on the screen are of no side
      const { rows, chosen, held } = shown;
      const row = rows[chosen];
      const part = (where === "column" ? section(false)?.title : byId(rows, headIn(shown, row))?.title) ?? row?.title ?? "";
      if (held) return { part, ways: hints({ "up down": "move it", enter: "leaves it" }) };
      return row ? { part, info: row.view ? row.text : channelText(row), ways: waysOf(row) } : { part, ways: [] };
    },
  };
}
