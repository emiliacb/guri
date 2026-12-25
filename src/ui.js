/**
 * What every UI needs: the connection with the gateway, which is in client.js and is all that a UI made from scratch needs, and what
 * the terminal and the browser do the same way. A UI is a plugin that does <name>/ui/open: it draws what createApp() has, and gives the keys to
 * createNavigation().
 *
 * The sidebars are in sidebar.js, what is in front of the person in alerts.js, the names of the channels in places.js and what finds them in seek.js, what can be done with a row in options.js, what is asked for in secrets.js, what the machines of the agents do in machines.js, the settings in panel.js, and what reads Markdown in markdown.js. The browser loads them all, so they cannot use anything of Bun.
 */
import { createAlerts } from "./alerts.js";
import { connect } from "./client.js";
import { machineText } from "./machines.js";
import { readPlace, startOfPlace, writePlace } from "./places.js";
import { createSecrets, waysOf } from "./secrets.js";
import { createSeeker } from "./seek.js";
import { createSidebars, readView, withPeople } from "./sidebar.js";

export { machineLines, machineText } from "./machines.js";
export { parseMarkdown } from "./markdown.js";
export { waysOf, withoutSpaces } from "./secrets.js";
export { createPanel } from "./panel.js";
export { connect };

const RECONNECT_MS = 1_000;

/**
 * What a UI shows and does, over a stream that opens again on its own. The gateway sends rows, and this keeps them: a UI reads all of
 * it at once, each time that something changes, so it is what has already arrived.
 * @param {{ url?: string, unix?: string }} where the gateway, as connect() takes it
 * @param {{ state: Record<string, any>, quit: () => void }} options `state` is what the UI keeps when it is loaded again
 */
