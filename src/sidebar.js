/**
 * The sidebars of every UI: what each one shows, and what the keys and the mouse do in them. The functions of a UI only draw it.
 *
 * The browser loads this file too, so it cannot use anything of Bun.
 */

import { canRename, optionsOf } from "./options.js";
import { hasTask, workOf } from "./jobs.js";
import { channelIn, line, viewOf } from "./view.js";

/** The places of an app with the people first. Who has no conversation with the person yet is `empty`, and has their name as the id. */
export function withPeople(app) {
  const places = app.places();
  const people = app.agents().filter(({ name, model }) => !model && name !== app.state.person).map(({ name }) => `@${name}`);
  const isWithPerson = ({ name }) => people.includes(name.split("/")[0]);
  const missing = people.filter((name) => !places.some((one) => one.name === name)).map((name) => ({ id: name, name, empty: true }));
  const depth = ({ name }) => name.split("/").length;
  return [...places.filter(isWithPerson), ...missing, ...places.filter((one) => !isWithPerson(one))].sort((a, b) => depth(a) - depth(b));
}

const BAR = Symbol("bar"); // the tabs of a sidebar, instead of the id of a row
const NAMING = Symbol("naming"); // the row where a name is written

/**
 * @param {object} options
 * @param {any} options.app
 * @param {(channel: number) => void} options.go opens a channel
 * @param {(path: string, input: object) => Promise<any>} options.edit asks the gateway for a change, and says what went wrong
 * @param {(text: string) => void} [options.tell] says for a moment that something is done
 * @param {(start: string) => void} [options.seek] opens the field of the place
 * @param {() => void} [options.redraw]
 * @param {boolean} [options.nested] whether what a row has inside goes below it, instead of one level at a time, in a list without statuses
 * @param {boolean} [options.whole] whether the left also has the links of the views that open in the center, the search and the person, and the right only has the work of the agents
 * @param {(path: string) => void} [options.view] opens a view in the center, and then the ones for it are links. The one that is there is in `state.center`
 * @param {() => import("./options.js").Option[][]} [options.mine] what the person can do with their session
 */
