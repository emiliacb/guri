/**
 * The sidebars of every UI: what each one shows, and what the keys and the mouse do in them. The functions of a UI only draw it.
 *
 * The browser loads this file too, so it cannot use anything of Bun.
 */

const BAR = Symbol("bar"); // the tabs of a sidebar, instead of the id of a row

const line = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

/**
 * What a view returned, as `View` in guri.js says it, with all its rows in one list, each one with the id of its `parent`.
 * Every action gets a key: its own, or its number. It throws if something is wrong.
 */
export function readView({ title, rows = [] } = {}) {
  const read = (list, parent) => {
    if (!Array.isArray(list)) throw new Error("the rows have to be a list");
    return list.flatMap(({ id, title, text, status, inside = [], actions = [] }) => {
      if (id === undefined || !line(title)) throw new Error("each row needs an id and a title");
      const known = actions.map((action, i) => ({ ...action, title: line(action.title), confirm: line(action.confirm), key: [...line(action.key)].length === 1 ? line(action.key) : String(i + 1) }));
      return [{ id, title: line(title), name: line(title), text: line(text), status: line(status) || undefined, actions: known, parent }, ...read(inside, id)];
    });
  };
  return { title: line(title), items: read(rows) };
}

/**
 * @param {object} options
 * @param {any} options.app
 * @param {(channel: number) => void} options.go opens a channel
 * @param {(path: string, input: object) => Promise<any>} options.edit asks the gateway for a change, and says what went wrong
 */
