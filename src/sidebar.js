/**
 * The sidebars of every UI: what each one shows, and what the keys and the mouse do in them. The functions of a UI only draw it.
 *
 * The browser loads this file too, so it cannot use anything of Bun.
 */

/**
 * @param {object} options
 * @param {any} options.app
 * @param {(channel: number) => void} options.go opens a channel
 * @param {(path: string, input: object) => void} options.edit asks the gateway for a change
 */
export function createSidebars({ app, go, edit }) {
  const { state } = app;
  let side; // the sidebar that has the keys: `where` is left or right, `above` the channel it went into, `id` the chosen row, `held` whether the arrows move it and `live` whether they open what they choose

  state.folded ??= {}; // the statuses that this screen folded or unfolded, by name

  /**
   * One level of the channels, on the left, or of the private conversations, on the right: the first one, or while it has the
   * keys the one it went into. Its `rows` are the pinned statuses, the channels without one and the other statuses, each one with its
   * channels below, and then, at the end of the column, the one of who is working and the folded ones, which only show the conversation on the screen. `bottom` is where these start, or -1. The one on the screen is open: what it has inside goes below it, with a larger `depth` and the id of its parent in `inside`. `chosen` is -1 while it does not have the keys, and `more` says that a channel has others inside.
   * @param {"left" | "right"} where
   */
  function sidebar(where) {
    const known = app.places();
    const places = state.channel === null || known.some(({ id }) => id === state.channel) ? known : [...known, { id: state.channel, name: app.placeName(state.channel) }];
    const all = places.filter(({ name }) => name.startsWith("@") === (where === "right"));
    const parentOf = (item) => all.filter(({ name }) => item?.name.startsWith(`${name}/`)).sort((a, b) => b.name.length - a.name.length)[0];
    const focused = side?.where === where;
    const above = all.find(({ id }) => focused && id === side.above);
    const here = `${app.placeName(state.channel)}/`;
    const rowsIn = (parent, depth) => all.filter((item) => parentOf(item) === parent).map((item) => ({
      ...item,
      title: item.name.slice(parent ? parent.name.length + 1 : 0),
      more: all.some((other) => parentOf(other) === item),
      depth,
      inside: depth ? parent.id : undefined,
    }));
    const isOpen = ({ name }) => here.startsWith(`${name}/`);
    /** Only what leads to the conversation on the screen, and it. */
    const onlyOpen = (level, depth) => level.filter(isOpen).flatMap((row) => [row, ...onlyOpen(rowsIn(all.find(({ id }) => id === row.id), depth + 1), depth + 1)]);
    const open = (row) => isOpen(row) ? [row, ...grouped(rowsIn(all.find(({ id }) => id === row.id), row.depth + 1), row.depth + 1, row.id)] : [row];
    const statuses = app.statuses();
    /** The rows of a level: each status that has some goes with its channels below, then the busy one and last the folded ones. */
    function grouped(level, depth, inside) {
      const keyOf = ({ name }) => inside ? `${name}/${inside}` : name; // each level folds its own
      const isFolded = (status) => state.folded[keyOf(status)] ?? Boolean(status.collapsed);
      const groups = (wanted) => statuses.filter(wanted).flatMap((status) => {
        const [channels, folded] = [level.filter((item) => item.status === status.name), isFolded(status)];
        return !channels.length ? [] : [{ ...status, id: `/${keyOf(status)}`, title: status.name, header: true, folded, count: channels.length, depth, inside }, ...(folded ? onlyOpen(channels, depth) : channels.flatMap(open))];
      });
      const isLow = (one) => one.busy || isFolded(one);
      return [...groups((one) => one.pinned && !isLow(one)), ...level.filter(({ status }) => !status).flatMap(open), ...groups((one) => !one.pinned && !isLow(one)), ...groups(({ busy }) => busy), ...groups((one) => !one.busy && isFolded(one))];
    }
    const rows = grouped(rowsIn(above, 0), 0);

    const current = rows.findLastIndex((row) => !row.header && isOpen(row));
    const found = rows.findIndex(({ id }) => id === side?.id);
    const bottom = rows.findIndex(({ header, depth, busy, folded }) => header && !depth && (busy || folded));
    return { above, up: parentOf(above), rows, bottom, current, chosen: focused ? Math.max(0, [found, current, rows.findIndex(({ header }) => !header)].find((at) => at >= 0) ?? 0) : -1, held: focused && Boolean(side.held) };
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

  /** The key of a status gives it to a channel, or takes it away. Any key on a status becomes its own. */
  function shortcut(row, key) {
    const status = app.statuses().find((one) => one.key === key);
    if (row.header) edit("status/edit", { name: row.name, key: status?.name === row.name ? "" : key });
    else if (status) edit("channel/edit", { channel: row.id, status: row.status === status.name ? "" : status.name });
    return row.header || Boolean(status);
  }

  /** What a key does in a sidebar. False if it is for the text, and then the sidebar gives up the keys. */
  function press(key) {
    const { where } = side;
    const { above, up, rows, chosen: at, held } = sidebar(where);
    const row = rows[at];
    const step = { up: -1, down: 1 }[key];

    side.id = row?.id; // it can change place now
    if (key === "tab") side = { where: where === "left" ? "right" : "left", live: side.live };
    else if (!row) side = undefined;
    else if (step && held) shift(rows, row, step);
    else if (step) side.id = rows[(at + step + rows.length) % rows.length].id;
    else if (key === app.master()) side.held = !held;
    else if (held) side.held = false;
    else if (row.header && (key === "enter" || key === " " || key === "right" || (key === "left" && !row.folded))) fold(row, key === "left" || (key !== "right" && !row.folded));
    else if (key === "left" && row.inside) side.id = row.inside;
    else if (key === "left") side = above ? { ...side, above: up?.id, id: above.id } : side;
    else if (key === "right") side = row.more ? { ...side, above: row.id, id: undefined } : side;
    else if (key === "enter" || key === " ") {
      side = key === " " ? { ...side, live: true } : undefined;
      go(row.id);
    } else if (key.length !== 1 || !shortcut(row, key)) {
      side = undefined;
      return false;
    }
    const next = side?.live && !held && row && key !== "tab" && sidebar(where);
    if (next && !next.rows[next.chosen].header) go(next.rows[next.chosen].id);
    return key === "tab" || Boolean(row);
  }

  return {
    sidebar,
    press,
    isOpen: () => Boolean(side),
    close() { side = undefined; },
    /** Gives the keys to a sidebar: inside a channel, or on a row of the level where it is. */
    enter(where, channel, id) {
      side = { where, above: id ? side?.where === where && side.above : channel, id };
    },
    /** What the mouse does with a row: a click is Enter on it, and with `index` it was dropped before that one. */
    click(where, id, index) {
      const above = side?.where === where ? side.above : undefined;
      const { rows } = sidebar(where);
      const row = rows.find((one) => one.id === id);
      if (index !== undefined && row) place(rows, row, index);
      else if (row?.header) fold(row, !row.folded);
      else if (row) {
        side = undefined;
        go(row.id);
      }
      if (side) side = { where, above, id };
    },
    /** The chosen row, and whether the arrows move it. */
    chosen() {
      const { rows, chosen: at, held } = side ? sidebar(side.where) : { rows: [] };
      return { row: rows[at], held };
    },
  };
}
