/**
 * What every UI needs. First what connects guri with them: a UI is a set of FEATURES, each one done by a function of a plugin,
 * and the plugin.json of that plugin says which. To change a UI, or to add one, add a plugin. The table `ui` goes over them. Then the connection with the gateway, and what the terminal and the browser do the same way.
 *
 * The browser loads this file too, so it cannot use anything of Bun.
 */

/** @typedef {{ ui: string, feature: string, plugin: string, function: string }} Row */

/** What a UI can do. One without the `optional` features works without them. */
export const FEATURES = {
  "ui/open": {}, // opens the UI, and returns what closes it
  "session/login": {}, // asks for the username and the password
  "session/quit": {}, // closes the screen of the person
  "message/list": {}, // draws a message
  "message/write": {}, // draws what the person is writing
  "message/copy": { optional: true }, // copies what was selected
  "image/attach": { optional: true }, // turns pasted images into their marks
  "channel/list": { optional: true }, // draws the channels, commands or names to choose from
  "account/connect": { optional: true }, // asks for the account that a bot needs
  "work/show": { optional: true }, // says what a bot is doing
  "notice/show": { optional: true }, // draws something that went wrong
};

/**
 * @param {Row[]} rows of one UI
 * @param {(plugin: string) => Promise<Record<string, any>>} load gives what a plugin exports
 * @param {string[]} [wanted] the features to connect, all but the one that opens the UI if there are none
 * @returns {Promise<Record<string, Function>>} the function of each feature
 */
export async function connectUi(rows, load, wanted = Object.keys(FEATURES).filter((feature) => feature !== "ui/open")) {
  const connected = {};

  for (const { feature, plugin, function: name } of rows) {
    if (!Object.hasOwn(FEATURES, feature)) throw new Error(`ui: there is no feature called ${feature}`);
    if (!wanted.includes(feature)) continue;
    if (!/^[a-z0-9_-]+$/.test(plugin)) throw new Error(`ui: "${plugin}" is not a valid plugin`);
    const { [name]: run } = await load(plugin);
    if (typeof run !== "function") throw new Error(`ui: ${feature} needs ${name}, and the plugin ${plugin} does not export it`);
    connected[feature] = run;
  }
  const missing = wanted.find((feature) => !connected[feature] && !FEATURES[feature].optional);
  if (missing) throw new Error(`ui: nothing does ${missing}`);
  return connected;
}

/** A secret as it was before a terminal or a chat put spaces and line breaks in it, even the ones that cannot be seen. */
export const withoutSpaces = (text) => text.replace(/[\s\p{Z}\p{C}]+/gu, "");

// ─── The connection ──────────────────────────────────────────────────────────────────────────────

const RECONNECT_MS = 1_000;

/**
 * @param {string} url
 * @param {(event: string, data: any) => void} [onEvent]
 * @param {() => void} [onClose]
 * @returns {Promise<{ call: (path: string, input?: object) => Promise<any>, close: () => void }>}
 */
export function connect(url, onEvent = () => {}, onClose = () => {}) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const waiting = new Map(); // who waits for each answer, by id
    let open = false;
    let id = 0;

    function call(path, input = {}) {
      return new Promise((done, fail) => {
        if (socket.readyState !== WebSocket.OPEN) return fail(new Error("the gateway is not running, so nothing was sent"));
        waiting.set(++id, { done, fail });
        socket.send(JSON.stringify({ id, path, input }));
      });
    }

    socket.onopen = () => {
      open = true;
      resolve({ call, close: () => socket.close() });
    };
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.event) return onEvent(message.event, message.data);
      const { done, fail } = waiting.get(message.id) ?? {};
      waiting.delete(message.id);
      if (message.error) fail?.(Object.assign(new Error(message.error), { account: message.account }));
      else done?.(message.output);
    };
    socket.onclose = () => {
      if (!open) return reject(new Error("the gateway is not running. Open it in another terminal: guri gateway"));
      for (const { fail } of waiting.values()) fail(new Error("the gateway stopped. Check if your last message arrived"));
      onClose();
    };
    socket.onerror = () => {}; // it closes after an error
  });
}

