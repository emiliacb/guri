/**
 * The sidebars of every UI: what each one shows, and what the keys and the mouse do in them. The functions of a UI only draw it.
 *
 * The browser loads this file too, so it cannot use anything of Bun.
 */

import { canRename, optionsOf } from "./options.js";
import { hasGoal, hasTask, workOf } from "./jobs.js";
import { hint } from "./keys.js";
import { channelText } from "./thread.js";
import { channelIn, line, titleOf, viewOf } from "./view.js";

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
 * @param {boolean} [options.whole] whether the left also has the links of the views that open in the center, the search and the person, and the right only has the work of the agents
 * @param {(path: string) => void} [options.view] opens a view in the center, and then the ones for it are links. The one that is there is in `state.center`
 * @param {(options: any) => void} [options.askPage] ask() of the center
 * @param {any} [options.changes] what createChanges() has, and `log` shows one of them
 * @param {(place: any) => void} [options.log]
 * @param {() => import("./options.js").Option[][]} [options.mine] what the person can do with their session
 */
export function createSidebars({ app, go, edit, tell = () => {}, seek = () => {}, redraw = () => {}, whole = false, shortcuts, view, askPage, changes, log, mine = () => [] }) {
  const { state } = app;
  let side; // the sidebar that has the keys: `where` is left or right, `id` the chosen row, `held` whether the arrows move it, `asking` the action that waits for a yes, `choosing` the options of a row, one level after the other, `clicked` whether the mouse asked for them, so the keys go back to the text after, and `naming` the field that is open in it

  state.folded ??= {}; // the groups that this screen folded or unfolded, by name
  state.unfolded ??= {}; // the rows that this screen opened or closed to see what they have inside, by id
  state.tabs ??= {}; // the view that each side shows, by its path. Without one, its channels
  state.sides ??= {}; // where the person took each view, by its path

  /** The channels and then the private conversations, as the rows of a view. The one on the screen, and the ones it is in, are open. */
  function channels() {
    const known = withPeople(app).sort((a, b) => Number(isDirect(a)) - Number(isDirect(b)));
    const places = state.channel === null || known.some(({ id }) => id === state.channel) ? known : [...known, { id: state.channel, name: app.placeName(state.channel) }];
    const all = places.filter((one) => !keeperOf(one) && !(whole && isTask(one))); // those are in their own view
    const here = `${app.placeName(state.channel)}/`;
    const items = all.map((item) => {
      const [parent] = all.filter(({ name }) => item.name.startsWith(`${name}/`)).sort((a, b) => b.name.length - a.name.length);
      return { ...item, title: item.name.slice(parent ? parent.name.length + 1 : 0), parent: parent?.id };
    });
    return { items, isOpen: ({ name }) => here.startsWith(`${name}/`) };
  }

  const isDirect = ({ name }) => name.startsWith("@");
  /** A task that is at the right, and so not with the conversations. */
  const isTask = (place) => hasTask(place) && hasGoal(place);
  /** The view where a channel is shown. One that this screen shows nowhere keeps none, so its channels stay with the others. */
  const keeperOf = ({ name }) => viewOf(app.views().filter((one) => isCenter(one) || isTab(one)), name);
  const isNewIn = (path) => app.places().some((one) => isNew(one) && keeperOf(one)?.path === path);
  const isCenter = ({ place: at }) => Boolean(view) && at === "center";
  const isNew = ({ id }) => app.unseen(id) > 0;

  /** A list whose place is the centre is also a tab, while the channel that it keeps is there. */
  const isTab = ({ kind = "list", place, channel }) => kind === "list" && (place !== "center" || app.places().some(({ name }) => name === `#${channel}`));

  /** The channels go first, and then the views of the plugins, which are at the left until the person takes them to the other side. */
  const tabsAt = (where) => [...(where === "left" ? [{ title: "Channels" }] : []), ...app.views().filter((one) => isTab(one) && !isCenter(one) && (whole ? "left" : state.sides[one.path] ?? "left") === where).map(({ path, title }) => ({ path, title: app.view(path).title || line(title) }))];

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
   * The rows inside another one go below it, with their `depth`, if it is `unfolded`. The channels go first, then the people, also the ones with nothing
   * written yet, and then the agents. In a view, the rows with a `status` go below the `header` with its name, which can be `folded`.
   * `unseen` is how many messages of its channel are new, `failed` that one of them is a failure, and `news` says that there is something new in what a row or a tab hides. `current` is the row that is open, `chosen` is -1 while no row has the keys, and `more` says that a row has others inside.
   * With `whole` there are rows `apart` of the others: each `link`, the `search` and `me`.
   * A row with `naming` is a field to write a name, in the place of the one that gets it.
   * @param {"left" | "right"} where
   * @param {boolean} [visible] whether it can be seen now. A view that cannot is not asked for
   */
  function sidebar(where, visible = false) {
    if (whole && where === "right") return workSide();
    const all = tabsAt(where);
    const path = pathAt(where);
    const tabs = all.length > (where === "right" ? 0 : 1) ? all.map((tab) => ({ ...tab, current: tab.path === path, news: tab.path !== path && isNewIn(tab.path) })) : [];
    const focused = side?.where === where;
    const { items: listed, isOpen = () => false, loaded, error = "" } = path ? app.view(path, visible || focused) : where === "left" ? channels() : { items: [] };
    const opened = listed.map((item) => path ? channelIn(item) : item.id);
    const items = listed.map((item, i) => ({ ...item, unseen: opened.indexOf(opened[i]) === i ? app.unseen(opened[i]) : 0, failed: app.hasFailed(opened[i]) })); // two rows can open the same one
    const newIn = (id) => items.some((item) => item.parent === id && (item.unseen > 0 || newIn(item.id)));
    const parents = new Set(items.map(({ parent }) => parent));
    const childrenOf = (id) => items.filter(({ parent }) => parent === id).map((item) => ({ ...item, view: path, more: parents.has(item.id), news: newIn(item.id) }));
    const withInside = (item, depth = 0) => {
      const unfolded = item.more && isUnfolded(item, isOpen);
      return [{ ...item, depth, unfolded }, ...(unfolded ? childrenOf(item.id) : []).flatMap((child) => withInside(child, depth + 1))];
    };
    const wholes = (found) => found.flatMap((item) => withInside(item));
    const inside = childrenOf(undefined);
    const group = (status) => {
      const found = inside.filter((item) => item.status === status);
      const folded = Boolean(state.folded[`${status}/${path}`]);
      const news = folded && found.some((item) => item.unseen > 0 || item.news);
      return [{ id: `/${status}/${path}`, name: "", title: status, header: true, view: path, folded, news, count: found.length }, ...(folded ? [] : wholes(found))];
    };
    const statuses = path ? [...new Set(inside.map(({ status }) => status).filter(Boolean))] : [];
    const list = path ? [...wholes(inside.filter(({ status }) => !status)), ...statuses.flatMap(group)] : wholes(inside);
    const rows = whole && where === "left" ? around(list) : list;
    const naming = focused ? side.naming : undefined;
    if (naming) {
      const at = rows.findIndex(({ id }) => id === naming.id);
      rows.splice(at < 0 ? rows.length : at, 1, { id: NAMING, name: "", title: "", naming });
    }

    const center = state.center?.path ?? viewOf(app.views().filter(isCenter), app.placeName(state.channel))?.path;
    const current = rows.findLastIndex((row) => center ? row.link === center : !row.header && !row.naming && !row.apart && isOpen(row));
    const found = rows.findIndex(({ id }) => id === side?.id);
    const onBar = focused && tabs.length > 0 && (side.id === BAR || (!list.length && found < 0));
    const note = error || (path && !list.length ? loaded ? "Nothing here yet" : "…" : "");
    return {
      tabs, path, focused, onBar, note, failed: Boolean(error), rows, current, held: focused && Boolean(side.held),
      chosen: focused && !onBar ? Math.max(0, [found, current, rows.findIndex(({ header, apart }) => !header && !apart)].find((at) => at >= 0) ?? 0) : -1,
    };
  }

  /** Opens the field for another name of the channel that has an id. */
  function askName(where, id) {
    const start = app.placeName(id).replace(/^[@#]/, "").split("/").at(-1);
    side = { where, id: NAMING, naming: { id, start, hint: "new name", back: side?.naming ? side.naming.back : side } };
    state.notice = "";
  }

  /** Without a name nothing happens, and with an error the field stays as it is. */
  async function giveName(text) {
    const { naming } = side ?? {};
    const name = text.trim();
    if (!name || !naming || naming.sent) return;
    if (name === naming.start) return leaveName();
    state.notice = "";
    naming.sent = true;
    const output = await edit("PATCH /channels/:channel", { channel: naming.id, name });
    naming.sent = false;
    if (output && side?.naming === naming) leaveName();
  }

  function leaveName() { side = side?.naming?.back; }

  /** The people and the agents have an order of their own. */
  const canMove = (row) => !row.apart && !row.part && (!isDirect(row) || row.parent !== undefined);
  const siblings = (rows, row) => rows.filter((one) => !one.apart && one.parent === row.parent && isDirect(one) === isDirect(row));

  const fold = ({ id }, folded) => { state.folded[id.slice(1)] = folded; };

  /** Puts a channel before the row at an index, or at the end, among the ones of its level. */
  function place(all, row, to) {
    if (!canMove(row)) return;
    const rows = siblings(all, row);
    const index = rows.filter((one) => all.indexOf(one) < to).length;
    if (rows[index] !== row && rows[index - 1] !== row) edit("PATCH /channels/:channel", { channel: row.id, before: rows[index]?.id ?? null });
  }

  /** Moves a channel one place up or down. */
  function shift(all, row, step) {
    const same = siblings(all, row);
    const next = same[same.indexOf(row) + step];
    if (next) place(all, row, all.indexOf(next) + (step > 0 ? 1 : 0));
  }

  /** In a view the key of an action does it. */
  function shortcut(row, key) {
    const action = row.view && row.actions?.find((one) => one.key === key);
    if (action) act(row.view, action, true);
    return Boolean(action);
  }

  /** Gives the keys to a sidebar, on a row. Without one, on the one that is open. */
  function enter(where, id) {
    side = { where, id };
  }

  /** Shows another tab, which takes the keys. */
  function choose(where, path) {
    const isWork = whole && where === "right";
    if (isWork) state.only = path;
    else state.tabs[where] = path;
    side = { where, id: BAR };
    if (path && !isWork) app.refresh(path);
  }

  /** Does an action of a view, for the person. One with a `confirm` asks it before, and unless it `stays` the sidebar gives up the keys. */
  function act(view, action, stays) {
    if (action.confirm) {
      side = { ...(side ?? { clicked: true }), asking: { view, action, no: false } };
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
  function rowOf(id) {
    const { items } = channels();
    const row = items.find((one) => one.id === id);
    if (row) return { ...row, more: items.some(({ parent }) => parent === id) };
    const hidden = app.places().find((one) => one.id === id); // a page or a task, which is in no list where to write another name
    return hidden && { ...hidden, title: hidden.name.split("/").at(-1), listed: false };
  }

  /**
   * The conversation before or after the one on the screen, in the order in which they are seen, or nothing if there is no other. With `waits`, only one
   * with something new or that needs the person, which can also be a page, inside a row that is closed, or a task.
   */
  function near(step, waits) {
    const { items, isOpen } = channels();
    const under = (parent) => items.filter((one) => one.parent === parent).flatMap((one) => [one, ...(waits || isUnfolded(one, isOpen) ? under(one.id) : [])]);
    const all = waits ? [...app.places().filter(keeperOf), ...under(), ...workOf(app.places(), app.agents(), { folded: false }).rows.filter(hasTask)] : under();
    const at = all.findIndex(({ id }) => id === state.channel);
    const others = [...all.slice(at + 1), ...all.slice(0, Math.max(at, 0))];
    return (step > 0 ? others : others.reverse()).find((one) => !one.empty && !one.header && (!waits || (hasTask(one) ? one.task.state === "needs" : isNew(one))))?.id;
  }

  /** The options of a row, for a menu or for the drawer. Without a side, the ones of a channel, that can be out of sight. */
  function options(shown, id) {
    const where = shown ?? "left";
    const row = shown ? sidebar(where).rows.find((one) => one.id === id) : rowOf(id);
    if (row?.apart === "me") return mine();
    if (!row || row.naming || row.apart || row.empty) return []; // nothing was written yet to that person
    const keeper = keeperOf(row);
    const page = keeper?.kind === "pages";
    const does = {
      open: () => shown ? api.click(where, id) : go(id),
      inside: () => {
        if (!shown) delete state.tabs[where]; // a view hides the channels
        unfold({ id }, true);
        enter(where, id);
      },
      alerts: (level) => edit("PUT /channels/:channel/alerts", { channel: id, level }),
      away: (bridge) => edit("PUT /agents/:name/away", { name: app.me().name, bridge }),
      create: () => page ? askPage({ inside: id }) : seek(`${row.name}/`),
      rename: () => page ? askPage({ renames: id, start: row.title }) : askName(where, id),
      stop: () => edit("DELETE /channels/:channel/turn", { channel: id }),
      archive: () => edit("POST /channels/:channel/archive", { channel: id }),
      changes: () => log({ ...changes.placeOf(row), title: `Changes of ${titleOf(app.views(), row.name)}` }),
      action: (action) => api.click(where, id, { action }),
    };
    return optionsOf({ ...row, page, listed: page ? row.name !== `#${keeper.channel}` : row.listed, changed: changes?.has(row) }, app.me(), Object.fromEntries(Object.entries(does).map(([name, run]) => [name, (...given) => { run(...given); redraw(); }])));
  }

  /** The options of a row, to choose one. Whether it has changes is asked now, and that option comes later, at the end. */
  function choicesOf(where, id) {
    const row = app.places().find((one) => one.id === id);
    if (row) changes?.ask(changes.placeOf(row));
    const items = () => options(where, id).flat();
    return items().length ? [{ get items() { return items(); }, chosen: 0 }] : undefined;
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
    if (side.clicked && !side.asking) side = undefined;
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
    const { tabs, path, rows, chosen: at, onBar, held } = shown;
    const row = rows[at];
    const step = { up: -1, down: 1 }[key];
    const enters = key === "enter" || key === " ";

    side.id = onBar ? BAR : row?.id; // it can change place now
    if (!key || key.startsWith("ctrl+")) { // an empty one is a shortcut that the person left
      if (key === "ctrl+o" && row) side.choosing = choicesOf(where, row.id);
      else if (key === "ctrl+r" && row && canRename(row)) askName(where, row.id);
      return true;
    }
    if (key === "tab") enter(where === "left" ? "right" : "left");
    else if (onBar) return barKey(key, shown);
    else if (!row) side = undefined;
    else if (step && held) shift(rows, row, step);
    else if (step) side.id = nextStop(shown, step);
    else if (!path && key === app.master() && canMove(row)) side.held = !held;
    else if (held) side.held = false;
    else if (row.apart && (enters || key === "right")) openApart(row, key === " ");
    else if (row.header && (enters || key === "right" || (key === "left" && !row.folded))) fold(row, key === "left" || (key !== "right" && !row.folded));
    else if (key === "left" && row.unfolded) unfold(row, false);
    else if (key === "left" && row.depth) side.id = row.parent;
    else if (row.more && (key === "right" || (enters && path && !row.actions.length))) {
      if (row.unfolded) side.id = rows[at + 1].id;
      else unfold(row, true);
    } else if (key === "left") side.id = tabs.length ? BAR : row.id;
    else if (key === "right" || (enters && path && !row.actions.length)) return true;
    else if (enters && path) act(path, row.actions[0], key === " ");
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
      const at = app.places().filter((one) => isNew(one) && !(whole && isTask(one))).map((one) => state.sides[keeperOf(one)?.path] ?? "left");
      return { left: at.includes("left"), right: at.includes("right") || (whole && app.places().some((one) => isTask(one) && one.task.state === "needs")) };
    },
    press,
    choose,
    isOpen: () => Boolean(side),
    where: () => side?.where,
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
    near,
    /** Opens the options of a row, or of a channel without a side, for the mouse: then the keys go back to the text. */
    menu(where, id) {
      const choosing = choicesOf(where, id);
      side = choosing && { where, id, clicked: true, choosing };
    },
    act,
    enter,
    /** Shows what a row has inside, or not. */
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
      const { path, rows } = sidebar(where);
      const row = rows.find((one) => one.id === id);
      if (row?.apart) return openApart(row, false, true);
      if (row && path && !row.header) {
        side = { where, id };
        if (row.actions[action]) act(path, row.actions[action], action > 0);
        else if (row.more) unfold(row, !row.unfolded);
        return;
      }
      if (index !== undefined && row && !path) place(rows, row, index);
      else if (row?.header) fold(row, !row.folded);
      else if (row) {
        side = undefined;
        go(row.id);
      }
      if (side) side = { where, id };
    },
    /** The part where the keys are, what there is to know of the chosen row, and what they do there. */
    hints() {
      const { path, rows, chosen: at, held, onBar } = sidebar(side.where);
      const row = rows[at];
      if (question()) return { part: side.asking ? "Are you sure?" : "Options", ways: [hint("enter", "chooses"), hint("up down", "move"), hint("escape", "goes back")] };
      if (side.naming) return { part: "Another name", ways: [hint("enter", "renames it"), hint("escape", "cancels")] };
      const part = side.where === "right" ? "Work" : path ? line(app.view(path).title) : "Channels";
      if (onBar) return { part, ways: held ? [hint("left right", "take it to that side"), hint("enter", "leaves it")] : [hint("left right", "change the tab"), hint("down", "goes in")] };
      if (held) return { part, ways: [hint("up down", "move it"), hint("enter", "leaves it")] };
      if (!row) return { part, ways: [] };
      if (row.apart) return { part, ways: [hint("enter", { link: "opens it", search: "finds a channel, a person or an agent", me: "shows what you can do here" }[row.apart])] };
      if (row.header) return { part, ways: [hint("enter", row.folded ? "unfolds it" : "folds it")] };
      const more = [...(options(side.where, row.id).length ? shortcuts.hintsOf("Sidebars", "options") : []), ...(!path && canRename(row) ? shortcuts.hintsOf("Sidebars", "rename") : [])];
      if (path) return { part, info: row.text, ways: [...row.actions.map(({ title, key }, i) => i ? { text: `${key} ${title}`, key } : hint("enter", title)), ...more] };
      return { part, info: channelText(row), ways: [...shortcuts.hintsOf("Sidebars", "enter", "space"), ...more] };
    },
  };
  return api;
}
