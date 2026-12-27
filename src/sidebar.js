/**
 * The sidebars of every UI: what each one shows, and what the keys and the mouse do in them. The functions of a UI only draw it.
 *
 * The browser loads this file too, so it cannot use anything of Bun.
 */

import { agentOptions, awayOptions, levelOptions } from "./alerts.js";
import { hasGoal, hasProgress, workOf } from "./jobs.js";
import { ACROSS, STEP, hints, hintsOfActions, moves } from "./keys.js";
import { canPin, canRename, inGroups } from "./options.js";
import { channelText } from "./thread.js";
import { SEEN, fewer, inArchive, isWithin } from "./inside.js";
import { pageRows } from "./pages.js";
import { createLists, headOf } from "./lists.js";
import { createMoving } from "./moving.js";
import { createParts } from "./parts.js";
import { addressOf, byId, channelIn, line, titleOf, viewOf } from "./view.js";

const isDirect = ({ name }) => name.startsWith("@");
const isFresh = ({ unseen, news }) => unseen > 0 || news;

/** The places of an app. Who has no conversation with the person yet is `empty`, goes after the ones where somebody wrote, and has their name as the id. */
export function withPeople(app) {
  const places = app.places();
  const people = app.agents().filter(({ name, model }) => !model && name !== app.state.person).map(({ name }) => `@${name}`);
  const missing = people.filter((name) => !places.some((one) => one.name === name)).map((name) => ({ id: name, name, empty: true }));
  const isTalk = ({ name, pinned }) => pinned || places.some((one) => one.count && `${one.name}/`.startsWith(`${name}/`));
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
  return [one.header ? { ...one, depth, news: news && !unfolded } : { ...one, depth, more, unfolded, news }, ...(unfolded ? below : [])];
});

const MORE = 50; // how many more rows of a long list are drawn each time
const ARCHIVE = "/archive of a channel"; // the id of the row that folds what is archived

const BAR = Symbol("bar"); // the tabs of a sidebar, instead of the id of a row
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
 * @param {boolean} [options.whole] whether the left also has the links of the views that open in the center, the search and the person, and the right only has the work of the agents
 * @param {(path: string) => void} [options.view] opens a view in the center, and then the ones for it are links. The one that is there is in `state.center`
 * @param {(options: any) => void} [options.askPage] ask() of the center
 * @param {any} [options.changes] what createChanges() has, and `log` shows one of them
 * @param {(place: any) => void} [options.log]
 * @param {(channel: number) => (() => void) | undefined} [options.copies] what copies the page of a channel, if it is the one that is open
 * @param {() => import("./options.js").Option[][]} [options.mine] what the person can do with their session
 * @param {(did: { text: string, undo?: () => void }) => void} [options.told] with it, each side has the parts that the person puts there, as parts.js says, and it is told what was done with them
 * @param {(id: number) => boolean} [options.retitled] writes another name of a channel somewhere else than in its row, if it says so
 * @param {(part: string, step: 1 | -1) => void} [options.resize] shows a row more or fewer of a part, in a UI that has them for the keys
 */
