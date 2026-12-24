/**
 * What every UI needs. First the functions that draw a screen: each one does a path with the name of the UI first, like
 * tui/message/list, and a plugin.json or the table `ui` say which function of which plugin it is. Then the connection with the gateway,
 * which is all that a UI made from scratch needs, and what the terminal and the browser do the same way.
 *
 * The sidebars are in sidebar.js, and what reads Markdown in markdown.js. The browser loads the three files, so they cannot use anything of Bun.
 */
import { createSidebars, readView } from "./sidebar.js";

export { parseMarkdown } from "./markdown.js";

/** @typedef {{ path: string, plugin: string, function: string }} Row what does a path, as path/list gives it */

/**
 * What a screen cannot work without, after its name in the path:
 *   ui/open          opens the UI, and returns what closes it
 *   session/login    asks for the username and the password
 *   session/quit     closes the screen of the person
 *   message/list     draws a message
 *   message/write    draws what the person is writing
 * And what it can have:
 *   message/copy     copies what was selected
 *   image/attach     turns pasted images into their marks
 *   channel/list     draws the channels, commands or names to choose from
 *   account/connect  asks for the account that a bot needs
 *   work/show        says what a bot is doing
 *   notice/show      draws something that went wrong
 */
const NEEDED = ["session/login", "session/quit", "message/list", "message/write"];

/**
 * @param {Row[]} rows the paths of one UI
 * @param {(plugin: string) => Promise<Record<string, any>>} load gives what a plugin exports
 * @param {string} [only] the one to connect, all but the one that opens the UI if there is none
 * @returns {Promise<Record<string, Function>>} the function of each one, by what follows the name of the UI
 */
export async function connectUi(rows, load, only) {
  const connected = {};

  for (const { path, plugin, function: name } of rows) {
    const feature = path.slice(path.indexOf("/") + 1);
    if (only ? feature !== only : feature === "ui/open") continue;
    const { [name]: run } = await load(plugin);
    if (typeof run !== "function") throw new Error(`ui: ${path} needs ${name}, and the plugin ${plugin} does not export it`);
    connected[feature] = run;
  }
  const missing = (only ? [only] : NEEDED).find((feature) => !connected[feature]);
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
  const [first, named = ""] = text.split(/\s+/);

  if (first === "/join" || first === "/create") return [`channel${first}`, { channel: named }];
  return /^[@#]\S+$/.test(text) ? ["channel/enter", { channel: text }] : ["message/send", { channel, text }];
}

/**
 * What a UI shows and does, over a connection that opens again on its own.
 * @param {string} url
 * @param {{ state: Record<string, any>, quit: () => void }} options `state` is what the UI keeps when it is loaded again
 */
export function createApp(url, { state, quit }) {
  const views = new Map(); // the last one of each channel
  const lists = new Map(); // what each view of a plugin returned, by its path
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
      for (const list of lists.values()) list.stale = true; // it can be of the channel
      connection.call("view/open", { channel }).catch(() => {});
    }
    return views.get(channel);
  }

  /** What a view of a plugin returned. With `ask` it is asked for if there is something new, also after an error, and only once at a time. */
  function listOf(path, ask) {
    const list = lists.get(path) ?? { items: [], stale: true };
    lists.set(path, list);
    if (!ask || !list.stale || list.asked || !live) return list;
    Object.assign(list, { stale: false, asked: true });
    connection.call(path)
      .then((data) => Object.assign(list, { error: "" }, readView(data)))
      .catch(({ message }) => Object.assign(list, { items: [], error: message }))
      .finally(() => {
        Object.assign(list, { loaded: true, asked: false });
        app.onChange();
      });
    return list;
  }

  function refresh(path) {
    listOf(path).stale = true;
    app.onChange();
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
    else if (event === "view/refresh") refresh(data.path);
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
      lists.clear();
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
      const { join } = await connection.call(...callOf(text, moves === before ? channel : state.channel)) ?? {}; // what was typed after "@guri" is for guri
      if (!join) return;
      moves++;
      move(join);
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
    views: () => latest.views,
    view: listOf,
    refresh,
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
export const loadingText = (work, ms) => `${"⠖⠲⢲⢰⣰⣠⣄⣆⡆⡖"[Math.floor(ms / 100) % 10]} ${work.open ? `using ${work.open.call.name}` : work.type === "command" ? "working" : "thinking"} ${Math.floor(ms / 1000)}s · Esc stops it`;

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
  let copied; // the timer of its notice
  let taking = false; // a message that waited, to edit it
  const erased = { at: 0, times: 0 }; // the last Backspace, and how many in a row found nothing to erase
  let asking; // for the account that a bot needs, with the message that waits for it in `pending`

  const sides = createSidebars({ app, go, edit });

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
      const known = [...app.commands(), ...(connects ? accounts : [])];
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
    return app.call(path, input).catch((error) => {
      state.notice = error.message;
      redraw();
    });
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
    sides.close();
    [picked, chosen] = [undefined, 0];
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

  function warn({ message }) {
    state.notice = message;
    redraw();
  }

  /** The last message of the person that still waits goes back to where it was written. False if there is none, or something is written. */
  function takeLast() {
    if (taking) return true;
    const last = !field.text() && app.messages(state.channel).findLast(({ waiting, author }) => waiting && author === state.person);
    if (!last) return false;
    taking = true;
    app.call("message/take", { id: last.id })
      .then(({ text }) => field.set([text, field.text()].filter(Boolean).join("\n")), warn) // something can have been typed meanwhile
      .finally(() => { taking = false; redraw(); });
    return true;
  }

  function attend(key) {
    if (key !== "backspace") erased.times = 0;
    if (asking) {
      if (key === "escape") cancel();
      else if (key === "tab") api.copy(asking.command, copier);
      return ["escape", "tab", "up", "down"].includes(key);
    }
    if (key === "escape" && !sides.question()) {
      if (!sides.isOpen() && picked === undefined && !matches().items.length && app.work(state.channel)) app.call("turn/stop", { channel: state.channel }).catch(warn);
      release();
      hidden = true;
      return true;
    }
    if (sides.isOpen()) return sides.press(key);
    if (key === "backspace" && erase()) return true;
    if (key === "left" || key === "right") {
      if (field.text()) return false;
      release();
      sides.enter(key);
      state.notice = "";
      return true;
    }
    const found = matches();
    if (found.choosing) return drawerKey(key, found);
    if (key === "up" && picked === undefined && takeLast()) return true;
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
      if (sides.question()) return sides.question();
      const { items, choosing } = matches();
      return { items, chosen: choosing ? chosen : -1 };
    },
    sidebar: sides.sidebar,
    /** With the mouse, as createSidebars() says. */
    click(...what) {
      sides.click(...what);
      redraw();
    },
    enter(...what) {
      sides.enter(...what);
      redraw();
    },
    choose(...what) {
      sides.choose(...what);
      redraw();
    },
    /** A click on one of the things in the drawer, which only a question attends. */
    pick(index) {
      if (!sides.question() || index < 0) return;
      sides.press(index === sides.question().chosen ? "enter" : "down");
      if (sides.question()) sides.press("enter");
      redraw();
    },
    edit,
    /** What the chosen channel has, or the one on the screen, or the keys of the chosen status. */
    about() {
      const { row, text } = sides.chosen();
      return text ?? (channelText(row ?? app.places().find(({ id }) => id === state.channel) ?? {}) || (row ? "Enter opens it · Space opens it and stays here" : ""));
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