export function createSidebars({ app, go, edit, tell = () => {}, seek = () => {}, redraw = () => {}, nested = false, whole = false, view, mine = () => [] }) {
  const { state } = app;
  let side; // the sidebar that has the keys: `where` is left or right, `above` the id of the row it is inside, or null for the first level, `id` the chosen row, `held` whether the arrows move it, `asking` the action that waits for a yes, `choosing` the options of a row, one level after the other, `clicked` whether the mouse asked for them, so the keys go back to the text after, and `naming` the field that is open in it

  state.folded ??= {}; // the statuses that this screen folded or unfolded, by name
  state.unfolded ??= {}; // the rows that this screen opened or closed to see what they have inside, by id
  state.tabs ??= {}; // the view that each side shows, by its path. Without one, its channels
  state.sides ??= {}; // where the person took each view, by its path

  /** The channels of the left, or the private conversations of the right, as the rows of a view. Nested, the left has both, first the channels, and the right only has views. The one on the screen, and the ones it is in, are open, and `level` is the one to show for it: what it has inside, or where it is. */
  function channelsAt(where) {
    const known = nested ? withPeople(app).sort((a, b) => Number(isDirect(a)) - Number(isDirect(b))) : app.places();
    const places = state.channel === null || known.some(({ id }) => id === state.channel) ? known : [...known, { id: state.channel, name: app.placeName(state.channel) }];
    const all = places.filter(({ name, task }) => sideOf(name) === where && !keeperOf({ name }) && !(whole && hasTask({ task }))); // those are in their own view
    const here = `${app.placeName(state.channel)}/`;
    const items = all.map((item) => {
      const [parent] = all.filter(({ name }) => item.name.startsWith(`${name}/`)).sort((a, b) => b.name.length - a.name.length);
      return { ...item, title: item.name.slice(parent ? parent.name.length + 1 : 0), parent: parent?.id };
    });
    const shown = items.find(({ id }) => id === state.channel);
    const level = items.some(({ parent }) => shown && parent === shown.id) ? shown.id : shown?.parent ?? null;
    return { items, level, isOpen: ({ name }) => here.startsWith(`${name}/`) };
  }

  const isDirect = ({ name }) => name.startsWith("@");
  const sideOf = (name) => isDirect({ name }) && !nested ? "right" : "left";
  /** The view where a channel is shown. One that this screen shows nowhere keeps none, so its channels stay with the others. */
  const keeperOf = ({ name }) => viewOf(app.views().filter((one) => isCenter(one) || isTab(one)), name);
  const isNewIn = (path) => app.places().some((one) => isNew(one) && keeperOf(one)?.path === path);
  const isCenter = ({ place: at }) => Boolean(view) && at === "center";
  const isNew = ({ id }) => app.unseen(id) > 0;

  /** A list whose place is the centre is also a tab, while the channel that it keeps is there. */
  const isTab = ({ kind = "list", place, channel }) => kind === "list" && (place !== "center" || app.places().some(({ name }) => name === `#${channel}`));

  /** The channels go first, and then the views of the plugins, which are at the left until the person takes them to the other side. */
  const tabsAt = (where) => [...(nested && where === "right" ? [] : [{ title: where === "left" ? "Channels" : "Private" }]), ...app.views().filter((one) => !isCenter(one) && isTab(one) && (whole ? "left" : state.sides[one.path] ?? "left") === where).map(({ path, title }) => ({ path, title: app.view(path).title || line(title) }))];

  /** The rows of a side with what goes over and below them, which is chosen as they are. */
  function around(rows) {
    const links = app.views().filter(isCenter).map(({ path, title, icon }) => ({ id: `link ${path}`, apart: "link", name: "", title: line(title), icon, link: path, news: isNewIn(path) }));
    return [...links, { id: "search", apart: "search", name: "", title: "Go to or create…" }, ...rows, { id: "me", apart: "me", name: "", title: state.person }];
  }

  /** The view that a side shows, or nothing for its channels. */
  function pathAt(where) {
    const all = tabsAt(where);
    return (all.find(({ path }) => path === state.tabs[where]) ?? all[0])?.path;
  }
  const isEmpty = (where) => whole && where === "right" ? !app.places().some(hasTask) : !tabsAt(where).length;
  /** Where a side is: it only goes to the level of the conversation on the screen while it does not have the keys. */
  const levelAt = (where) => nested ? null : side?.where === where ? side.above : pathAt(where) ? null : channelsAt(where).level;

  /** Whether what a row has inside is seen. The way to the conversation on the screen is open, unless it was closed since it is there. */
  function isUnfolded(item, isOpen) {
    const { open, channel } = state.unfolded[item.id] ?? {};
    return open || (isOpen(item) && (open === undefined || channel !== state.channel));
  }

  function unfold({ id }, open) { state.unfolded[id] = { open, channel: state.channel }; }

  /** The right of a whole screen: the tasks of the agent of a tab, which is in `state.only`, as sidebar() says it. Each row says its `part`. */
  function workSide() {
    const { tabs, rows } = workOf(app.places(), app.agents(), { only: state.only, folded: state.folded.archived });
    const focused = side?.where === "right";
    const onBar = focused && (side.id === BAR || !rows.length);
    const current = state.center ? -1 : rows.findIndex(({ id }) => id === state.channel);
    const found = rows.findIndex(({ id }) => id === side?.id);
    return { tabs, rows, focused, onBar, note: "", failed: false, current, held: false, chosen: focused && !onBar ? Math.max(found < 0 ? current : found, 0) : -1 };
  }

  /**
   * What a side shows. If there is more than one of its `tabs` they go above, and `onBar` says that they have the keys. `path` is the view of the one
   * that is seen, or nothing for the channels, and `note` what to say when it has no rows, or what `failed`.
   *
   * Then only one level of it, below the row where it is, `above`, which is `open` if it is the conversation on the screen: the level of that one, or while it has the keys the one where they took it.
   * Its `rows` are the pinned statuses, the ones without a status and the other statuses, each one with its rows below, and then, at the end
   * of the column, the one of who is working and the folded ones, which only show the conversation on the screen. `bottom` is where these
   * start, or -1. `unseen` is how many messages of its channel are new, `failed` that one of them is a failure, and `news` says that there is something new in what a row or a tab hides, or out of the level that `above` is for. `current` is the row that is open, `chosen` is -1 while no row has the keys, and `more` says that a row has others inside.
   * When they are `nested` there is no `above`: the rows inside another one go below it, with their `depth`, if it is `unfolded`. And the channels
   * are one list without their statuses, and below them the people, also the ones with nothing written yet, and the agents. The right has only views, and no `tabs` without them.
   * With `whole` there are rows `apart` of the others: each `link`, the `search` and `me`.
   * A row with `naming` is a field to write a name, in the place of the one that gets it or where the new one will be.
   * @param {"left" | "right"} where
   * @param {boolean} [visible] whether it can be seen now. A view that cannot is not asked for
   */
  function sidebar(where, visible = false) {
    if (whole && where === "right") return workSide();
    const all = tabsAt(where);
    const path = pathAt(where);
    const newsOf = (tab) => tab ? isNewIn(tab) : app.places().some((one) => sideOf(one.name) === where && !keeperOf(one) && isNew(one));
    const tabs = all.length > (nested && where === "right" ? 0 : 1) ? all.map((tab) => ({ ...tab, current: tab.path === path, news: tab.path !== path && newsOf(tab.path) })) : [];
    const focused = side?.where === where;
    const { items: listed, level = null, isOpen = () => false, loaded, error = "" } = path ? app.view(path, visible || focused) : channelsAt(where);
    const opened = listed.map((item) => path ? channelIn(item) : item.id);
    const items = listed.map((item, i) => ({ ...item, unseen: opened.indexOf(opened[i]) === i ? app.unseen(opened[i]) : 0, failed: app.hasFailed(opened[i]) })); // two rows can open the same one
    const newIn = (id) => items.some((item) => item.parent === id && (item.unseen > 0 || newIn(item.id)));
    const isWithin = ({ id, parent }, row) => id === row.id || (parent != null && isWithin(items.find((one) => one.id === parent), row));
    const parents = new Set(items.map(({ parent }) => parent));
    const above = nested ? undefined : items.find(({ id }) => id === (focused ? side.above : level) && parents.has(id)); // what was inside can be gone
    const childrenOf = (id) => items.filter(({ parent }) => parent === id).map((item) => ({ ...item, view: path, more: parents.has(item.id), news: newIn(item.id) }));
    const inside = childrenOf(above?.id);
    /** A row, and what it has inside if it is nested. */
    const withInside = (item, depth = 0) => {
      const unfolded = item.more && isUnfolded(item, isOpen);
      return [{ ...item, depth, unfolded }, ...(unfolded ? childrenOf(item.id) : []).flatMap((child) => withInside(child, depth + 1))];
    };
    const wholes = (list) => nested ? list.flatMap((item) => withInside(item)) : list;
    const known = app.statuses();
    const others = new Set(inside.map(({ status }) => status).filter((status) => status && !known.some(({ name }) => name === status)));
    const statuses = [...known, ...[...others].map((name) => ({ name }))];
    const keyOf = ({ name }) => [name, path, above?.id].filter((part) => part !== undefined).join("/"); // each view and each level folds its own
    const isFolded = (status) => state.folded[keyOf(status)] ?? Boolean(status.collapsed);
    const isLow = (one) => one.busy || isFolded(one);
    const groups = (wanted) => statuses.filter(wanted).flatMap((status) => {
      const [found, folded] = [inside.filter((item) => item.status === status.name), isFolded(status)];
      const header = { ...status, id: `/${keyOf(status)}`, title: status.name, header: true, view: path, folded, count: found.length };
      if (folded) header.news = found.some((item) => item.unseen > 0 || item.news);
      if (path) Object.assign(header, { key: undefined, pinned: undefined }); // they are for the channels
      return found.length ? [header, ...wholes(folded ? found.filter(isOpen) : found)] : [];
    });
    const list = nested && !path ? wholes(inside) : [...groups((one) => one.pinned && !isLow(one)), ...wholes(inside.filter(({ status }) => !status)), ...groups((one) => !one.pinned && !isLow(one)), ...groups(({ busy }) => busy), ...groups((one) => !one.busy && isFolded(one))];
    const rows = whole && where === "left" ? around(list) : list;
    const naming = focused ? side.naming : undefined;
    if (naming) {
      const at = rows.findIndex((row) => naming.id === undefined ? row.header && isLow(row) : row.id === naming.id);
      rows.splice(at < 0 ? rows.length : at, at < 0 || naming.id === undefined ? 0 : 1, { id: NAMING, name: "", title: "", naming });
    }

    const current = rows.findLastIndex((row) => state.center ? row.link === state.center.path : !row.header && !row.naming && !row.apart && isOpen(row));
    const found = rows.findIndex(({ id }) => id === side?.id);
    const bottom = rows.findIndex(({ header, busy, folded }) => header && (busy || folded));
    const onBar = focused && tabs.length > 0 && (side.id === BAR || (!list.length && found < 0));
    const note = error || (path && !list.length ? loaded ? "Nothing here yet" : "…" : "");
    return {
      tabs, path, focused, onBar, note, failed: Boolean(error), above: above && { ...above, news: above.unseen > 0 || items.some((item) => item.unseen > 0 && !isWithin(item, above)), open: above.id === state.channel && !path }, up: items.find(({ id }) => id === above?.parent), rows, bottom, current, held: focused && Boolean(side.held),
      chosen: focused && !onBar ? Math.max(0, [found, current, rows.findIndex(({ header, apart }) => !header && !apart)].find((at) => at >= 0) ?? 0) : -1,
    };
  }

  /** Opens the field for the name of a new status, or for another name of the channel that has an id. */
  function askName(where, id) {
    const start = id === undefined ? "" : app.placeName(id).replace(/^[@#]/, "").split("/").at(-1);
    side = { where, above: levelAt(where), id: NAMING, naming: { id, start, hint: id === undefined ? "new status" : "new name", back: side?.naming ? side.naming.back : side } };
    state.notice = "";
  }

  /** Without a name nothing happens, and with an error the field stays as it is. */
  async function giveName(text) {
    const { naming } = side ?? {};
    const name = text.trim();
    if (!name || !naming || naming.sent) return;
    if (name === naming.start) return leaveName();
    state.notice = "";
    if (naming.id === undefined && app.statuses().some((status) => status.name === name)) {
      state.notice = `there is already a status called ${name}`;
      return;
    }
    naming.sent = true;
    const output = await (naming.id === undefined ? edit("PUT /statuses/:name", { name }) : edit("PATCH /channels/:channel", { channel: naming.id, name }));
    naming.sent = false;
    if (!output) return;
    if (side?.naming === naming) leaveName();
    if (naming.id === undefined) tell(`${name} is created, and it is seen here when a channel has it`);
  }

  function leaveName() { side = side?.naming?.back; }

  /** The people and the agents have an order of their own. */
  const canMove = (row) => !row.apart && !row.part && (!isDirect(row) || row.parent !== undefined);
  const siblings = (rows, row) => rows.filter((one) => !one.apart && one.parent === row.parent && isDirect(one) === isDirect(row));

  const fold = ({ id }, folded) => { state.folded[id.slice(1)] = folded; };

  /**
   * Puts a row before the one at an index, or at the end. A channel gets the status it falls in.
   * @param {any[]} rows
   * @param {any} row
   * @param {number} index
   */
  function place(all, row, to) {
    if (nested && !canMove(row)) return;
    const rows = nested ? siblings(all, row) : all; // it goes among the ones of its level
    const index = nested ? rows.filter((one) => all.indexOf(one) < to).length : to;
    if (rows[index] === row || rows[index - 1] === row) return;
    if (nested) return void edit("PATCH /channels/:channel", { channel: row.id, before: rows[index]?.id ?? null });
    if (row.header) {
      const next = rows.slice(index).find(({ header, pinned }) => header && pinned === row.pinned);
      if (next !== row) edit("PUT /statuses/:name", { name: row.name, before: next?.name ?? null });
      return;
    }
    const [next, last] = [rows[index], rows[index - 1]];
    const into = next && !next.header ? next.status : last?.header ? last.name : last?.status;
    if (last?.header) fold(last, false);
    edit("PATCH /channels/:channel", { channel: row.id, status: into ?? "", before: next && !next.header ? next.id : null });
  }

  /** Moves a row one place up or down. A status goes over the whole one next to it. */
  function shift(all, row, step) {
    const rows = nested ? siblings(all, row) : all;
    const at = rows.indexOf(row);
    if (!row.header) {
      if (rows[at + step]) place(rows, row, step < 0 ? at - 1 : at + 2);
      return;
    }
    const same = rows.filter(({ header, pinned, folded, busy }) => header && pinned === row.pinned && folded === row.folded && !busy && !row.busy);
    const to = same.indexOf(row) + step;
    if (same[to]) edit("PUT /statuses/:name", { name: row.name, before: same[step < 0 ? to : to + 1]?.name ?? null });
  }

  /** The key of a status gives it to a channel, or takes it away. Any key on a status becomes its own. In a view it does its action. */
  function shortcut(row, key) {
    if (row.view) {
      const action = row.actions?.find((one) => one.key === key);
      if (action) act(row.view, action, true);
      return Boolean(action);
    }
    if (nested) return false; // the statuses are not seen
    const status = app.statuses().find((one) => one.key === key);
    if (row.header) edit("PUT /statuses/:name", { name: row.name, key: status?.name === row.name ? "" : key });
    else if (status) edit("PATCH /channels/:channel", { channel: row.id, status: row.status === status.name ? "" : status.name });
    return row.header || Boolean(status);
  }

  /** Gives the keys to a sidebar, on a row of the level inside another one. Without one, the level that it is showing. */
  function enter(where, above = levelAt(where), id) {
    if (isEmpty(where)) return;
    side = { where, above, id };
  }

  /** Shows another tab, which takes the keys. */
  function choose(where, path) {
    const isWork = whole && where === "right";
    if (isWork) state.only = path;
    else state.tabs[where] = path;
    side = undefined;
    side = { where, above: levelAt(where), id: BAR };
    if (path && !isWork) app.refresh(path);
  }

  /** Does an action of a view, for the person. One with a `confirm` asks it before, and unless it `stays` the sidebar gives up the keys. */
  function act(view, action, stays) {
    if (action.confirm) {
      side.asking = { view, action, no: false };
      return;
    }
    if (!stays) side = undefined;
    state.notice = "";
    edit(action.path, action.input).then((output) => {
      if (Number.isInteger(output?.join)) go(output.join);
      app.refresh(view);
    });
  }

  /** What a row that is apart does. The search always takes the keys. */
  function openApart({ id, apart, link }, stays, clicked) {
    if (apart === "me") side = { where: "left", id, clicked, choosing: [{ items: mine().flat(), chosen: 0 }] };
    else if (!stays || apart === "search") side = undefined;
    if (apart === "link") view(link);
    if (apart === "search") seek("");
  }

  /** A channel that no side has to be showing, as a row. */
  function rowOf(where, id) {
    const { items } = channelsAt(where);
    const row = items.find((one) => one.id === id);
    return row && { ...row, more: items.some(({ parent }) => parent === id) };
  }

  /** The options of a row, for a menu or for the drawer. Without a side, the ones of a channel, that can be out of sight. */
  function options(shown, id) {
    const where = shown ?? sideOf(app.placeName(id));
    const row = shown ? sidebar(where).rows.find((one) => one.id === id) : rowOf(where, id);
    if (row?.apart === "me") return mine();
    if (!row || row.naming || row.apart || row.empty) return []; // nothing was written yet to that person
    const does = {
      open: () => shown ? api.click(where, id) : go(id),
      inside: () => {
        if (!shown) delete state.tabs[where]; // a view hides the channels
        if (nested) unfold({ id }, true);
        enter(where, nested ? null : id, id);
      },
      key: () => enter(where, undefined, id),
      edit: (changes) => edit("PUT /statuses/:name", { name: row.name, ...changes }),
      alerts: (level) => edit("PUT /channels/:channel/alerts", { channel: id, level }),
      away: (bridge) => edit("PUT /agents/:name/away", { name: app.me().name, bridge }),
      create: () => seek(`${row.name}/`),
      rename: () => askName(where, id),
      stop: () => edit("DELETE /channels/:channel/turn", { channel: id }),
      archive: () => edit("POST /channels/:channel/archive", { channel: id }),
      action: (action) => api.click(where, id, { action }),
    };
    return optionsOf(row, app.me(), Object.fromEntries(Object.entries(does).map(([name, run]) => [name, (...given) => { run(...given); redraw(); }])));
  }

  /** What a key does while the options are in the drawer. */
  function optionKey(key) {
    const level = side.choosing.at(-1);
    const step = { up: -1, down: 1 }[key];
    const { inside, run } = level.items[level.chosen];
    if (step) level.chosen = (level.chosen + step + level.items.length) % level.items.length;
    else if (inside && (key === "enter" || key === "right")) side.choosing.push({ items: inside, chosen: Math.max(0, inside.findIndex(({ checked }) => checked)) });
    else if (key === "enter") {
      if (side.clicked) side = undefined;
      else side.choosing = undefined;
      run();
    } else if (key === "left" || key === "escape") {
      side.choosing.pop();
      if (!side.choosing.length) side = side.clicked ? undefined : { ...side, choosing: undefined };
    }
    return true;
  }

  function question() {
    if (side?.asking) return { items: [{ title: side.asking.action.title, help: side.asking.action.confirm }, { title: "Cancel", help: "" }], chosen: Number(side.asking.no) };
    if (!side?.choosing) return;
    const { items, chosen } = side.choosing.at(-1);
    return { items: items.map(({ title, key, checked, inside }) => ({ title: `${checked ? "✓ " : ""}${title}${inside ? " ›" : ""}`, help: key ?? "" })), chosen };
  }

  /** The arrows choose between yes and no, Enter answers, and any other key is a no. */
  function answer(key) {
    const { view, action, no } = side.asking;
    side.asking = key === "up" || key === "down" ? { view, action, no: !no } : undefined;
    if (key === "enter" && !no) act(view, { ...action, confirm: "" }, true);
    return true;
  }

  /** Where an arrow goes from where the keys are, in the order in which it is seen: the tabs are over the list. */
  function nextStop({ tabs, rows }, step) {
    const stops = rows.map(({ id }) => id);
    if (tabs.length) stops.splice(rows.findLastIndex(({ apart }) => apart && apart !== "me") + 1, 0, BAR);
    return stops[(stops.indexOf(side.id) + step + stops.length) % stops.length];
  }

  /** What a key does on the tabs. Left and Right change the one that is seen, and after the master key they take a view to that side. */
  function barKey(key, { tabs, path, rows, held }) {
    const { where } = side;
    const next = { left: -1, right: 1 }[key];
    if (next && held) {
      if (key === where) return true;
      state.sides[path] = key;
      delete state.tabs[where];
      choose(key, path);
      side.held = true;
    } else if (path && !whole && key === app.master()) side.held = !held;
    else if (held) side.held = false;
    else if (next) {
      const tab = tabs[tabs.findIndex(({ current }) => current) + next];
      if (tab) choose(where, tab.path);
    } else if (key === "enter" || key === " ") side.id = undefined;
    else if (key === "up" || key === "down") side.id = nextStop({ tabs, rows }, key === "up" ? -1 : 1);
    else {
      side = undefined;
      return false;
    }
    return true;
  }

  /**
   * What a key does in a sidebar: Up and Down choose, Right goes into a row and Left goes back, Enter opens the conversation and gives the keys to
   * the text, and Space opens it and stays where it is. False if it is for the text, and then the sidebar gives up the keys.
   */
  function press(key) {
    if (side.asking) return answer(key);
    if (side.choosing) return optionKey(key);
    if (side.naming) return true;
    const { where } = side;
    const shown = sidebar(where);
    const { tabs, path, above, up, rows, chosen: at, onBar, held } = shown;
    const row = rows[at];
    const step = { up: -1, down: 1 }[key];
    const enters = key === "enter" || key === " ";

    side.id = onBar ? BAR : row?.id; // it can change place now
    if (key.startsWith("ctrl+")) {
      if (key === "ctrl+s" && !path && !nested) askName(where);
      else if (key === "ctrl+o" && row) {
        const items = options(where, row.id).flat();
        if (items.length) side.choosing = [{ items, chosen: 0 }];
      } else if (key === "ctrl+r" && row && canRename(row)) askName(where, row.id);
      return true;
    }
    if (key === "tab") enter(where === "left" ? "right" : "left");
    else if (onBar) return barKey(key, shown);
    else if (!row) side = undefined;
    else if (step && held) shift(rows, row, step);
    else if (step) side.id = nextStop(shown, step);
    else if (!path && key === app.master() && (!nested || canMove(row))) side.held = !held;
    else if (held) side.held = false;
    else if (row.apart && (enters || key === "right")) openApart(row, key === " ");
    else if (row.header && (enters || key === "right" || (key === "left" && !row.folded))) fold(row, key === "left" || (key !== "right" && !row.folded));
    else if (nested && key === "left" && row.unfolded) unfold(row, false);
    else if (nested && key === "left" && row.depth) side.id = row.parent;
    else if (nested && row.more && (key === "right" || (enters && path && !row.actions.length))) {
      if (row.unfolded) side.id = rows[at + 1].id;
      else unfold(row, true);
    } else if (key === "left" && above) enter(where, up?.id ?? null, above.id);
    else if (key === "left") side.id = tabs.length ? BAR : row.id;
    else if (key === "right" || (enters && path && !row.actions.length)) {
      if (row.more) enter(where, row.id);
    } else if (enters && path) act(path, row.actions[0], key === " ");
    else if (enters) {
      if (key === "enter") side = undefined;
      go(row.id);
    } else if (key.length !== 1 || key < " " || !shortcut(row, key)) {
      side = undefined;
      return false;
    }
    return key === "tab" || Boolean(row);
  }

  const api = {
    sidebar,
    /** Whether there is something new at each side, for a UI that hides it. */
    news() {
      const at = app.places().filter((one) => isNew(one) && !(whole && hasTask(one))).map((one) => keeperOf(one) ? state.sides[keeperOf(one).path] ?? "left" : sideOf(one.name));
      return { left: at.includes("left"), right: at.includes("right") || (whole && app.places().some(({ task }) => task?.state === "needs")) };
    },
    press,
    choose,
    isOpen: () => Boolean(side),
    close() { side = undefined; },
    /** What there is to choose in the drawer: the options of a row, or what an action asks before it is done. */
    question,
    /** Chooses one of them. */
    pick(index) {
      if (side.asking) side.asking.no = index === 1;
      else side.choosing.at(-1).chosen = index;
      press("enter");
    },
    options,
    /** Opens the options of a row, or of a channel without a side, for the mouse: then the keys go back to the text. */
    menu(where, id) {
      const items = options(where, id).flat();
      side = items.length ? { where, id, clicked: true, choosing: [{ items, chosen: 0 }] } : undefined;
    },
    isEmpty,
    enter,
    /** Shows what a row has inside, or not, when they are nested. */
    unfold(where, id) {
      const row = sidebar(where).rows.find((one) => one.id === id);
      if (row) unfold(row, !row.unfolded);
    },
    askName,
    giveName,
    leaveName,
    naming: () => side?.naming,
    /** What the mouse does with a row: a click is Enter on it, and with `index` it was dropped before that one. In a view, `action` is the number of another one. */
    click(where, id, { index, action = 0 } = {}) {
      const above = levelAt(where);
      const { path, rows } = sidebar(where);
      const row = rows.find((one) => one.id === id);
      if (row?.apart) return openApart(row, false, true);
      if (row && path && !row.header) {
        side = { where, above, id };
        if (row.actions[action]) act(path, row.actions[action], action > 0);
        else if (row.more && nested) unfold(row, !row.unfolded);
        else if (row.more) enter(where, id);
        return;
      }
      if (index !== undefined && row && !path) place(rows, row, index);
      else if (row?.header) fold(row, !row.folded);
      else if (row) {
        side = undefined;
        go(row.id);
      }
      if (side) side = { where, above, id };
    },
    /** What to say of the chosen row, or of the tabs. If it is a channel it is in `row`, with its `keys`. */
    chosen() {
      const { path, rows, chosen: at, held, onBar } = side ? sidebar(side.where) : { rows: [] };
      const row = rows[at];
      if (side?.choosing) return { text: "Enter chooses · ↑ ↓ move · Escape goes back" };
      const controls = [row && options(side.where, row.id).length && "O options", !path && row && canRename(row) && "R rename", !path && !nested && "S new status"].filter(Boolean);
      const more = controls.length ? ` · Ctrl+${controls.join(", ")}` : "";
      if (side?.naming) return { text: `Enter ${side.naming.id === undefined ? "creates" : "renames"} it · Escape cancels` };
      if (onBar && held) return { text: "← → take it to that side · Enter leaves it" };
      if (onBar) return { text: `← → change the tab · ↓ goes in${path && !whole ? ` · ${app.master()} moves it` : more}` };
      if (held) return { text: "arrows move it · Enter leaves it" };
      if (row?.apart) return { text: { link: "Enter opens it", search: "Enter finds a channel, a person or an agent, or creates a channel", me: "Enter shows what you can do here" }[row.apart] };
      if (row?.header) return { text: path ? `Enter folds${more}` : `Enter folds · any key is its shortcut${more}` };
      return { row, keys: row && `Enter opens · Space stays${more}`, text: path && row ? [row.text, ...row.actions.map(({ title, key }, i) => `${i ? key : "Enter"} ${title}`)].filter(Boolean).join(" · ") + more : undefined };
    },
  };
  return api;
}