export function createSidebars({ app, go, edit, download, seek = () => {}, redraw = () => {}, peek = () => ({}), whole = false, shortcuts, view, askPage, changes, log, copies, pages, modesOf = () => [], mine = () => [], retitled = () => false, adds, told, resize, opens }) {
  const { state } = app;
  let side; // the sidebar that has the keys: `where` is left or right, `id` the chosen row, `held` whether the arrows move it, `choosing` what there is to choose, one list over the other, `clicked` whether the mouse asked for it, so the keys go back to the text after, and `naming` the field that is open in it

  state.folded ??= {}; // the groups that this screen folded or unfolded, by name
  state.unfolded ??= {}; // the rows that this screen opened or closed to see what they have inside, by id
  state.tabs ??= {}; // the view that each side shows, by its path. Without one, its channels
  state.sides ??= {}; // where the person took each view, by its path

  const roots = []; // the channels that took all the list, one from inside the other, each one with how many of its rows are `taken`
  let last; // the conversation that was on the screen when the list was drawn

  const isNew = ({ id }) => app.unseen(id) > 0;
  /** A chat with an agent, or a subchannel with a goal that one opened, which is only at the right, and so not with the conversations. */
  const isChat = (place) => hasGoal(place) && (hasProgress(place) || Boolean(place.byBot)) && !keeperOf(place);
  /** Whether one at the right has something for the person: only a chat with an agent says it by its state. */
  const calls = (one) => hasProgress(one) ? one.progress.state === "needs" : isNew(one);
  const isCenter = ({ place: at }) => Boolean(view) && at === "center";
  /** A list whose place is the centre is also a tab, while the channel that it keeps is there. */
  const isTab = ({ kind = "list", place, channel }) => kind === "list" && (place !== "center" || app.places().some(({ name }) => name === `#${channel}`));
  /** The view where a channel is shown. One that this screen shows nowhere keeps none, so its channels stay with the others. */
  const keeperOf = ({ name }) => viewOf(app.views().filter((one) => isCenter(one) || isTab(one)), name);
  const isNewIn = (path) => app.places().some((one) => isNew(one) && keeperOf(one)?.path === path);

  // ─── What there is ─────────────────────────────────────────────────────────────────────────────

  /** The channel that has all the list. Going to a conversation out of it gives the list back. */
  function rootNow() {
    const here = byId(app.places(), state.channel);
    const isListed = here && !keeperOf(here) && !(whole && isChat(here));
    const leaves = ({ id }) => !app.placeName(id) || (isListed && last !== state.channel && !isWithin(here.name, app.placeName(id)));
    while (roots.length && leaves(roots.at(-1))) roots.pop();
    last = state.channel;
    return roots.at(-1);
  }

  /** Gives all the list to a channel, with the keys if they asked for it. */
  function showAll(id, clicked) {
    roots.push({ id, taken: MORE });
    delete state.folded[ARCHIVE.slice(1)];
    side = clicked ? undefined : { where: "left", id };
  }

  /** The channels and then the private conversations, as the items of a view, or only what is inside the one that has all the list. The one on the screen, and the ones it is in, are open. With `every`, none is left out, and with a `kind` there are only the ones of that part. */
  function channels(every, kind) {
    const known = withPeople(app).sort((a, b) => isDirect(a) - isDirect(b));
    const here = app.placeName(state.channel);
    if (state.channel !== null && !byId(known, state.channel)) known.push({ id: state.channel, name: here });
    const isOfKind = (one) => !kind || isDirect(one) === (kind === "direct");
    const all = known.filter((one) => isOfKind(one) && !keeperOf(one) && !(whole && isChat(one))); // those are in their own view
    const items = all.map((item) => {
      const parent = all.findLast(({ name }) => item.name.startsWith(`${name}/`));
      return { ...item, title: item.name.slice(parent ? parent.name.length + 1 : 0), parent: parent?.id };
    });
    const isOpen = ({ name }) => Boolean(name) && isWithin(here, name);
    if (every) return { items, isOpen };

    const root = rootNow();
    const top = root && byId(items, root.id);
    const fresh = items.filter(isNew);
    const mustSee = (one) => isOpen(one) || fresh.some(({ name }) => isWithin(name, one.name));
    const { seen, hidden } = fewer(items, { mustSee, top: top?.name, most: (parent) => parent === root?.id ? root.taken : SEEN });
    for (const [parent, { count }] of hidden) if (parent !== root?.id) seen.push({ id: `all ${parent}`, name: "", title: "Show all", parent, count, says: "shows them all", does: (clicked) => showAll(parent, clicked) });
    if (!top) return { items: seen, isOpen };

    const isMissed = (one) => isDirect(one) && isOfKind(one) && isNew(one) && !(whole && isChat(one)) && !isWithin(one.name, top.name);
    const archived = inArchive(known, (one) => mustSee(one) && !(whole && isChat(one)), top.name).filter(({ name }) => isWithin(name, top.name)).map((one) => ({ ...one, title: one.name.slice(top.name.length + 1), parent: ARCHIVE, bottom: true }));
    const archive = { id: ARCHIVE, name: "", title: "Archived", parent: top.id, header: true, bottom: true, folded: state.folded[ARCHIVE.slice(1)] ?? true, count: archived.length };
    return { isOpen, root: root.id, isShort: Boolean(hidden.get(root.id)?.isShort), items: [
      ...seen.filter((one) => one.parent !== undefined && one.id !== top.id), { ...top, title: top.name, parent: undefined, back: true, alert: known.some(isMissed) }, ...(archived.length ? [archive, ...archived] : []),
    ] };
  }

  /** Whether what a row has inside is seen. The way to the conversation on the screen is open, unless it was closed since it is there. */
  const opensWith = (isOpen) => (item) => {
    if (item.header) return !item.folded;
    if (item.back) return true;
    const { open, channel } = state.unfolded[item.id] ?? {};
    return open || (isOpen(item) && (open === undefined || channel !== state.channel));
  };

  /** The channels go first, and then the views of the plugins, which are at the left until the person takes them to the other side. */
  const tabsAt = (where) => [...(where === "left" ? [{ title: "Channels" }] : []), ...app.views().filter((one) => isTab(one) && !isCenter(one) && (whole ? "left" : state.sides[one.path] ?? "left") === where)
    .map(({ path, title }) => ({ path, title: app.view(path).title || line(title) }))];

  /** The channels of a side, or the view of a plugin that it shows. */
  function listed(where, visible) {
    const all = tabsAt(where);
    const { path } = all.find((tab) => tab.path === state.tabs[where]) ?? all[0] ?? {};
    const { items, isOpen = () => false, isShort = false, loaded, error = "" } = path ? app.view(path, visible) : where === "left" ? channels() : { items: [] };
    const headOf = ({ parent, status }) => path && parent === undefined && status ? `/${status}/${path}` : parent;
    const opened = items.map((item) => path ? channelIn(item) : item.id);
    const marked = items.map((item, i) => ({ ...item, view: path, parent: headOf(item), failed: app.hasFailed(opened[i]), unseen: opened.indexOf(opened[i]) === i ? app.unseen(opened[i]) : 0 })); // two rows can open the same one
    const heads = [...Map.groupBy(items.filter((item) => headOf(item) !== item.parent), headOf)]
      .map(([id, { length: count, 0: { status: title } }]) => ({ id, name: "", title, header: true, view: path, folded: Boolean(state.folded[id.slice(1)]), count }));
    const rows = tree([...marked, ...heads], opensWith(isOpen));
    return {
      path, isOpen, isShort, failed: Boolean(error), note: error || (path && !rows.length ? loaded ? "Nothing here yet" : "…" : ""), rows: whole && where === "left" ? around(rows) : rows,
      tabs: all.length > (where === "right" ? 0 : 1) ? all.map((tab) => ({ ...tab, current: tab.path === path, news: tab.path !== path && isNewIn(tab.path) })) : [],
    };
  }

  const centerOpen = () => state.center?.path ?? state.beside?.path ?? viewOf(app.views().filter(isCenter), app.placeName(state.channel))?.path;

  /** The link of a view that opens in the center. While a wiki is open, its pages go below it. */
  function linkRows({ path, title, icon, kind }) {
    const link = { id: `link ${path}`, apart: "link", name: "", title: line(title), icon, link: path, news: isNewIn(path), says: "opens it", does: () => view(path) };
    if (kind !== "pages" || centerOpen() !== path || !pages) return [link];
    const { pages: all = [] } = app.view(path, true);
    return [{ ...link, adds: pages.add }, ...pageRows(app, { top: link.id, pages: all, naming: pages.naming() })];
  }

  const person = () => ({ id: "me", apart: "me", name: "", title: state.person, says: "shows what you can do here", does(clicked) { side = { where: "left", id: "me", clicked, choosing: [{ items: mineNow().flat(), chosen: 0 }] }; } });
  const mineNow = () => told ? mine().toSpliced(-1, 0, [parts.resets]) : mine();

  /** The rows of a side with what goes over and below them, which is chosen as they are: each one with what it `does`, and how the line below says it. */
  const around = (rows) => [
    ...app.views().filter(isCenter).flatMap(linkRows),
    ...rows,
    person(),
  ];

  /** The conversation with an agent, over its chats: the same one that is at the left, with the last thing that the agent said there. */
  function talkWith(agent) {
    const name = `@${agent}`;
    const place = app.places().find((one) => one.name === name) ?? { id: name, name, empty: true };
    return { ...place, title: agent, part: "chat", unseen: app.unseen(place.id), text: place.count ? peek(place).by?.[agent] ?? "" : "No messages yet" };
  }

  /** The right of a whole screen: the chats of the agent of a tab, which is in `state.only`, and over them its conversation. Each row says its `part`. */
  function work() {
    const { tabs, rows: all } = workOf(app.places(), app.agents(), { only: state.only, isFolded: (part) => state.folded[part] ?? true });
    const rows = all.map((row) => row.part === "goals" && isChat(row) ? { ...row, news: isNew(row) } : row);
    const agent = tabs.find(({ current }) => current).path;
    return { tabs, rows: agent ? [talkWith(agent), ...rows] : rows, note: rows.length ? "" : agent ? `${agent} has no chats with a goal yet` : "No chats with a goal yet", failed: false, isOpen: ({ id }) => !state.center && id === state.channel };
  }

  /**
   * What a side shows. If there is more than one of its `tabs` they go above, and `onBar` says that they have the keys. `path` is the view of the one
   * that is seen, or nothing for the channels, and `note` what to say when it has no rows, or what `failed`.
   *
   * The rows inside another one go below it, with their `depth`, if it is `unfolded`. The channels go first, then the private conversations with something written, then
   * the people without one, and then the other agents. In a view, the rows with a `status` go below the `header` with its name, which can be `folded`.
   * `unseen` is how many messages of its channel are new, `failed` that one of them is a failure, and `news` says that there is something new in what a row or a tab hides. `current` is the row that is open, `chosen` is -1 while no row has the keys, and `more` says that a row has others inside.
   * With `whole` there are rows `apart` of the others: each `link` and `me`.
   * A channel with more inside than what is seen has a row below that shows the `count` of all of them. It gives the list to that channel, which is then the first row, with `back`, and with an
   * `alert` if there is something new in a private conversation, which is not seen there. The rows at the `bottom` do not move with the others, and `isShort` says that grow() has more.
   * A row with `naming` is a field to write a name, in the place of the one that gets it.
   * @param {"left" | "right"} where
   * @param {boolean} [visible] whether it can be seen now. A view that cannot is not asked for
   */
  function sidebar(where, visible = false) {
    const focused = side?.where === where;
    if (told) return arrangedAt(where, visible || focused, focused);
    const { tabs, path, rows, isOpen, isShort = false, note, failed } = whole && where === "right" ? work() : listed(where, visible || focused);
    const at = (is) => rows.findIndex(is);
    if (focused && side.naming) {
      const named = at(({ id }) => id === side.naming.id);
      rows.splice(named < 0 ? rows.length : named, 1, { id: NAMING, name: "", title: "", depth: rows[named]?.depth, naming: side.naming });
    }
    const center = centerOpen();
    const current = rows.findLastIndex((row) => center ? row.link === center || (row.apart === "page" && row.id === state.channel) : !row.header && !row.naming && !row.apart && isOpen(row));
    const found = at(({ id }) => id === side?.id);
    const onBar = focused && tabs.length > 0 && (side.id === BAR || (found < 0 && rows.every(({ apart }) => apart)));
    const first = at(({ header, apart, part }) => part || (!header && !apart));
    const chosen = focused && !onBar ? [found, current, first, 0].find((one) => one >= 0) : -1;
    const asks = rows.some((row) => row.naming); // a side with a field has to be seen
    return { tabs, path, focused, asks, onBar, note, failed, rows, isShort, current, held: focused && Boolean(side.held), chosen };
  }

  // ─── The parts that the person puts there ──────────────────────────────────────────────────────

  const parts = told && createParts({ app, edit, redraw, told, adds: (id) => [
    id === "channels" && { title: "New channel…", is: "create", run: () => seek("#") },
    id === "direct" && { title: "Write to somebody…", is: "create", run: () => seek("@") },
    parts.all().find((one) => one.id === id)?.kind === "pages" && { title: "New page", is: "create", run() {
      pages.add();
      redraw();
    } },
  ] });
  const { groupsAt, openIn, alone } = told ? createLists({ app, parts, channels: (kind) => channels(false, kind), tree: (items, isOpen) => tree(items, opensWith(isOpen)), work, isNew, isChat, calls, go, view, pages, renaming: () => side?.naming && side.part, centerOpen }) : {};

  /** What a side shows with the parts of the person, by `groups` as lists.js says, and all of it in one list of `rows`, in the order in which it is seen. The title of a part is a row too. */
  function arrangedAt(where, visible, focused) {
    const groups = groupsAt(where, visible);
    if (focused && side.naming && groups.length) {
      const group = groups.find(({ rows }) => byId(rows, side.naming.id)) ?? groups.find(({ front }) => front === side.part) ?? groups.at(-1);
      const at = group.rows.findIndex(({ id }) => id === side.naming.id);
      group.rows.splice(at < 0 ? group.rows.length : at, 1, { id: NAMING, name: "", title: "", depth: group.rows[at]?.depth, naming: side.naming });
    }
    const rows = [...groups.flatMap((group) => [...group.heads, ...group.rows]), ...(where === "left" ? [person()] : [])];
    const current = rows.indexOf(openIn(groups, () => groupsAt(where === "left" ? "right" : "left", false)));
    const found = rows.findIndex(({ id }) => id === side?.id);
    const chosen = focused ? [found, current, 0].find((one) => one >= 0 && one < rows.length) ?? -1 : -1;
    return {
      groups, tabs: [], rows, focused, current, chosen, onBar: false, note: "", failed: false, isShort: groups.some(({ isShort }) => isShort), asks: rows.some(({ naming }) => naming),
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
  const sideOf = (id) => ["left", "right"].find((where) => rowIn(where, id));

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
    const seen = tree(items, waits ? () => true : opensWith(isOpen));
    const all = waits ? [...app.places().filter(keeperOf), ...seen, ...workOf(app.places(), app.agents(), { isFolded: () => false }).rows.filter(isChat)] : seen;
    const at = all.findIndex(({ id }) => id === state.channel);
    const others = [...all.slice(at + 1), ...all.slice(0, Math.max(at, 0))];
    return (step > 0 ? others : others.reverse()).find((one) => !one.empty && !one.header && !one.does && (!waits || calls(one)))?.id;
  }

  // ─── What is done with it ──────────────────────────────────────────────────────────────────────

  const isBare = (where) => Boolean(told) && !parts.now()[where].length;
  /** Gives the keys to a sidebar, on a row. Without one, on the one that is open, or in what can be shown in a side that has nothing. */
  function enter(where, id) { side = { where, id, ...(id === undefined && isBare(where) && { choosing: [{ items: parts.door(where).flat(), chosen: 0 }] }) }; }

  /** Shows another tab, which takes the keys. */
  function choose(where, path) {
    enter(where, BAR);
    if (whole && where === "right") return void (state.only = path);
    state.tabs[where] = path;
    if (path) app.refresh(path);
  }

  /** Opens the field for another name of the channel that has an id. */
  function askName(where, id) {
    let part; // what has to be seen for it, when no side shows that channel
    if (told) {
      const from = sideOf(id);
      if (!from) part = app.placeName(id).startsWith("@") ? "direct" : "channels";
      where = from ?? ["left", "right"].find((one) => parts.places()[one].flat().includes(part)) ?? "left";
    }
    const start = app.placeName(id).replace(/^[@#]/, "").split("/").at(-1);
    const back = side?.naming ? side.naming.back : side;
    const save = (name) => {
      if (name === start) return true;
      state.notice = "";
      return edit("PATCH /channels/:channel", { channel: id, name });
    };
    side = { where, id: NAMING, part, naming: { id, start, hint: "new name", back, save } };
    state.notice = "";
  }

  /** Does an action of a view, for the person. One with a `confirm` asks it before, and unless it `stays` the sidebar gives up the keys. */
  function act(view, action, stays) {
    const { title, confirm: key, path, input } = action;
    if (key) {
      const items = [{ title, key, run: () => act(view, { ...action, confirm: "" }, true) }, { title: "Cancel", run() {} }];
      side = { ...(side ?? { clicked: true }), choosing: [...side?.choosing ?? [], { items, chosen: 0, asks: true }] };
      return;
    }
    if (!stays) side = undefined;
    state.notice = "";
    if (typeof action.open === "string") return void opens()(action.open);
    if (action.save) return void download(path, input);
    const show = action.open && opens(); // before the path answers: a browser opens a tab only while the press lasts
    edit(path, input).then((output) => {
      show?.(addressOf(output?.open));
      if (Number.isInteger(output?.join)) go(output.join);
      if (view) app.refresh(view);
    });
  }

  const opened = ({ unfolded, folded }) => unfolded || folded === false;
  function unfold({ id, header, back }, open) {
    if (back) goBack(id);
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
    const { id, does, view, header, more, apart, actions = [] } = row;
    if (header || (view && clicked && more && !actions[action])) unfold(row, !opened(row));
    else if (actions[action]) act(view, actions[action], stays || action > 0);
    else if (view) goInside(row);
    else {
      if (!stays && !row.stays) side = undefined;
      if (apart !== "favorite") state.favorite = undefined;
      if (does) return does(clicked);
      const has = clicked && more && !apart && !row.back;
      if (has && id === state.channel && !centerOpen()) return unfold(row, !opened(row)); // a click on the open one folds what is inside
      if (has && state.unfolded[id]?.open === false) delete state.unfolded[id]; // and one that opens it shows that again
      go(id);
    }
  }

  /** What the mouse does with a row: with `index` it was dropped before that one, and with `pins` over the title. In a view, `action` is the number of another one. */
  function click(where, id, { index, pins, action = 0 } = {}) {
    const { rows } = sidebar(where);
    const row = byId(rows, id);
    if (side || (row?.view && !row.header)) enter(where, id);
    if (pins) moving.pin(row, true);
    else if (index !== undefined && row && !row.view && (!row.apart || row.apart === "favorite")) moving.drop(rows, row, index);
    else if (row) open(row, { clicked: true, action });
  }

  const moving = createMoving({ edit, channels: () => channels(true).items, pins: !told });

  /** Moves what is held: a channel up or down, or a view to the other side. False if the key is not for that. */
  function move(key, { path, rows, chosen, onBar }) {
    const { where } = side;
    const row = rows[chosen];
    if (onBar && ACROSS[key] && key !== where) {
      state.sides[path] = key;
      delete state.tabs[where];
      choose(key, path);
      side.held = true;
    }
    if (onBar) return Boolean(ACROSS[key]);
    if (STEP[key]) moving.step(rows, row, STEP[key]);
    return Boolean(STEP[key]);
  }

  /** Where an arrow goes from where the keys are, in the order in which it is seen: the tabs are over the list. */
  function nextStop(shown, step) {
    const after = shown.rows[shown.chosen + 1];
    if (shown.isShort && step > 0 && (after?.bottom || after?.apart)) grow();
    const { tabs, rows } = sidebar(side.where);
    const stops = rows.map(({ id }) => id);
    if (tabs.length) stops.splice(rows.findLastIndex(({ apart }) => apart === "link" || apart === "page") + 1, 0, BAR);
    return stops[(stops.indexOf(side.id) + step + stops.length) % stops.length];
  }

  /** The options of a row, for a menu or for the drawer. Without a side, the ones of a channel, that can be out of sight. */
  function options(shown, id) {
    return [...(shown ? [] : modesOf(id)), ...rowOptions(shown, id)];
  }

  function rowOptions(shown, id) {
    const where = shown ?? "left";
    const row = shown ? rowIn(where, id) : rowOf(id);
    if (row?.apart === "me") return mineNow();
    if (row?.apart === "part") return parts.options(row.of);
    if (row?.apart === "favorite") return rowOptions(undefined, row.channel);
    if (row?.adds) return [[{ title: "New page", is: "create", run: row.adds }]];
    if (!row || row.naming || row.does || row.empty) return []; // nothing was written yet to that person
    const { name, title, header, folded, progress } = row;
    const keeper = keeperOf(row);
    const isPage = keeper?.kind === "pages";
    const ask = (path, input) => () => edit(path, { channel: id, ...input });
    const drawn = (one) => ({ ...one, ...(one.inside ? { inside: one.inside.map(drawn) } : { run() { one.run(); redraw(); } }) });
    const inside = row.more && !row.back && { title: "See what is inside", is: "inside", run() {
      if (!shown) delete state.tabs[where]; // a view hides the channels
      unfold(row, true);
      enter(where, id);
    } };
    const away = awayOptions(app.me(), (bridge) => edit("PUT /agents/:name/away", { name: app.me().name, bridge }));
    const places = app.hosts(id);
    const groups = () => [
      [{ title: "Open", is: "open", run: () => shown ? click(where, id) : go(id) }, inside, told ? parts.favorite(id) : canPin(row) && { title: row.pinned ? "Unpin" : "Pin", is: "pin", run: () => moving.pin(row, !row.pinned) }],
      [progress?.state === "working" && { title: "Stop it", is: "stop", run: ask("DELETE /channels/:channel/turn") }, progress && progress.state !== "archived" && { title: "Archive it", is: "archive", run: ask("POST /channels/:channel/archive") }],
      [{ title: "Notify me of", is: "alerts", inside: levelOptions(row, (level) => ask("PUT /channels/:channel/subscription", { level })()) }, away.length > 0 && { title: "If I do not see it, tell me", is: "away", inside: away }, places.length > 0 && { title: "Run it in", is: "host", inside: places }],
      row.agents && !isPage ? agentOptions(row.agents, app.agents(), (agent, level) => ask("PUT /channels/:channel/subscription", { agent, level })()) : [],
      [
        (row.more || row.back) && !isPage && { title: "Search inside…", is: "find", run: () => seek({ inside: id }) },
        !progress && { title: `New ${isPage ? "page" : "channel"} inside…`, is: "create", run: () => isPage ? askPage({ inside: id }) : seek(`${name}/`) },
        canRename({ ...row, listed: isPage ? name !== `#${keeper.channel}` : row.listed }) && { title: "Rename…", is: "rename", run: () => retitled(id) || (isPage ? askPage({ renames: id, start: title }) : askName(where, id)) },
        isPage && name !== `#${keeper.channel}` && { title: row.status === "archived" ? "Bring it back" : "Archive it", is: "archive", run: ask("PATCH /channels/:channel", { status: row.status === "archived" ? "" : "archived" }) },
        ...[isPage && copies?.(id)].filter(Boolean).map((run) => ({ title: "Copy the page", is: "copy", run })),
        changes?.has(row) && { title: "Changes", is: "changes", run: () => log({ ...changes.placeOf(row), title: `Changes of ${titleOf(app.views(), name)}` }) },
        !shown && !isPage && adds && { title: "Add…", is: "add", inside: adds() },
      ],
    ];
    const ofView = () => [row.actions.map((action, i) => ({ title: action.title, key: i ? action.key : "", run: () => click(where, id, { action: i }) })), [inside]];
    const all = header ? [[{ title: folded ? "Unfold" : "Fold", run: () => click(where, id) }]] : row.view ? ofView() : groups();
    return inGroups(all).map((group) => group.map(drawn));
  }

  /** The options of a row, to choose one, or only what is inside the one that `is` that. Whether it has changes is asked now, and that option comes later, at the end. */
  function choicesOf(where, id, is) {
    if (is === "add") return [{ items: adds().map((one) => ({ ...one, run() { one.run(); redraw(); } })), chosen: 0 }];
    if (is === "host" || !options(where, id).length) { // a channel that nobody wrote in yet has no other options
      const inside = app.hosts(id).map((one) => ({ ...one, run() { one.run(); redraw(); } }));
      return inside.length ? [{ items: inside, chosen: Math.max(0, inside.findIndex(({ checked }) => checked)) }] : undefined;
    }
    const { inside } = options(where, id).flat().find((one) => is && one.is === is) ?? {};
    if (inside) return [{ items: inside, chosen: Math.max(0, inside.findIndex(({ checked }) => checked)) }];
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
    const { inside, run } = level.items[level.chosen];
    if (moves(level, key, level.items.length)) return true;
    if (inside && (key === "enter" || key === "right")) choosing.push({ items: inside, chosen: Math.max(0, inside.findIndex(({ checked }) => checked)) });
    else if (key === "enter") choosing.length = 0;
    else if (level.asks || key === "left" || key === "escape") choosing.pop();
    if (!choosing.length) side = clicked || (key !== "enter" && !sidebar(side.where).rows.length) ? undefined : { ...side, choosing: undefined };
    if (key === "enter" && !inside) run();
    return true;
  }

  /**
   * What a key does in a sidebar: Up and Down choose, Right goes into a row and Left goes back, Enter opens the conversation and gives the keys to
   * the text, and Space opens it and stays where it is. False if it is for the text, and then the sidebar gives up the keys.
   */
  function press(key) {
    if (side.choosing) return pressChoice(key);
    if (side.naming) return true;
    if (parts?.carried()) return carry(key);
    const { where } = side;
    side.says = "";
    const shown = sidebar(where);
    const { tabs, path, rows, chosen, onBar, held } = shown;
    const row = rows[chosen];
    const enters = key === "enter" || key === " ";
    const action = row?.actions?.find((one) => one.key === key);

    side.id = onBar ? BAR : row?.id; // it can change place now
    if (!key || key.startsWith("ctrl+")) { // an empty one is a shortcut that the person left
      if (key === "ctrl+o" && row) side.choosing = choicesOf(where, row.id);
      else if (key === "ctrl+r" && row && canRename(row)) retitled(row.id) || askName(where, row.id);
    } else if (key === "tab") enter(where === "left" ? "right" : "left");
    else if (!onBar && !row) return leave();
    else if (held) {
      if (!move(key, shown)) side.held = false;
    } else if (STEP[key]) side.id = nextStop(shown, STEP[key]);
    else if (row?.apart === "part" && [" ", app.master()].includes(key)) Object.assign(side, { held: true, says: parts.take(row.of) });
    else if (row?.apart === "part" && resize && ROWS[key]) row.front && row.folded === false && resize(row.of, ROWS[key]);
    else if (row?.apart === "whose" && ACROSS[key]) state.only = (row.tabs[row.tabs.findIndex(({ current }) => current) + ACROSS[key]] ?? row.tabs.find(({ current }) => current)).path;
    else if (row?.apart === "part" && ACROSS[key] && row.front && row.folded !== undefined && row.folded === (key === "right")) row.does();
    else if (key === app.master() && (onBar ? path && !whole : moving.canMove(row))) side.held = true;
    else if (onBar && ACROSS[key]) {
      const tab = tabs[tabs.findIndex(({ current }) => current) + ACROSS[key]];
      if (tab) choose(where, tab.path);
    } else if (onBar && enters) side.id = undefined;
    else if (onBar) return leave();
    else if (enters) open(row, { stays: key === " " });
    else if (key === "right" && row.apart === "part" && row.folded === false) side.id = shown.groups.find(({ front }) => front === row.of).rows[0]?.id ?? row.id;
    else if (key === "right") goInside(row);
    else if (key === "left") {
      if (opened(row)) unfold(row, false);
      else side.id = row.depth ? row.parent : tabs.length ? BAR : headIn(shown, row) ?? row.id;
    } else if (action) act(row.view, action, true);
    else return leave();
    return true;
  }

  /** The title of the part that has a row. */
  const headIn = ({ groups = [] }, row) => { const front = groups.find(({ rows }) => rows.includes(row))?.front; return front && headOf(front); };

  function leave() {
    side = undefined;
    return false;
  }

  /** What the keys do on a row, for the line below. */
  function waysOf(row) {
    if (row.apart === "part") return [...hints({ enter: row.says, space: "takes it", ...(resize && row.front && row.folded === false && { "+ -": "more or fewer rows" }) }), ...shortcuts.hintsOf("Sidebars", "options")];
    if (row.apart === "whose") return hints({ "left right": "change the tab" });
    if (row.does) return [...hints({ enter: row.says }), ...(row.apart === "favorite" ? shortcuts.hintsOf("Sidebars", "options") : [])];
    if (row.header) return hints({ enter: row.folded ? "unfolds it" : "folds it" });
    const [opens, stays, menu, rename] = shortcuts.hintsOf("Sidebars", "enter", "space", "options", "rename");
    return [...(row.view ? hintsOfActions(row.actions) : [opens, stays]), options(side.where, row.id).length > 0 && menu, canRename(row) && rename].filter(Boolean);
  }

  return {
    sidebar,
    /** Whether there is something new at each side, for a UI that hides it. */
    news() {
      if (told) return Object.fromEntries(["left", "right"].map((where) => [where, groupsAt(where, false).some(({ news }) => news)]));
      const at = app.places().filter((one) => isNew(one) && !(whole && isChat(one))).map((one) => state.sides[keeperOf(one)?.path] ?? "left");
      return { left: at.includes("left"), right: at.includes("right") || (whole && app.places().some((one) => isChat(one) && calls(one))) };
    },
    press,
    choose,
    isOpen: () => Boolean(side),
    where: () => side?.where,
    parts, alone,
    /** Whether the person left a side without any part. */
    isBare,
    close() {
      if (parts?.carried()) parts.leave(true);
      side = undefined;
    },
    /** What there is to choose in the drawer: the options of a row, or what an action asks before it is done. */
    question() {
      const { items, chosen } = side?.choosing?.at(-1) ?? {};
      return items && { items: items.map(({ title, key = "", checked, inside }) => ({ title: `${checked ? "✓ " : ""}${title}${inside ? " ›" : ""}`, help: key })), chosen };
    },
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
    act,
    enter,
    /** Shows what a row has inside, or not. */
    unfold(where, id) {
      const row = rowIn(where, id);
      if (row) unfold(row, !opened(row));
    },
    grow,
    askName,
    leaveName() { side = side?.naming?.back; },
    naming: () => side?.naming,
    click,
    /** The part where the keys are, what there is to know of the chosen row, and what they do there. */
    hints() {
      const { where, choosing, naming } = side;
      if (parts?.carried()) return { part: parts.titleOf(parts.carried().id), info: side.says, ways: hints({ "up down": "move it", "left right": "change the sidebar", enter: "leaves it", escape: "cancels" }) };
      if (choosing) return { part: choosing.at(-1).asks ? "Are you sure?" : "Options", ways: hints({ enter: "chooses", "up down": "move", escape: "goes back" }) };
      if (naming) return { part: "Another name", ways: hints({ enter: "renames it", escape: "cancels" }) };
      const shown = sidebar(where); // not before: the options of the channel on the screen are of no side
      const { path, rows, chosen, held, onBar } = shown;
      const row = rows[chosen];
      const part = told ? byId(rows, headIn(shown, row))?.title ?? row?.title ?? "" : where === "right" ? "Work" : path ? line(app.view(path).title) : "Channels";
      if (held) return { part, ways: hints({ ...(onBar ? { "left right": "take it to that side" } : { "up down": "move it" }), enter: "leaves it" }) };
      if (onBar) return { part, ways: hints({ "left right": "change the tab", down: "goes in" }) };
      return row ? { part, info: row.view ? row.text : channelText(row), ways: waysOf(row) } : { part, ways: [] };
    },
  };
}