/** @returns {[string, object]} the path and the input of what a person wrote */
function callOf(text, channel) {
  const [first, target = ""] = text.split(/\s+/);

  if (first === "/join") return ["channel/join", { target }];
  if (first === "/create") return ["channel/create", { target }];
  return /^[@#]\S+$/.test(text) ? ["channel/enter", { target: text }] : ["message/send", { channel, text }];
}

/**
 * What a UI shows and does, over a connection that opens again on its own.
 * @param {string} url
 * @param {{ state: Record<string, any>, quit: () => void }} options `state` is what the UI keeps when it is loaded again
 */
export function createApp(url, { state, quit }) {
  const views = new Map(); // the last one of each channel
  let latest; // view, of any channel
  let looking; // the channel the gateway was asked for
  let connection;
  let live = false; // logged in
  let account;
  let turn = Promise.resolve(); // the lines go one at a time
  let moves = 0; // how many of them changed the channel

  /** A UI reads all this at once, so it is what has already arrived. */
  function viewOf(channel) {
    if (channel !== looking && live) {
      looking = channel;
      connection.call("view/open", { channel }).catch(() => {});
    }
    return views.get(channel);
  }

  function tell(text) {
    state.notice = text;
    app.onChange();
  }

  function move(channel) {
    Object.assign(state, { channel, scroll: 0 });
    app.onChange();
  }

  function onEvent(event, data) {
    if (event === "session/quit") app.quit();
    else if (event === "channel/move") move(data.channel);
    else if (event === "notice/show") tell(data.text);
    else if (event === "view/changed") {
      latest = data;
      views.set(data.channel, data);
      app.onChange();
    }
  }

  async function login(attempt) {
    const mine = await connect(url, onEvent, () => { if (live && connection === mine) reconnect(); });
    try {
      const { person, token } = await mine.call("session/open", attempt);
      connection = mine;
      account = token ? { token } : attempt;
      looking = undefined;
      live = true;
      Object.assign(state, { person, token });
      if (typeof state.channel !== "number") state.channel = null;
    } catch (error) {
      mine.close();
      throw error;
    }
  }

  async function reconnect() {
    live = false;
    tell("the gateway stopped, waiting for it");
    while (!live) {
      await new Promise((done) => setTimeout(done, RECONNECT_MS));
      await login(account).catch(() => {});
    }
    tell("");
    app.onReconnect();
  }

  async function submit(text, channel, before) {
    try {
      const target = await connection.call(...callOf(text, moves === before ? channel : state.channel)); // what was typed after "@guri" is for guri
      if (!target) return;
      moves++;
      move(target);
    } catch (error) {
      if (error.account && app.onAccount) app.onAccount(error.account, text, channel);
      else tell(error.message);
    }
  }

  const app = {
    state,
    login,
    quit,
    onChange: () => {},
    onReconnect: () => {},
    onAccount: undefined, // gets the account that a message needs, and the message, which was not sent
    /** Another createApp takes its place, with the same person and the same state. */
    async replace(createOther) {
      const other = createOther(url, { state, quit });
      await other.login(account);
      live = false;
      connection.close();
      return other;
    },
    call: (path, input) => connection.call(path, input),
    messages: (channel) => viewOf(channel)?.messages ?? [],
    work: (channel) => viewOf(channel)?.work,
    places: () => latest.places,
    placeName: (channel) => latest.places.find(({ id }) => id === channel)?.name ?? views.get(channel)?.name ?? "",
    commands: () => latest.commands,
    accounts: () => latest.accounts,
    statuses: () => latest.statuses,
    master: () => latest.master,
    /** @returns {Promise<void>} when it was attended */
    send: (text, channel) => {
      const before = moves;
      return turn = turn.then(() => submit(text, channel, before));
    },
  };
  return app;
}

// ─── What the UIs do the same way ─────────────────────────────────────────────────────────────────

const OWN_COMMANDS = [ // the ones that callOf() attends, and /quit, which is of each UI
  { name: "join", params: ["channel"], help: "get into a channel" },
  { name: "create", params: ["channel"], help: "create a channel, or one inside another like terminal/trip or @guri/trip" },
  { name: "quit", params: [], help: "exit" },
];

/** What the screen says while no channel is open. */
export const EMPTY = ["No channel is open", "← channels · dm →", "# or @ goes to one, / shows the commands"];

/** When something was: the time, and the day too if it was not today. */
export const when = (at) => new Date(at).toLocaleString("en-GB", { ...(new Date(at).toDateString() === new Date().toDateString() ? {} : { day: "numeric", month: "short" }), hour: "2-digit", minute: "2-digit" });

/** What a channel has, in a line. */
export function channelText({ status, deadline, goal, description }) {
  const [day, hour = "23:59"] = deadline?.split(" ") ?? [];
  const end = new Date(`${day}T${hour}`);
  const due = day && `${end < new Date() ? "was due" : "due"} ${end.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}${deadline.includes(" ") ? ` ${hour}` : ""}`;
  return [status, due, goal, description].filter(Boolean).join(" · ");
}

/** What the message that a new subchannel leaves in the one above says of it. */
export const activityOf = ({ count, last }) => count ? `${count} message${count === 1 ? "" : "s"} · last ${when(last)}` : "no messages yet";

/** What a bot is doing, with a mark that moves. */
export const loadingText = (work, ms) => `${"⠖⠲⢲⢰⣰⣠⣄⣆⡆⡖"[Math.floor(ms / 100) % 10]} ${work.open ? `using ${work.open.call.name}` : work.type === "command" ? "working" : "thinking"} ${Math.floor(ms / 1000)}s`;

/** Each reply goes after the last message it had read, and not after the ones that arrived while it was made. */
function inOrder(messages) {
  const sorted = [];
  for (const message of messages) {
    const late = message.person || message.read == null ? -1 : sorted.findIndex((other) => other.person && other.id > message.read);
    sorted.splice(late < 0 ? sorted.length : late, 0, message);
  }
  return sorted;
}

/**
 * What a conversation shows, from top to bottom. The `reply` is where the one on its way goes: before the messages that wait.
 * With `again` a message has the same author as the one above, and `cleared` is the line below the last /clear.
 * @param {any[]} messages
 * @param {boolean} busy whether there is a reply on its way
 * @returns {{ type: "message" | "reply" | "cleared", message?: any, again?: boolean }[]}
 */
export function threadOf(messages, busy) {
  const sorted = inOrder(messages);
  // What /clear answers. Only the last one gets a line: the bots do not see what is above it.
  const cleared = sorted.findLast(({ content }) => content.system && /starts? fresh\. The messages are still saved/.test(content.text));
  const items = [];
  let previous;
  let replied = false;

  for (const message of sorted) {
    if (message.waiting && !replied) {
      items.push({ type: "reply" });
      replied = true;
      if (busy) previous = undefined;
    }
    items.push({ type: "message", message, again: message.person && message.author === previous });
    previous = message.author;
    if (message === cleared) {
      items.push({ type: "cleared" });
      previous = undefined; // the name again, below the line
    }
  }
  return replied ? items : [...items, { type: "reply" }];
}

const HELD_MS = 110; // two Backspaces closer than this are one that is held down

/**
 * What the keys do with the sidebars, the commands and the subchannels on the screen, before the text gets them.
 * @param {object} options
 * @param {any} options.app
 * @param {{ text: () => string, before: () => string, replace: (typed: string, word: string) => void, set: (text: string) => void }} options.field where the
 *   person writes: all the text, the part before the cursor, and how to put a word where there was the start of one
 * @param {() => { id: number, channel: number }[]} options.cards the messages that can be seen and opened a subchannel
 * @param {boolean} options.lists whether the UI can show lists to choose from
 * @param {boolean} options.connects whether the UI can ask for an account
 * @param {(text: string) => any} options.copier copies a text
 * @param {() => void} options.redraw everything
 */
export function createNavigation({ app, field, cards, lists, connects = false, copier, redraw }) {
  const { state } = app;
  let chosen = 0; // in the drawer
  let hidden = false; // the drawer, until something is typed
  let names; // of the channels and private conversations, to complete them
  let picked; // the id of the message of a subchannel, selected with the arrows
  let side; // the sidebar that has the keys: `where` is left or right, `above` the channel it went into, `id` the chosen row, `held` whether the arrows move it and `live` whether they open what they choose
  let copied; // the timer of its notice
  const erased = { at: 0, times: 0 }; // the last Backspace, and how many in a row found nothing to erase
  let asking; // for the account that a bot needs, with the message that waits for it in `pending`

  state.folded ??= {}; // the statuses that this screen folded or unfolded, by name

  function go(channel) {
    Object.assign(state, { channel, scroll: (erased.times = 0) });
  }

  /**
   * What fits the word being typed: a /command, a #channel at the start or an @name anywhere. `choosing` until a command
   * has its name finished, and then it only reminds its parameters.
   */
  function matches() {
    const none = { items: [], choosing: false };
    if (hidden || !lists) return none;

    const [, typed, rest] = field.text().match(/^\/([^\s/]*)(\s.*)?$/) ?? [];
    if (typed !== undefined) {
      const accounts = app.accounts().map(({ bot, title, connected }) => ({ name: `@${bot}`, params: [], help: connected ? `change your ${title} account, or remove it with /@${bot} off` : `connect your ${title} account` }));
      const known = [...app.commands(), ...OWN_COMMANDS, ...(connects ? accounts : [])];
      const found = known.filter(({ name, params }) => rest === undefined ? name.startsWith(typed) : name === typed && params.length);
      const items = found.map(({ name, params, help }) => ({ word: `/${name}`, title: `/${[name, ...params].join(" ")}`, help, space: params.length > 0 }));
      return { items, typed: `/${typed}`, choosing: rest === undefined && items.length > 0 };
    }

    const before = field.before();
    const word = before.match(/(?:^#|(?<!\S)@)[^\s@#]*$/)?.[0];
    if (!word) return none;
    const inside = word.length < before.length; // a mention in a message, and not where to go
    names ??= app.places().map(({ name }) => name);
    const items = names
      .filter((name) => name.startsWith(word) && !(inside && name.includes("/")))
      .map((name) => ({ word: name, title: name, help: "", space: inside }));
    return { items, typed: word, choosing: items.length > 0 };
  }

  /** Asks the gateway for a change, and says what went wrong. */
  function edit(path, input) {
    app.call(path, input).catch((error) => {
      state.notice = error.message;
      redraw();
    });
  }

  /**
   * One level of the channels, on the left, or of the private conversations, on the right: the first one, or while it has the
   * keys the one it went into. Its `rows` are the pinned statuses, the channels without one and the other statuses, each one with its
   * channels below, and then the folded statuses, which have `bottom` because they go at the end of the column. The one on the screen is open: what it has inside goes below it, with a larger `depth` and the id of its parent in `inside`. `chosen` is -1 while it does not have the keys, and `more` says that a channel has others inside.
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
    const open = (row) => here.startsWith(`${row.name}/`) ? [row, ...grouped(rowsIn(all.find(({ id }) => id === row.id), row.depth + 1), row.depth + 1, row.id)] : [row];
    const statuses = app.statuses();
    /** The rows of a level: each status that has some goes with its channels below, and the folded ones go last. */
    function grouped(level, depth, inside) {
      const keyOf = ({ name }) => inside ? `${name}/${inside}` : name; // each level folds its own
      const isFolded = (status) => state.folded[keyOf(status)] ?? Boolean(status.collapsed);
      const groups = (wanted) => statuses.filter(wanted).flatMap((status) => {
        const [channels, folded] = [level.filter((item) => item.status === status.name), isFolded(status)];
        return !channels.length ? [] : [{ ...status, id: `/${keyOf(status)}`, title: status.name, header: true, folded, bottom: folded && !depth, count: channels.length, depth, inside }, ...(folded ? [] : channels.flatMap(open))];
      });
      return [...groups((one) => one.pinned && !isFolded(one)), ...level.filter(({ status }) => !status).flatMap(open), ...groups((one) => !one.pinned && !isFolded(one)), ...groups(isFolded)];
    }
    const rows = grouped(rowsIn(above, 0), 0);

    const current = rows.findLastIndex(({ header, name }) => !header && here.startsWith(`${name}/`));
    const found = rows.findIndex(({ id }) => id === side?.id);
    return { above, up: parentOf(above), rows, current, chosen: focused ? Math.max(0, [found, current, rows.findIndex(({ header }) => !header)].find((at) => at >= 0) ?? 0) : -1, held: focused && Boolean(side.held) };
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
    edit("channel/edit", { target: row.id, status: into ?? "", before: next && !next.header ? next.id : null });
  }

  /** Moves a row one place up or down. A status goes over the whole one next to it. */
  function shift(all, row, step) {
    const rows = lineOf(all, row);
    const at = rows.indexOf(row);
    if (!row.header) {
      if (rows[at + step]) place(rows, row, step < 0 ? at - 1 : at + 2);
      return;
    }
    const same = rows.filter(({ header, pinned, folded }) => header && pinned === row.pinned && folded === row.folded);
    const to = same.indexOf(row) + step;
    if (same[to]) edit("status/edit", { name: row.name, before: same[step < 0 ? to : to + 1]?.name ?? null });
  }

  /** The key of a status gives it to a channel, or takes it away. Any key on a status becomes its own. */
  function shortcut(row, key) {
    const status = app.statuses().find((one) => one.key === key);
    if (row.header) edit("status/edit", { name: row.name, key: status?.name === row.name ? "" : key });
    else if (status) edit("channel/edit", { target: row.id, status: row.status === status.name ? "" : status.name });
    return row.header || Boolean(status);
  }

  /** What a key does in a sidebar. False if it is for the text, and then the sidebar gives up the keys. */
  function sideKey(key) {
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
    else if (row.header && (key === "enter" || key === " " || key === "right" || (key === "left" && !row.folded))) fold(row, key === "left" || (key !== "right" && !row.folded));    else if (key === "left" && row.inside) side.id = row.inside;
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

  /** What a key does with the subchannels on the screen. Up selects one when nothing is typed. False if it is for the text. */
  function cardKey(key) {
    const shown = cards();
    const at = shown.findIndex(({ id }) => id === picked);
    if (at < 0 && (key !== "up" || field.text() || !shown.length)) return false;

    picked = undefined;
    if (key === "up") picked = shown[at < 0 ? shown.length - 1 : Math.max(0, at - 1)].id;
    else if (key === "down") picked = shown[at + 1]?.id;
    else if (key === "enter") go(shown[at].channel);
    return ["up", "down", "enter"].includes(key);
  }

  /** What a key does in the drawer. False if it is for the text. */
  function drawerKey(key, { items, typed }) {
    if (key === "up" || key === "down") chosen = (chosen + (key === "up" ? items.length - 1 : 1)) % items.length;
    else if (key === "tab" || key === "enter") {
      const { word, space } = items[chosen] ?? items[0];
      if (key === "enter" && typed === word) return false; // Enter only runs a name that is complete
      chosen = 0;
      field.replace(typed, word + (space ? " " : ""));
    } else {
      chosen = 0;
      return false;
    }
    return true;
  }

  /** Leaves the keys for the text. */
  function release() {
    [side, picked, chosen] = [undefined, undefined, 0];
  }

  /** What the person gave for the account. The message that was waiting for it goes after. */
  async function connectAccount(written) {
    const secret = withoutSpaces(written);
    const { model, bot, pending, channel } = asking;
    if (!secret) return cancel();
    try {
      await app.call("account/connect", { model, secret });
      asking = undefined;
      state.notice = pending ? "" : `@${bot} can use your account now`;
      if (pending) app.send(pending, channel);
    } catch (error) { if (asking) asking.problem = error.message; }
    redraw();
    return asking?.problem;
  }

  /** The message goes back to where it was written. */
  function cancel() {
    field.set(asking.pending);
    asking = undefined;
    redraw();
  }

  /** Two Backspaces with nothing written leave the channel. Holding it down to erase a text does not. */
  function erase() {
    const held = Date.now() - erased.at < HELD_MS;
    erased.at = Date.now();
    erased.times = held || field.text() ? 0 : erased.times + 1;
    if (erased.times < 2 || state.channel === null) return false;
    go(null);
    return true;
  }

  function attend(key) {
    if (key !== "backspace") erased.times = 0;
    if (asking) {
      if (key === "escape") cancel();
      else if (key === "tab") api.copy(asking.command, copier);
      return ["escape", "tab", "up", "down"].includes(key);
    }
    if (key === "escape") {
      release();
      hidden = true;
      return true;
    }
    if (side) return sideKey(key);
    if (key === "backspace" && erase()) return true;
    if (key === "left" || key === "right") {
      if (field.text()) return false;
      release();
      side = { where: key };
      state.notice = "";
      return true;
    }
    const found = matches();
    if (found.choosing) return drawerKey(key, found);
    if (cardKey(key)) return true;
    hidden = key === "up" || key === "down"; // a command from the history must not catch the next arrow
    chosen = 0;
    return false;
  }

  const api = {
    /**
     * @param {string} key up, down, left, right, enter, tab, escape, or anything else for what is typed
     * @returns {boolean} false if it is for the text
     */
    press(key) {
      const taken = attend(key);
      redraw();
      return taken;
    },
    /** What was written, on Enter. */
    submit(text) {
      if (asking) return void connectAccount(text);
      Object.assign(state, { notice: "", scroll: 0 });
      const [, named, off] = text.match(/^\/@(\S+)( off)?$/) ?? [];
      const account = connects && app.accounts().find(({ bot }) => bot === named);
      if (account && off) return edit("account/connect", { model: account.model, secret: null });
      if (account) {
        asking = { ...account, pending: "", problem: "" };
        return redraw();
      }
      if (text === "/quit") return app.quit();
      if (state.channel === null && text && !/^([@#]\S+$|\/(join|create)\b)/.test(text)) {
        state.notice = "go to a channel first, with # or @";
        field.set(text);
      } else if (text) app.send(text, state.channel);
      redraw();
    },
    /** Copies with the function of the plugin, if there is one, and says so for a moment. */
    async copy(text, run) {
      if (!text.trim() || !run) return;
      try {
        await run(text);
        clearTimeout(copied);
        copied = setTimeout(() => { copied = undefined; redraw(); }, 2_000);
      } catch (error) { state.notice = `could not copy: ${error.message}`; }
      redraw();
    },
    /** The account to ask for: what it is, the `command` that gives it and the `problem` with the last try. What is written is secret then. */
    asking: () => asking,
    connect: connectAccount,
    cancel,
    copied: () => Boolean(copied),
    picked: () => picked,
    /** What to choose from. `chosen` is -1 when there is nothing to choose. */
    drawer() {
      const { items, choosing } = matches();
      return { items, chosen: choosing ? chosen : -1 };
    },
    sidebar,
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
      redraw();
    },
    /** Gives the keys to a sidebar with the mouse: inside a channel, or on a row of the level where it is. */
    enter(where, channel, id) {
      side = { where, above: id ? side?.where === where && side.above : channel, id };
      redraw();
    },
    edit,
    /** What the chosen channel has, or the one on the screen, or the keys of the chosen status. */
    about() {
      const { rows, chosen: at, held } = side ? sidebar(side.where) : { rows: [] };
      const row = rows[at];
      if (held) return "arrows move it · Enter leaves it";
      if (row?.header) return "Enter folds · any key becomes its shortcut";
      return channelText(row ?? app.places().find(({ id }) => id === state.channel) ?? {});
    },
    /** Something was pasted. */
    close: release,
    /** The channels changed. */
    forget() { names = undefined; },
  };
  if (connects) app.onAccount = (account, pending, channel) => {
    asking = { ...account, pending, channel, problem: "" };
    redraw();
  };
  return api;
}