export function createApp(where, { state, quit }) {
  const gateway = connect(where);
  const rows = { channel: new Map(), agent: new Map(), status: new Map(), work: new Map(), view: new Map() }; // what the gateway said last, by id
  const threads = new Map(); // by channel, its messages by id, and `loaded`, which ends when the ones that were there arrived
  const taken = new Set(); // the messages that were taken back, which an answer on its way can still bring
  const lists = new Map(); // what each view of a plugin returned, by its path
  const alerts = createAlerts({ call: gateway.call, placeName: (channel) => app.placeName(channel), notify: (one) => app.onNotify(one) });
  const made = new Map(); // what the UI asked for since the last change, to make it once
  let hello = {}; // who the stream is for
  let commands = [];
  let last; // the id of the last message that arrived
  let arrived = () => {}; // everything that the stream has to say first
  let waiters = []; // who waits for a message to arrive
  let looking; // the channel that the UI asked for last
  let live = false; // logged in, with the stream open
  let closed = false;
  let turn = Promise.resolve(); // the lines go one at a time
  let moves = 0; // how many of them changed the channel

  const memo = (key, make) => made.has(key) ? made.get(key) : made.set(key, make()).get(key);
  const sorted = (name) => memo(name, () => [...rows[name].values()].sort((a, b) => a.order - b.order));
  const colorOf = (name) => rows.agent.get(name)?.color ?? undefined;

  function changed() {
    made.clear();
    app.onChange();
  }

  function tell(text) {
    state.notice = text;
    changed();
  }

  function move(channel) {
    Object.assign(state, { channel, scroll: 0 });
    changed();
  }

  /** Asks for the messages of a channel, once. If they are not for this person, the screen leaves it. */
  function load(channel) {
    if (channel === null || threads.has(channel)) return threads.get(channel)?.loaded;
    const thread = { messages: new Map() };
    threads.set(channel, thread);
    return thread.loaded = gateway.call("GET /messages", { channel }).then((found) => {
      for (const message of found) if (!taken.has(message.id)) thread.messages.set(message.id, message);
    }, ({ message }) => {
      threads.delete(channel);
      if (state.channel !== channel) return;
      state.channel = null;
      tell(message);
    }).then(changed);
  }

  function messagesOf(channel) {
    if (channel !== looking && live) {
      looking = channel;
      for (const list of lists.values()) list.stale = true; // it can be of the channel
    }
    if (live) load(channel);
    return memo(`messages ${channel}`, () => {
      const waiting = new Set(rows.work.get(channel)?.waiting);
      return [...threads.get(channel)?.messages.values() ?? []].sort((a, b) => a.id - b.id)
        .filter(({ content }) => !content.ended && (!content.child || rows.channel.has(content.child)))
        .map((message) => ({ ...message, color: colorOf(message.author), waiting: waiting.has(message.id), content: { ...message.content, child: rows.channel.get(message.content.child) } }));
    });
  }

  /** What a view of a plugin returned. With `ask` it is asked for if there is something new, also after an error, and only once at a time. */
  function listOf(path, ask) {
    const list = lists.get(path) ?? { items: [], stale: true };
    lists.set(path, list);
    if (!ask || !list.stale || list.asked || !live) return list;
    Object.assign(list, { stale: false, asked: true });
    gateway.call(path, { channel: state.channel ?? undefined })
      .then((data) => Object.assign(list, { error: "" }, readView(data)))
      .catch(({ message }) => Object.assign(list, { items: [], error: message }))
      .finally(() => {
        Object.assign(list, { loaded: true, asked: false });
        changed();
      });
    return list;
  }

  function refresh(path) {
    listOf(path).stale = true;
    changed();
  }

  function onEvent(event, data, id) {
    if (id) last = id;
    if (event === "hello") {
      hello = data;
      if (data.last !== last) threads.clear(); // it missed too much to be told, so each channel is asked for again
      last = data.last;
      alerts.open(data.screen);
      app.onSettings();
      for (const known of Object.values(rows)) known.clear();
      gateway.call("GET /paths").then(({ paths }) => {
        const direct = paths.filter(({ direct, by }) => direct && (data.owner || by.includes("person"))).map(({ direct, help, path }) => ({ name: direct.split(" ")[0], params: direct.split(" ").slice(1), help, route: path }));
        app.ways = waysOf(paths);
        commands = [...paths.filter(({ slash, by }) => slash && by?.includes("person")).map(({ slash, params, help }) => ({ name: slash, params, help })), ...direct];
        changed();
      }, () => {});
      return;
    }
    if (event === "ready") arrived();
    else if (event === "quit") return data.from === state.channel && app.quit();
    else if (event === "move") return data.from === state.channel && load(data.to).then(() => move(data.to));
    else if (event === "refresh") return data.path === "GET /settings" ? app.onSettings() : refresh(data.path);
    else if (event === "notice") state.notice = data.channel === undefined || data.channel === state.channel ? data.text : state.notice;
    else if (event === "message") {
      const { messages } = threads.get(data.channel) ?? {};
      if (data.gone) taken.add(data.id);
      if (data.gone) messages?.delete(data.id);
      else messages?.set(data.id, data);
      alerts.add(data);
    } else if (data.gone) {
      rows[event]?.delete(data.id);
      if (event === "channel") threads.delete(data.id); // if it is still on the screen it is asked for again, and that says why not
    } else rows[event]?.set(data.id, data);
    waiters = waiters.filter(({ id: wanted, done }) => wanted > last || done());
    if (live) changed();
  }

  /** Opens the stream and waits for all that it has to say first. When it is cut, it opens again. */
  async function listen() {
    const all = new Promise((done) => { arrived = done; });
    const { cut } = await gateway.listen(onEvent, last);
    await Promise.race([all, cut.then(() => { throw new Error("the gateway stopped"); })]);
    live = true;
    cut.then(async () => {
      live = false;
      for (const { done } of waiters.splice(0)) done();
      if (closed) return;
      tell("the gateway stopped, waiting for it");
      while (!live && !closed) {
        await new Promise((done) => setTimeout(done, RECONNECT_MS));
        await listen().catch(({ status }) => status === 401 && app.quit()); // the session was closed
      }
      tell("");
      app.onReconnect();
    });
  }

  /** @param {{ name?: string, password?: string, device?: string, token?: string }} attempt the token of a session that is open, or what opens one */
  async function login(attempt) {
    if (attempt.token) gateway.token = attempt.token;
    else {
      if (attempt.code) await gateway.call("PUT /agents/:name/password", attempt);
      await gateway.call("POST /sessions", attempt);
    }
    await listen();
    Object.assign(state, { person: hello.person, token: gateway.token });
    if (typeof state.channel !== "number") state.channel = null;
  }

  /** Goes to a place, which it creates if it is not there. An @name alone is an agent, and nobody is created by writing it. */
  function visit(place) {
    return gateway.call("GET /channels/:channel", { channel: place }).catch((error) => {
      if (error.status !== 404 || /^@[^/]*$/.test(place)) throw error;
      return gateway.call("POST /channels", { channel: place });
    });
  }

  async function follow({ join, id }) {
    if (id > last && live) await new Promise((done) => waiters.push({ id, done })); // so whoever waits for this already sees the message
    if (!join) return;
    moves++;
    await load(join);
    move(join);
  }

  async function submit(text, channel, before) {
    try {
      const place = readPlace(text);
      await follow(await (place ? visit(place) : gateway.call("POST /messages", { channel: moves === before ? channel : state.channel, text }))); // what was typed after "@guri" is for guri
    } catch (error) {
      if (error.account && app.onAccount) app.onAccount(error.account, text, channel);
      else tell(error.message);
    }
  }

  const app = {
    state,
    login,
    /** Closes the session and the screen. */
    quit() {
      closed = true;
      gateway.close();
      return gateway.call("DELETE /sessions/:id", { id: "current" }).catch(() => {}).then(quit);
    },
    onChange: () => {},
    onReconnect: () => {},
    onSettings: () => {}, // what GET /settings gives changed
    /** Gets the `channel`, `title` and `text` of a notification. A UI shows it as it can, and only that: what notifies is decided already. */
    onNotify: () => {},
    ways: [], // the other ways to log in, as waysOf() gives them
    /** @type {(path: string, input: object, on?: { show: (where: { url: string, give: (address: string) => void }) => void, signal: AbortSignal }) => Promise<any>} takes the person to the browser for one of those ways, and gives what it answered when they come back. A UI says how */
    goOut: undefined,
    onAccount: undefined, // gets the account that a message needs, and the message, which was not sent
    /** Another createApp takes its place, with the same session and the same state. */
    async replace(createOther) {
      const other = createOther(where, { state, quit });
      await other.login({ token: gateway.token });
      closed = true;
      gateway.close();
      return other;
    },
    call: gateway.call,
    /** Goes to a place, and creates it if there is none. It throws what the gateway says. */
    visit: async (place) => follow(await visit(place)),
    messages: messagesOf,
    /** What a bot is doing in a channel: who, the `type` of step, the `tool` that it uses, and its `machine` while it starts. */
    work(channel) {
      const work = rows.work.get(channel);
      const machine = app.machines(channel).find(({ bot, state }) => bot === work?.bot && (state === "starting" || state === "waking"));
      return work?.bot ? { ...work, machine, color: colorOf(work.bot) } : undefined;
    },
    /** What the machines of the agents do there for this person, as `Machine` in rows.js says. */
    machines: (channel) => rows.channel.get(channel)?.machines ?? [],
    views: () => sorted("view"),
    view: listOf,
    refresh,
    /** A UI says it each time that it draws: whether it has the focus, because only then the person sees the channel that is on it. */
    look(focused) { if (live) alerts.look(focused ? state.channel ?? undefined : undefined, focused ? messagesOf(state.channel).at(-1)?.id : undefined); },
    looking: alerts.looking,
    /** How many messages of a channel the person has not seen. */
    unseen: (channel) => channel === alerts.looking() ? 0 : rows.channel.get(channel)?.unseen ?? 0,
    /** Whether one of those says that something failed, so it is not taken for an answer. */
    hasFailed: (channel) => app.unseen(channel) > 0 && rows.channel.get(channel)?.failed > 0,
    places: () => sorted("channel"),
    placeName: (channel) => rows.channel.get(channel)?.name ?? "",
    commands: () => commands,
    /** The people and the bots, which have a `model`. */
    agents: () => sorted("agent"),
    /** The row of the person, with `ways`, the services where they can be told of what no screen has seen, and `away`, the one that they chose. */
    me: () => sorted("agent").find(({ name }) => name === state.person) ?? {},
    statuses: () => sorted("status"),
    colorOf,
    master: () => hello.master,
    isOwner: () => Boolean(hello.owner),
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
export const EMPTY = ["No channel is open", "← channels · dm →", "# goes to one or creates it · @ goes to an agent · / shows the commands"];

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
export const loadingText = (work, ms) => `${"⠖⠲⢲⢰⣰⣠⣄⣆⡆⡖"[Math.floor(ms / 100) % 10]} ${work.machine ? machineText(work.machine) : `${work.tool ? `using ${work.tool}` : work.type === "command" ? "working" : "thinking"} ${Math.floor(ms / 1000)}s`} · Esc stops it`;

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
 * @param {(text: string) => any} options.copier copies a text
 * @param {() => void} options.redraw everything
 * @param {boolean} [options.nested] for createSidebars()
 * @param {(section?: string) => void} [options.openSettings] what /settings does. A UI without it does not offer the command
 */
export function createNavigation({ app, field, cards, copier, redraw, nested, openSettings }) {
  const { state } = app;
  let chosen = 0; // in the drawer
  let hidden = false; // the drawer, until something is typed
  let names; // of the channels and private conversations, to complete them
  let picked; // the id of the message of a subchannel, selected with the arrows
  let done; // what was just done, for a moment
  let taking = false; // a message that waited, to edit it
  const erased = { at: 0, times: 0 }; // the last Backspace, and how many in a row found nothing to erase

  const sides = createSidebars({ app, go, edit, tell, redraw, nested, seek: (start) => api.seek(start) });
  const seeker = createSeeker({ app, go, redraw, ...(nested && { known: () => withPeople(app) }) });
  const secrets = createSecrets({ app, field, edit, redraw, copy: (text) => api.copy(text, copier) });

  /** To a channel, or to the conversation with a person that is not there yet. */
  function go(channel) {
    if (typeof channel === "string") return void app.visit(channel).catch((error) => { state.notice = error.message; }).finally(redraw);
    Object.assign(state, { channel, scroll: (erased.times = 0) });
  }

  /**
   * What fits the word being typed: a /command, a #channel at the start or an @name anywhere. `choosing` until a command
   * has its name finished, and then it only reminds its parameters.
   */
  function matches() {
    const none = { items: [], choosing: false };
    if (hidden) return none;

    const [, command, rest] = field.text().match(/^\/([^\s/]*)(\s.*)?$/) ?? [];
    if (command !== undefined) {
      const known = app.commands().filter((one) => openSettings || one.name !== "settings");
      const found = known.filter(({ name, params }) => rest === undefined ? name.startsWith(command) : name === command && params.length);
      const items = found.map(({ name, params, help }) => ({ word: `/${name}`, title: `/${[name, ...params].join(" ")}`, help, space: params.length > 0 }));
      return { items, typed: `/${command}`, whole: `/${command}`, choosing: rest === undefined && items.length > 0 };
    }

    const before = field.before();
    const place = startOfPlace(before);
    const typed = place ? before : before.match(/(?<!\S)@[^\s@#]*$/)?.[0]; // or a mention in a message
    if (!typed) return none;
    names ??= app.places().map(({ name }) => name);
    const items = names
      .filter((name) => name.startsWith(place?.name ?? typed) && (place || !name.includes("/")))
      .sort((a, b) => Number(b === place?.name) - Number(a === place?.name)) // so a whole name goes there, and not to what is inside
      .map((name) => ({ word: writePlace(name), title: name, help: "", space: !place }));
    return { items, typed, whole: place && !place.open ? writePlace(place.name) : typed, choosing: items.length > 0 };
  }

  /** Asks the gateway for a change, and says what went wrong. */
  function edit(path, input) {
    return app.call(path, input).catch((error) => {
      state.notice = error.message;
      redraw();
    });
  }

  function tell(text, ms = 5_000) {
    clearTimeout(done?.timer);
    done = { text, timer: setTimeout(() => { done = undefined; redraw(); }, ms) };
    redraw();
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
  function drawerKey(key, { items, typed, whole }) {
    if (key === "up" || key === "down") chosen = (chosen + (key === "up" ? items.length - 1 : 1)) % items.length;
    else if (key === "tab" || key === "enter") {
      const { word, space } = items[chosen] ?? items[0];
      if (key === "enter" && whole === word) return false; // Enter only runs a name that is complete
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
    app.call("DELETE /messages/:id", { id: last.id })
      .then(({ text }) => field.set([text, field.text()].filter(Boolean).join("\n")), warn) // something can have been typed meanwhile
      .finally(() => { taking = false; redraw(); });
    return true;
  }

  function attend(key) {
    if (key !== "backspace") erased.times = 0;
    if (secrets.asking()) return secrets.press(key);
    if (key === "ctrl+t" && openSettings) {
      release();
      openSettings();
      return true;
    }
    if (key === "escape" && !sides.question()) {
      if (!sides.isOpen() && picked === undefined && !matches().items.length && app.work(state.channel)) app.call("DELETE /channels/:channel/turn", { channel: state.channel }).catch(warn);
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
      if (!secrets.asking()) Object.assign(state, { notice: "", scroll: 0 });
      if (secrets.submit(text)) return;
      if (text === "/quit") return app.quit();
      if (openSettings && /^\/settings(\s|$)/.test(text)) return openSettings(text.slice("/settings".length).trim());
      try {
        const place = readPlace(text);
        if (state.channel === null && text && !place) throw new Error("go to a channel first, with # or @");
        if (text) app.send(text, state.channel);
      } catch (error) {
        state.notice = error.message;
        field.set(text);
      }
      redraw();
    },
    /** Copies with the function of the plugin, if there is one, and says so for a moment. */
    async copy(text, run) {
      if (!text.trim() || !run) return;
      try {
        await run(text);
        tell("copied", 2_000);
      } catch (error) { state.notice = `could not copy: ${error.message}`; }
      redraw();
    },
    asking: secrets.asking,
    connect: secrets.connect,
    cancel: secrets.cancel,
    done: () => done?.text,
    picked: () => picked,
    /** What to choose from. `chosen` is -1 when there is nothing to choose. */
    drawer() {
      if (sides.question()) return sides.question();
      if (seeker.asked()) return seeker.drawer();
      const { items, choosing } = matches();
      return { items, chosen: choosing ? chosen : -1 };
    },
    sidebar: sides.sidebar,
    news: sides.news,
    /** What can be done with a row, in groups, for a UI that has menus. The other ones show it in the drawer with Ctrl+O. */
    options: sides.options,
    /** With the mouse, as createSidebars() says. */
    click(...what) {
      sides.click(...what);
      redraw();
    },
    ...Object.fromEntries(["enter", "unfold", "choose"].map((name) => [name, (...what) => { sides[name](...what); redraw(); }])),
    /** A click on a subchannel. */
    open(channel) {
      release();
      go(channel);
      redraw();
    },
    /** A click on one of the things in the drawer: the answer to a question, an option of a row, a place, or a word to complete. */
    pick(index) {
      if (index < 0) return;
      if (!sides.question() && seeker.asked()) return void seeker.finish(index);
      const { items, typed } = matches();
      chosen = 0;
      if (sides.question()) sides.pick(index);
      else if (items[index]) field.replace(typed, items[index].word + (items[index].space ? " " : ""));
      redraw();
    },
    edit,
    /** The small field that is open, apart from the one of the messages: the `start` of its text, a `hint`, and whether it is for the `place`. It is the same object until it is closed. */
    small: () => sides.naming() ?? seeker.asked(),
    /** What is written in it now, or a step up or down in what fits. */
    type(text, step = 0) {
      if (!seeker.asked()) return;
      seeker.type(text);
      if (step) seeker.move(step);
      redraw();
    },
    /** Enter in it. It stays open if something is wrong. */
    finish(text) {
      if (seeker.asked()) seeker.finish();
      else sides.giveName(text).then(redraw);
      redraw();
    },
    leave() {
      sides.leaveName();
      seeker.leave();
      redraw();
    },
    seek(start) {
      release();
      seeker.open(start);
      redraw();
    },
    askName(...what) {
      sides.askName(...what);
      redraw();
    },
    /** What the keys do with what is chosen, and what that channel has, or the one on the screen. */
    about() {
      if (seeker.asked()) return "Enter goes · ↑ ↓ choose · Escape cancels";
      const { row, text, keys } = sides.chosen();
      const info = channelText(row ?? app.places().find(({ id }) => id === state.channel) ?? {});
      return text ?? (row ? (info ? `${info} · Ctrl+O options` : keys) : info);
    },
    /** Something was pasted. */
    close: release,
    /** The channels changed. */
    forget() { names = undefined; },
  };
  return api;
}