export function createSidebars({ app, go, edit }) {
  const { state } = app;
  let side; // the sidebar that has the keys: `where` is left or right, `above` the channel it went into, `id` the chosen row, `held` whether the arrows move it, `live` whether they open what they choose and `asking` the action that waits for a yes

  state.folded ??= {}; // the statuses that this screen folded or unfolded, by name
  state.tabs ??= {}; // the view that each side shows, by its path. Without one, its channels

  /** The channels of the left, or the private conversations of the right, as the rows of a view. The ones that lead to the one on the screen are open. */
  function channelsAt(where) {
    const known = app.places();
    const places = state.channel === null || known.some(({ id }) => id === state.channel) ? known : [...known, { id: state.channel, name: app.placeName(state.channel) }];
    const all = places.filter(({ name }) => name.startsWith("@") === (where === "right"));
    const here = `${app.placeName(state.channel)}/`;
    const items = all.map((item) => {
      const [parent] = all.filter(({ name }) => item.name.startsWith(`${name}/`)).sort((a, b) => b.name.length - a.name.length);
      return { ...item, title: item.name.slice(parent ? parent.name.length + 1 : 0), parent: parent?.id };
    });
    return { items, isOpen: ({ name }) => here.startsWith(`${name}/`) };
  }

  /** The channels go first, and then the views of the plugins, which are at the left. */
  const tabsAt = (where) => [{ title: where === "left" ? "Channels" : "Private" }, ...app.views().filter(() => where === "left").map(({ path, title }) => ({ path, title: app.view(path).title || line(title) }))];

  /**
   * What a side shows. If there is more than one of its `tabs` they go above, and `onBar` says that they have the keys. `path` is the view of the one
   * that is seen, or nothing for the channels, and `note` what to say when it has no rows, or what `failed`.
   *
   * Then one level of it: the first one, or while it has the keys the one it went into, `above`. Its `rows` are the pinned statuses, the ones without
   * a status and the other statuses, each one with its rows below, and then, at the end of the column, the one of who is working and the
   * folded ones, which only show the conversation on the screen. `bottom` is where these start, or -1. The one on the screen is open: what it has
   * inside goes below it, with a larger `depth` and the id of its parent in `inside`. `chosen` is -1 while no row has the keys, and `more` says that a row has others inside.
   * @param {"left" | "right"} where
   * @param {boolean} [visible] whether it can be seen now. A view that cannot is not asked for
   */
  function sidebar(where, visible = false) {
    const all = tabsAt(where);
    const { path } = all.find((tab) => tab.path === state.tabs[where]) ?? all[0];
    const tabs = all.length > 1 ? all.map((tab) => ({ ...tab, current: tab.path === path })) : [];
    const focused = side?.where === where;
    const { items, isOpen = () => false, loaded, error = "" } = path ? app.view(path, visible || focused) : channelsAt(where);
    const above = items.find(({ id }) => focused && id === side.above);
    const parents = new Set(items.map(({ parent }) => parent));
    const rowsIn = (parent, depth) => items.filter((item) => item.parent === parent).map((item) => ({ ...item, view: path, more: parents.has(item.id), depth, inside: depth ? parent : undefined }));
    /** Only what leads to the conversation on the screen, and it. */
    const onlyOpen = (level, depth) => level.filter(isOpen).flatMap((row) => [row, ...onlyOpen(rowsIn(row.id, depth + 1), depth + 1)]);
    const open = (row) => isOpen(row) ? [row, ...grouped(rowsIn(row.id, row.depth + 1), row.depth + 1, row.id)] : [row];
    const known = app.statuses();
    const others = new Set(items.map(({ status }) => status).filter((status) => status && !known.some(({ name }) => name === status)));
    const statuses = [...known, ...[...others].map((name) => ({ name }))];
    /** The rows of a level: each status that has some goes with its rows below, then the busy one and last the folded ones. */
    function grouped(level, depth, inside) {
      const keyOf = ({ name }) => [name, path, inside].filter((part) => part !== undefined).join("/"); // each view and each level folds its own
      const isFolded = (status) => state.folded[keyOf(status)] ?? Boolean(status.collapsed);
      const groups = (wanted) => statuses.filter(wanted).flatMap((status) => {
        const [found, folded] = [level.filter((item) => item.status === status.name), isFolded(status)];
        const header = { ...status, id: `/${keyOf(status)}`, title: status.name, header: true, view: path, folded, count: found.length, depth, inside };
        if (path) Object.assign(header, { key: undefined, pinned: undefined }); // they are for the channels
        return !found.length ? [] : [header, ...(folded ? onlyOpen(found, depth) : found.flatMap(open))];
      });
      const isLow = (one) => one.busy || isFolded(one);
      return [...groups((one) => one.pinned && !isLow(one)), ...level.filter(({ status }) => !status).flatMap(open), ...groups((one) => !one.pinned && !isLow(one)), ...groups(({ busy }) => busy), ...groups((one) => !one.busy && isFolded(one))];
    }
    const rows = grouped(rowsIn(above?.id, 0), 0);

    const current = rows.findLastIndex((row) => !row.header && isOpen(row));
    const found = rows.findIndex(({ id }) => id === side?.id);
    const bottom = rows.findIndex(({ header, depth, busy, folded }) => header && !depth && (busy || folded));
    const onBar = focused && tabs.length > 0 && (side.id === BAR || !rows.length);
    const note = error || (path && !rows.length ? loaded ? "Nothing here yet" : "…" : "");
    return {
      tabs, path, focused, onBar, note, failed: Boolean(error), above, up: items.find(({ id }) => id === above?.parent), rows, bottom, current, held: focused && Boolean(side.held),
      chosen: focused && !onBar ? Math.max(0, [found, current, rows.findIndex(({ header }) => !header)].find((at) => at >= 0) ?? 0) : -1,
    };
  }

  const fold = ({ id }, folded) => { state.folded[id.slice(1)] = folded; };

  /** The rows that one can change places with: the ones of its level. */
  const lineOf = (rows, { inside }) => rows.filter((one) => one.inside === inside);

  /**
   * Puts a row before the one at an index, or at the end. A channel gets the status it falls in.
   * @param {any[]} all
   * @param {any} row
   * @param {number} at
   */
  function place(all, row, at) {
    const rows = lineOf(all, row);
    const index = lineOf(all.slice(0, at), row).length;
    if (rows[index] === row || rows[index - 1] === row) return;
    if (row.header) {
      const next = rows.slice(index).find(({ header, pinned }) => header && pinned === row.pinned);
      if (next !== row) edit("status/edit", { name: row.name, before: next?.name ?? null });
      return;
    }
    const [next, last] = [rows[index], rows[index - 1]];
    const into = next && !next.header ? next.status : last?.header ? last.name : last?.status;
    if (last?.header) fold(last, false);
    edit("channel/edit", { channel: row.id, status: into ?? "", before: next && !next.header ? next.id : null });
  }

  /** Moves a row one place up or down. A status goes over the whole one next to it. */
  function shift(all, row, step) {
    const rows = lineOf(all, row);
    const at = rows.indexOf(row);
    if (!row.header) {
      if (rows[at + step]) place(rows, row, step < 0 ? at - 1 : at + 2);
      return;
    }
    const same = rows.filter(({ header, pinned, folded, busy }) => header && pinned === row.pinned && folded === row.folded && !busy && !row.busy);
    const to = same.indexOf(row) + step;
    if (same[to]) edit("status/edit", { name: row.name, before: same[step < 0 ? to : to + 1]?.name ?? null });
  }

  /** The key of a status gives it to a channel, or takes it away. Any key on a status becomes its own. In a view it does its action. */
  function shortcut(row, key) {
    if (row.view) {
      const action = row.actions?.find((one) => one.key === key);
      if (action) act(row.view, action, true);
      return Boolean(action);
    }
    const status = app.statuses().find((one) => one.key === key);
    if (row.header) edit("status/edit", { name: row.name, key: status?.name === row.name ? "" : key });
    else if (status) edit("channel/edit", { channel: row.id, status: row.status === status.name ? "" : status.name });
    return row.header || Boolean(status);
  }

  /** Shows another tab, which takes the keys. */
  function choose(where, path) {
    state.tabs[where] = path;
    side = { where, id: BAR };
    if (path) app.refresh(path);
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

  /** The arrows choose between yes and no, Enter answers, and any other key is a no. */
  function answer(key) {
    const { view, action, no } = side.asking;
    side.asking = key === "up" || key === "down" ? { view, action, no: !no } : undefined;
    if (key === "enter" && !no) act(view, { ...action, confirm: "" }, true);
    return true;
  }

  /** What a key does on the tabs. Left and Right change the one that is seen. */
  function barKey(key, { tabs, rows }) {
    const { where } = side;
    const next = { left: -1, right: 1 }[key];
    if (next) {
      const tab = tabs[tabs.findIndex(({ current }) => current) + next];
      if (tab) choose(where, tab.path);
    } else if (key === "enter" || key === " ") side.id = undefined;
    else if (key === "up" || key === "down") side.id = rows.at(key === "up" ? -1 : 0)?.id ?? BAR;
    else {
      side = undefined;
      return false;
    }
    return true;
  }

  /** What a key does in a sidebar. False if it is for the text, and then the sidebar gives up the keys. */
  function press(key) {
    if (side.asking) return answer(key);
    const { where } = side;
    const shown = sidebar(where);
    const { tabs, path, above, up, rows, chosen: at, onBar, held } = shown;
    const row = rows[at];
    const step = { up: -1, down: 1 }[key];
    const enters = key === "enter" || key === " ";

    side.id = onBar ? BAR : row?.id; // it can change place now
    if (key === "tab") side = { where: where === "left" ? "right" : "left", live: side.live };
    else if (onBar) return barKey(key, shown);
    else if (!row) side = undefined;
    else if (step && held) shift(rows, row, step);
    else if (step && tabs.length && !rows[at + step]) side.id = BAR;
    else if (step) side.id = rows[(at + step + rows.length) % rows.length].id;
    else if (!path && key === app.master()) side.held = !held;
    else if (held) side.held = false;
    else if (row.header && (enters || key === "right" || (key === "left" && !row.folded))) fold(row, key === "left" || (key !== "right" && !row.folded));
    else if (key === "left" && row.inside !== undefined) side.id = row.inside;
    else if (key === "left" && above) side = { ...side, above: up?.id, id: above.id };
    else if (key === "left") side.id = tabs.length ? BAR : row.id;
    else if (key === "right" || (enters && path && !row.actions.length)) side = row.more ? { ...side, above: row.id, id: undefined } : side;
    else if (enters && path) act(path, row.actions[0], key === " ");
    else if (enters) {
      side = key === " " ? { ...side, live: true } : undefined;
      go(row.id);
    } else if (key.length !== 1 || !shortcut(row, key)) {
      side = undefined;
      return false;
    }
    const next = side?.live && !held && key !== "tab" && !path && sidebar(where);
    const reached = next && next.rows[next.chosen];
    if (reached && !reached.header) go(reached.id);
    return key === "tab" || Boolean(row);
  }

  return {
    sidebar,
    press,
    choose,
    isOpen: () => Boolean(side),
    close() { side = undefined; },
    /** What an action asks before it is done, as two things to choose from. */
    question: () => side?.asking && { items: [{ title: side.asking.action.title, help: side.asking.action.confirm }, { title: "Cancel", help: "" }], chosen: Number(side.asking.no) },
    /** Gives the keys to a sidebar: inside a row, or on a row of the level where it is. */
    enter(where, row, id) {
      side = { where, above: id === undefined ? row : side?.where === where ? side.above : undefined, id };
    },
    /** What the mouse does with a row: a click is Enter on it, and with `index` it was dropped before that one. In a view, `action` is the number of another one. */
    click(where, id, { index, action = 0 } = {}) {
      const above = side?.where === where ? side.above : undefined;
      const { path, rows } = sidebar(where);
      const row = rows.find((one) => one.id === id);
      if (row && path && !row.header) {
        side = { where, above, id };
        if (row.actions[action]) act(path, row.actions[action], action > 0);
        else if (row.more) side = { where, above: id };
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
    /** What to say of the chosen row, or of the tabs. Nothing if it is a channel, which is in `row`. */
    chosen() {
      const { path, rows, chosen: at, held, onBar } = side ? sidebar(side.where) : { rows: [] };
      const row = rows[at];
      if (onBar) return { text: "← → change the tab · ↓ goes in" };
      if (held) return { text: "arrows move it · Enter leaves it" };
      if (row?.header) return { text: path ? "Enter folds" : "Enter folds · any key becomes its shortcut" };
      return { row, text: path && row ? [row.text, ...row.actions.map(({ title, key }, i) => `${i ? key : "Enter"} ${title}`)].filter(Boolean).join(" · ") : undefined };
    },
  };
}
