/**
 * What every UI needs: the connection with the gateway, which is in client.js and is all that a UI made from scratch needs, and what
 * the terminal and the browser do the same way. A UI is a plugin that does <name>/ui/open: it draws what createApp() has, and gives the keys to
 * createNavigation().
 *
 * What the keys do is in navigation.js and their list in keys.js, the sidebars in sidebar.js, where a person has each part of them in arrangement.js, what can be done with one in parts.js what each one shows in lists.js, what a favorite is in favorites.js and how its rows are moved in moving.js, what a plugin shows in view.js, what opens in the center in center.js, which cards of a board are seen in filters.js and who chooses them in filtering.js, the work of the agents in jobs.js, what they ask in question.js, what changes a message in editing.js, what answers one in quoting.js, what writes a page in writing.js, the formats of a text in formats.js what was changed before in changes.js and log.js, what changed between two texts in compare.js, what is in front of the person in alerts.js, the names of the channels in places.js and what finds them in seek.js, what completes a word in words.js, what can be done with a row in options.js, what is asked for in secrets.js, what the machines of the agents do in machines.js, the settings in panel.js, the colors to choose in shades.js, all the ones of a screen in palette.js, what a conversation shows in thread.js, who is an agent, and the name, the color and the picture of each one in who.js, who is in a channel inside another in peeks.js, what a screen knows of the work in the channels in works.js, how wide the sidebars are in widths.js, what a page shows of another one in embeds.js, what reads Markdown in markdown.js, and what an arrow says in arrows.js. The browser loads them all, so they cannot use anything of Bun.
 */
import { createAlerts } from "./alerts.js";
import { connect, linkText, nameFor, ownName, problemAt, tellApart, whereOf } from "./client.js";
import { readPlace } from "./places.js";
import { allows } from "./roles.js";
import { waysOf } from "./secrets.js";
import { byId, readView } from "./view.js";
import { isAgent, shownName, shownPlace, signed, withNames } from "./who.js";
export { addressOf, pageOf, pageTitle, pickedIn, pictureIn, signedOf, stepped, titleOf, viewOf, wayTo } from "./view.js";

export { arrowOf, turnOf } from "./arrows.js";

export { LEAST_ROWS, isSame, spotOf, without } from "./arrangement.js";
export { ADDS, MODES } from "./center.js";
export { foldedText, isChange, linesOf } from "./compare.js";
export { partId } from "./log.js";
export { blockOf, parsePage, withoutIds } from "./blocks.js";
export { EMBEDS, embedAsked, embeddedImages, embedsOf, embedsVersion } from "./embeds.js";
export { LINKS, MISSING, completeLink, headingStart, isMissing, linksIn, mapLinks, markChosen, missingIn, outlineOf, pagesOf, pagesPath, splitEmbeds, splitLinks, withoutLinks, wordsAsked } from "./links.js";
export { NOWHERE } from "./seek.js";
export { createWriting } from "./writing.js";
export { createDrawn, cutOf } from "./drawn.js";
export { FORMATS, REST, SHORT, kindsOf } from "./formats.js";
import { machineLines, stateWord } from "./machines.js";
import { isFor, mentionsOf } from "./named.js";
export { KEYS } from "./keys.js";
export { codesOf, copiedCode, isAddress, parseMarkdown, plainText } from "./markdown.js";
export { createNavigation } from "./navigation.js";
export { marked, textOf as operatorText } from "./operators.js";
export { PICTURE, PREVIEWS, addressIn, createPreviews, leadsToPicture, partsOf, previewPath } from "./previews.js";
export { answeredIn, previewOf, quotedText } from "./quoting.js";
export { invitationOf, waysOf, withoutSpaces } from "./secrets.js";
export { createPanel, isLink, placeIn, saidApart } from "./panel.js";
export { DEPTHS, colorsIn, inksOf, isPalette, paletteOf, tryColors } from "./palette.js";
export { HUES, VEIL, placeOf, shadeAt, snapped, stepIn } from "./shades.js";
export { canEdit, canKeep, cursorIn, halfOf, inField, keepHalf, saveText, tellUnsaved } from "./editing.js";
export { FIRST, WEEK, checkedOf, monthOf, placeBefore, seenOf } from "./filters.js";
export { emptyText, headOf, isFor, partOf, inTurn, isOver, lasted, lineOf } from "./jobs.js";
export { answersOf, blocksOf, channelText, dayName, editedBy, loadingText, offerOf, threadOf, when, writtenBy } from "./thread.js";
export { createRetitle, movesIn, optionsHere, renameOf, renamesHere } from "./options.js";
export { critterOf } from "./critters.js";
export { colorOf, fullnameOf, isAgent, pictureOf, shownName, shownPlace, userName } from "./who.js";
export { FRAME, PIXELS, besideText, framed, widthsOf } from "./widths.js";
export { createWork, workTexts } from "./works.js";
export { connect, linkText, nameFor, ownName, problemAt, tellApart, whereOf };

const MOST = 3_000; // messages of a conversation that a screen has at once, when it goes up and down a long one

/** The waits between the tries to reach a gateway that went away. The last one is the one of all that follow. */
export const WAITS = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000];
const KEPT = 20; // channels whose messages are not asked for again

/**
 * What a UI shows and does, over a stream that opens again on its own. The gateway sends rows, and this keeps them: a UI reads all of
 * it at once, each time that something changes, so it is what has already arrived.
 * @param {{ url?: string, unix?: string }} where the gateway, as connect() takes it
 * @param {{ state: Record<string, any>, quit: () => void }} options `state` is what the UI keeps when it is loaded again
 */
export function createApp(where, { state, quit }) {
  const gateway = connect({ ...where, failed: (name, error) => app.failed(name, error) });
  const rows = { channel: new Map(), agent: new Map(), work: new Map(), view: new Map() }; // what the gateway said last, by id
  const threads = new Map(); // by channel, its messages by id, and `loaded`, which ends when the ones that were there arrived
  const taken = new Set(); // the messages that were deleted, which an answer on its way can still bring
  const lists = new Map(); // what each view of a plugin returned, by its path
  const alerts = createAlerts({ call: gateway.call, called: (name) => shownName(app, name), drawn: (text) => withNames(app, text), placeName: (channel) => shownPlace(app, app.placeName(channel)), notify: (one) => app.onNotify(one) });
  const made = new Map(); // what the UI asked for since the last change, to make it once
  let hello = {}; // who the stream is for
  let commands = [];
  let last; // the id of the last message that arrived
  let lastAt; // and its `at`, which tells it from the one that another copy of the data has with that id
  let arrived = () => {}; // everything that the stream has to say first
  let waiters = []; // who waits for a message to arrive
  let looking; // the channel that the UI asked for last
  let live = false; // logged in, with the stream open
  let closed = false;
  let turn = Promise.resolve(); // the lines go one at a time
  let tries = 0; // to reach the gateway since it went away
  let wake = () => {}; // ends the wait before the next one
  let going; // the message that is on its way
  let moves = 0; // how many of them changed the channel
  const failures = new Set(); // what was told of the parts of the screen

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
    Object.assign(state, { channel, scroll: 0, center: undefined, beside: undefined, to: undefined });
    changed();
  }

  /** Asks for the messages of a channel, once. If they are not for this person, the screen leaves it. */
  function load(channel) {
    if (channel === null) return;
    const thread = threads.get(channel) ?? { messages: new Map(), arrived: false, stale: true };
    threads.delete(channel); // the last one that was read goes last
    threads.set(channel, thread);
    if (threads.size > KEPT) threads.delete(threads.keys().next().value);
    if (!thread.stale) return thread.loaded;
    thread.stale = false;
    const { messages } = thread; // another one takes its place when a jump leaves what it had
    const old = [...messages.keys()]; // they stay on the screen until the new ones are here
    return thread.loaded = gateway.call("GET /messages", { channel }).then((found) => {
      found.forEach(arrive);
      thread.arrived = true;
      if (thread.messages !== messages) return;
      Object.assign(thread, { isWhole: false, isCut: false }); // whether nothing is above what it has, and whether something is below
      const newer = [...messages].filter(([id]) => id > (found.at(-1)?.id ?? 0) && !old.includes(id)); // came meanwhile
      thread.messages = new Map([...found.filter(({ id }) => !taken.has(id)).map((message) => [message.id, message]), ...newer]); // another Map, so what was asked for before is not added to it
    }, ({ message, away }) => {
      if (away && thread.arrived) { // the gateway went away again: what it had stays, and it is asked for once more
        thread.stale = true;
        return true;
      }
      threads.delete(channel);
      if (state.channel !== channel) return;
      state.channel = null;
      tell(message);
    }).then((cut) => cut || changed()); // not drawn again after a cut, which would ask at once, over and over
  }

  /** A message of this screen is known by its `once`. If its answer was lost, now it is known that it arrived. */
  function arrive({ content }) {
    for (const one of [going, state.unsure]) if (one && content?.once === one.once) one.arrived = true;
    const { unsure } = state;
    if (!unsure?.arrived) return;
    state.unsure = undefined;
    app.onArrived(unsure);
  }

  /** Asks for the messages before the ones that are here until one of them is. @returns {Promise<boolean>} whether it is there */
  async function reach(channel, id) {
    await load(channel);
    await latest(channel);
    const thread = threads.get(channel);
    while (thread && !thread.messages.has(id)) {
      const found = await gateway.call("GET /messages", { channel, before: Math.min(...thread.messages.keys()) });
      if (!found.length || found.at(-1).id < id) break;
      for (const message of found) thread.messages.set(message.id, message);
      changed();
    }
    return Boolean(thread?.messages.has(id));
  }

  /**
   * Asks for more of a conversation that is here, above what it has or below. Above a lot of them, the ones at the other end go, and they are asked for
   * again when the person comes back to them.
   */
  async function more(channel, isAbove) {
    const thread = threads.get(channel);
    if (app.link || !thread?.arrived || thread.asking || thread.retryAt > Date.now() || (isAbove ? thread.isWhole : !thread.isCut)) return;
    const { messages } = thread;
    const ids = () => [...messages.keys()].sort((a, b) => a - b);
    Object.assign(thread, { asking: true, missed: false });
    const edge = isAbove ? { before: ids()[0] } : { after: ids().at(-1) };
    const found = await gateway.call("GET /messages", { channel, ...edge }).catch(({ message, status }) => {
      thread.retryAt = Date.now() + 5_000; // what is drawn again would ask at once, over and over
      if (status) tell(message);
    }).finally(() => { thread.asking = false; });
    if (!found || threads.get(channel) !== thread || thread.messages !== messages) return;
    if (!found.length) Object.assign(thread, isAbove ? { isWhole: true } : { isCut: thread.missed });
    for (const message of found) if (!taken.has(message.id)) messages.set(message.id, message);
    const sorted = ids();
    const over = sorted.length - MOST;
    if (over > 0) {
      for (const id of isAbove ? sorted.slice(-over) : sorted.slice(0, over)) messages.delete(id);
      Object.assign(thread, isAbove ? { isCut: true } : { isWhole: false });
    }
    changed();
    return true;
  }

  /** Back to the end of a conversation that has something below what is here. */
  function latest(channel) {
    const thread = threads.get(channel);
    if (app.link || !thread?.isCut) return; // without a gateway what is here stays
    threads.set(channel, { messages: thread.messages, arrived: true, stale: true }); // also when it goes away before app.link says so
    return load(channel);
  }

  /** Has a message here, with the ones around it, also if it is far from the ones that are here. @returns {Promise<boolean>} whether it is there */
  async function jump(channel, id) {
    await load(channel);
    const thread = threads.get(channel);
    if (!thread || thread.messages.has(id)) return Boolean(thread);
    const found = await gateway.call("GET /messages", { channel, around: id });
    if (!found.some((message) => message.id === id)) return false;
    if (!found.some((message) => thread.messages.has(message.id))) { // with what it had there would be a hole in between
      thread.messages = new Map();
      Object.assign(thread, { isWhole: false, isCut: true });
    }
    for (const message of found) if (!taken.has(message.id)) thread.messages.set(message.id, message);
    changed();
    return true;
  }

  /** All the messages of a channel that are here. */
  function loadedOf(channel) {
    if (channel !== looking && live) {
      looking = channel;
      for (const list of lists.values()) list.stale = true; // it can be of the channel
    }
    if (live) load(channel);
    return memo(`messages ${channel}`, () => {
      const waiting = new Set(rows.work.get(channel)?.waiting);
      const messages = threads.get(channel)?.messages ?? new Map();
      const started = new Map([...rows.channel.values()].filter(({ source }) => messages.has(source)).map((row) => [row.source, row]));
      return [...messages.values()].sort((a, b) => a.id - b.id)
        .filter(({ content }) => (!content.child || (rows.channel.has(content.child) && !messages.has(rows.channel.get(content.child).source)))) // a thread is seen in its message
        .map((message) => signed(app, message)).map((message) => ({ ...message, ...(!app.can("member") && message.author !== state.person && { locked: true }), thread: started.get(message.id), color: colorOf(message.author), waiting: waiting.has(message.id), content: { ...message.content, child: rows.channel.get(message.content.child), ...(!app.can("member") && !message.content.offer?.answer && { offer: undefined }), ...(!app.can("owner") && { draft: undefined }) } })); // who cannot answer it is not asked
    });
  }

  const messagesOf = (channel) => onlyOf(loadedOf(channel), channel);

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

  /** While a row of a view is beside its conversation, the messages there are the ones that it says, and what comes later. */
  function onlyOf(messages, channel) {
    const { beside } = state;
    const only = beside?.channel === channel && byId(lists.get(beside.path)?.items ?? [], beside.id)?.beside?.only;
    return only ? messages.filter(({ id }) => id > beside.after || only.some(([from, to = Infinity]) => id >= from && id <= to)) : messages;
  }

  /** The last message that is shown with none hidden before it that the person has not seen: what is up to it can be taken as seen. */
  function seenUpTo(channel) {
    if (threads.get(channel)?.isCut) return; // the end of the conversation is not on the screen
    const shown = messagesOf(channel);
    const unseen = rows.channel.get(channel)?.unseen;
    if (state.beside?.channel !== channel || !unseen) return shown.at(-1)?.id;
    const ids = new Set(shown.map(({ id }) => id));
    const theirs = [...threads.get(channel)?.messages.values() ?? []].filter(({ author, content }) => author !== state.person && content.text && !content.child && content.first === undefined);
    const hidden = theirs.map(({ id }) => id).sort((a, b) => a - b).slice(-unseen).find((id) => !ids.has(id));
    return shown.findLast(({ id }) => !(id >= hidden))?.id;
  }

  function refresh(path) {
    for (const one of [path, ...app.views().flatMap((view) => view.path === path ? [view.short, view.paths?.list] : [])]) if (lists.has(one)) lists.get(one).stale = true;
    changed();
  }

  /** The gateway started from zero, or with another copy of the data: nothing that this screen has is good anymore. */
  function startOver() {
    for (const kept of [threads, lists, taken]) kept.clear();
    Object.assign(state, { channel: null, to: undefined, beside: undefined, center: undefined, scroll: 0, hosts: {}, draft: "", quoting: undefined, history: [], half: undefined, only: undefined, notice: "" });
    for (const one of [state.tabs, state.folded, state.unfolded].filter(Boolean)) for (const name of Object.keys(one)) delete one[name]; // the sidebars hold them
    looking = undefined;
    app.onStartOver();
  }

  /** The settings can have changed, and with them what the gateway calls itself, which is nothing if it has no name. */
  function resettled(given) {
    app.onSettings();
    const name = ownName(given);
    if (name === app.name) return;
    app.name = name;
    app.onName(name);
    changed();
  }

  function onEvent(event, data, id) {
    if (id) [last, lastAt] = [id, data.at];
    if (event === "hello") {
      if (data.last !== last || data.names !== hello.names) for (const thread of threads.values()) thread.stale = true; // it missed too much to be told, or it names somebody by a user name of before, so each channel is asked for again
      for (const list of lists.values()) list.stale = true;
      if (hello.began && data.began !== hello.began) app.onReopen?.(); // another one took its place
      [hello, app.holder, last, lastAt] = [data, data.holder, data.last, data.at];
      if (state.person) state.person = data.person;
      if (data.other) startOver();
      alerts.open(data.screen);
      resettled(data.name);
      for (const known of Object.values(rows)) known.clear();
      gateway.call("GET /paths").then(({ paths }) => {
        const direct = paths.filter(({ direct, by }) => direct && app.can(by)).map(({ direct, help, path }) => ({ name: direct.split(" ")[0], params: direct.split(" ").slice(1), help, route: path }));
        app.ways = waysOf(paths);
        commands = [...paths.filter(({ slash, by }) => slash && app.can(by)).map(({ slash, params, help }) => ({ name: slash, params, help })), ...direct];
        changed();
      }, () => {});
      return;
    }
    if (event === "ready") arrived();
    else if (event === "quit") return data.from === state.channel && app.quit();
    else if (event === "move") return data.from === state.channel && load(data.to).then(() => move(data.to));
    else if (event === "refresh") return data.path === "GET /settings" ? resettled(data.name) : refresh(data.path);
    else if (event === "notice") state.notice = data.channel === undefined || data.channel === state.channel ? data.text : state.notice;
    else if (event === "message") {
      const thread = threads.get(data.channel);
      const { messages, isCut } = thread ?? {};
      const isBelow = isCut && !messages.has(data.id) && data.id > Math.max(...messages.keys()); // it is asked for with the rest that is there
      if (isBelow) thread.missed = true;
      arrive(data);
      if (data.gone) taken.add(data.id);
      if (data.gone) messages?.delete(data.id);
      else if (messages && !isBelow && (!messages.size || data.id >= Math.min(...messages.keys()))) messages.set(data.id, data); // one before all that is loaded would leave a gap, and reach() would stop at it
      alerts.add(data);
      for (const list of lists.values()) list.stale ||= list.items.some(({ beside }) => beside?.channel === data.channel); // what it says of them can be another thing now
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
    const { cut } = await gateway.listen(onEvent, lastAt ? `${last}:${lastAt}` : last);
    await Promise.race([all, cut.then(() => { throw new Error("the gateway stopped"); })]);
    live = true;
    void cut.then(async () => {
      live = false;
      for (const { done } of waiters.splice(0)) done();
      if (closed) return;
      app.link = "again";
      changed();
      for (tries = 0; !live && !closed; tries++) {
        if (tries === WAITS.length - 1) {
          app.link = "lost";
          changed();
        }
        await new Promise((done) => {
          wake = done;
          setTimeout(done, WAITS[Math.min(tries, WAITS.length - 1)]);
        });
        await listen().catch(({ status }) => status === 401 && app.quit()); // the session was closed
      }
      app.link = "";
      for (const thread of threads.values()) thread.retryAt = 0;
      tell(""); // what failed meanwhile
      app.onReconnect?.();
    });
  }

  /** @param {{ name?: string, password?: string, device?: string, token?: string }} attempt the token of a session that is open, or what opens one */
  async function login(attempt) {
    if (attempt.token) gateway.token = attempt.token;
    else {
      // An invitation can be used by a screen that closed before the answer: who has the password that was chosen then goes on.
      const used = attempt.code && await gateway.call("PUT /agents/:name/password", attempt).then(() => undefined, (error) => { if (error.status === 403) return error; throw error; });
      await gateway.call("POST /sessions", attempt).catch((error) => { throw used && error.status === 401 ? used : error; });
    }
    await listen();
    Object.assign(state, { person: hello.person, token: gateway.token });
    state.hosts ??= {}; // the place to run it that the person chose in each channel. Not before: a page that has to log in forgets its state
    if (typeof state.channel !== "number") state.channel = null;
    await load(state.channel); // a screen that opens again starts with what it had
  }

  /** To subscribe to the channel where the person is not, or what went wrong. */
  function offer(error) {
    if (!error.join || !app.onJoin) throw error;
    app.onJoin(error.join);
    return {};
  }

  /** Goes to a place, which it creates if it is not there. An @name alone is an agent, and nobody is created by writing it. Without the `goal` that a new one needs, it is asked for, and nothing is created yet. */
  async function visit(place, { goal, stays, mine } = {}) {
    try {
      return await gateway.call("GET /channels/:channel", { channel: place });
    } catch (error) {
      if (error.status !== 404 || /^@[^/]*$/.test(place)) return offer(error);
    }
    try {
      return await gateway.call("POST /channels", { channel: place, goal, mine, host: app.host(state.channel ?? state.to)?.name });
    } catch (error) {
      if (error.needs !== "goal" || !app.onGoal) return offer(error);
      app.onGoal(place, stays);
      return {};
    }
  }

  async function follow({ join, id }, stays) {
    if (id > last && live) await new Promise((done) => waiters.push({ id, done })); // so whoever waits for this already sees the message
    if (!join) return;
    if (stays) return app.aim(join);
    moves++;
    await load(join);
    move(join);
  }

  async function submit(text, channel, before, quoted, host, once) {
    going = { once, text, channel, quoted };
    try {
      const place = readPlace(text);
      const to = quoted || moves === before ? channel : state.channel;
      await latest(to); // what is written is read at the end
      await follow(await (place ? visit(place) : gateway.call("POST /messages", { channel: to, text, quote: quoted?.id, thread: quoted?.thread, host: to === channel ? host : state.hosts[to], once }))); // what was typed after "@guri" is for guri
    } catch (error) {
      if (error.account && app.onAccount) app.onAccount(error.account, text, channel, quoted);
      else if (error.away) {
        if (going.arrived) return;
        if (error.status) tell(error.message); // the stream can be there, and then nothing else says it
        state.unsure = going;
        return false;
      } else tell(error.message);
    }
  }

  const app = {
    state, login,
    /** Closes the session and the screen. */
    quit() {
      closed = true;
      gateway.close();
      return gateway.call("DELETE /sessions/:id", { id: "current" }).catch(() => {}).then(quit);
    },
    onChange: () => {},
    /** Draws one part of the screen, so the others go on if it throws. Then it gives what `instead` does, or nothing, and the person reads why. */
    part(where, draw, instead) {
      try { return draw(); } catch (error) {
        app.failed(where, error, !instead);
        return instead?.(error);
      }
    },
    /** Says once each thing that broke in a part of the screen: to the owner, and to the person unless they see something else in its place. What the gateway refuses is not one. */
    failed(where, error, says = true) {
      const message = String(error);
      if (!gateway.token || error?.status || error?.away || failures.has(`${where} ${message}`)) return;
      failures.add(`${where} ${message}`);
      gateway.call("POST /errors", { where, message, stack: error?.stack }).catch(() => {});
      if (says) tell(`Something broke in ${where}: ${error?.message ?? message}`);
    },
    /** Gets the `text` and the `quoted` of a message that send() gave back, when it is known that it had arrived. */
    onArrived: () => {},
    /** Picks the place that the next message goes to. What was chosen before there was one goes with it. */
    aim(channel) {
      if (state.hosts[""]) state.hosts[channel] = state.hosts[""];
      delete state.hosts[""];
      state.to = channel;
    },
    onStartOver: () => {}, // a UI leaves what it has open, and what is written in it
    /** @type {"" | "again" | "lost"} whether there is a gateway, and how long it has not been there */
    link: "",
    retry() {
      tries = -1;
      app.link = "again";
      changed();
      wake();
    },
    /** @type {string | undefined} what the gateway calls itself, if it has a name */
    name: undefined,
    onName: () => {}, // gets another name, or nothing if there is none now
    onSettings: () => {}, // what GET /settings gives changed
    /** Gets the `channel`, `title` and `text` of a notification. A UI shows it as it can, and only that: what notifies is decided already. */
    onNotify: () => {},
    ways: [], // the other ways to log in, as waysOf() gives them
    /** @type {(path: string, input: object, on?: { show: (where: { url: string, give: (address: string) => void }) => void, signal: AbortSignal }) => Promise<any>} takes the person to the browser for one of those ways, and gives what it answered when they come back. A UI says how */
    goOut: undefined,
    onGoal: undefined, // gets the place that needs a goal to be created, and whether the screen stays where it is
    onAccount: undefined, // gets the account that a message needs, and the message, which was not sent, with its channel and what it quotes
    /** Another createApp takes its place, with the same session and the same state. */
    async replace(createOther) {
      const other = createOther(where, { state, quit });
      await other.login({ token: gateway.token });
      closed = true;
      gateway.close();
      return other;
    },
    call: gateway.call, download: gateway.download, now: gateway.now, isOffline: gateway.isOffline,
    /** Goes to a place, and creates it if there is none. If the screen `stays` where it is, it is only who the next message goes to. With a `goal` it is a chat. It throws what the gateway says. */
    visit: async (place, how) => follow(await visit(place, how), how?.stays),
    messages: messagesOf,
    /** Whether the row that is beside a conversation leaves some of it out. */
    hides(channel) {
      const shown = new Set(messagesOf(channel).map(({ id }) => id));
      return loadedOf(channel).some(({ id, content }) => content.text && !shown.has(id));
    },
    /** Whether it is not known yet if a channel has messages. */
    loading: (channel) => threads.get(channel)?.arrived === false,
    reach,
    jump,
    /** Asks for what is above what a screen has of a conversation, or below. It gives true if something came of it. */
    older: (channel) => more(channel, true),
    newer: (channel) => more(channel, false),
    latest,
    /** Whether something is above what is here of a conversation, or below. */
    hasOlder: (channel) => threads.get(channel)?.isWhole === false,
    hasNewer: (channel) => Boolean(threads.get(channel)?.isCut),
    /** What a bot is doing in a channel: who, the `type` of step, the `tool` that it uses, and its `machine` while it starts. */
    work(channel) {
      const work = rows.work.get(channel);
      const machine = app.machines(channel).find(({ bot, state }) => bot === work?.bot && (state === "starting" || state === "waking"));
      return work?.bot ? { ...work, machine, color: colorOf(work.bot) } : undefined;
    },
    /** What the machines of the agents do there for this person, as `Machine` in rows.js says. */
    machines: (channel) => (rows.channel.get(channel)?.machines ?? []).filter(({ state: is, host }) => is !== "asleep" || !host || host === (app.host(channel)?.name ?? host)).map((one) => ({ ...one, called: shownName(app, one.bot) })),
    /** Whether an agent works with what is written in a channel. In a conversation with one it always does, also with a command. */
    wakes(channel, text, quoted) {
      const { name, agents } = rows.channel.get(channel) ?? {};
      if (!name) return false;
      if (!agents) return isAgent(app, name.slice(1).split("/")[0]);
      const bots = Object.keys(agents).filter((bot) => agents[bot] !== "nothing");
      return (quoted?.thread || !text.startsWith("/")) && bots.some((bot) => isFor(bot, { bots, names: mentionsOf(text), quoted: () => quoted?.author, all: () => agents[bot] === "all" }));
    },
    /** What the button of the computer says, over the field: the `value` that is chosen, all that it `says` for a hint, where what is written runs, and how the computers are while no agent works. With `settings` nothing can run, and that is the section that solves it. Nothing if there is nothing to choose or to tell. */
    computer() {
      const nowhere = app.can("member") && !app.me().hosts?.some(({ missing }) => !missing);
      const host = app.host(state.channel ?? state.to) ?? (nowhere ? { missing: "there is none" } : undefined);
      const lines = app.work(state.channel) ? [] : machineLines(app.machines(state.channel), app.now());
      if (!host && !lines.length) return undefined;
      const where = host && (!host.title ? "There is no isolated place for the commands of the agents yet" : host.missing ? `${host.title} cannot be used now` : `Runs in ${host.title}`);
      const value = nowhere ? "No place to run · Open Computers" : !host ? stateWord({ state: lines[0].state }) : host.missing ? host.title : app.hosts(state.channel ?? state.to).find(({ checked }) => checked).short;
      return { host, value, where, settings: nowhere ? "machines" : undefined, lines: lines.map(({ text }) => text), says: [host && !where.includes(value) && value, value !== `Auto: ${host?.title}` && where, ...lines.map(({ text }) => text)].filter(Boolean), mark: lines[0]?.state, failed: lines.filter(({ state: is }) => is === "failed").length, moves: lines.some(({ moves }) => moves) };
    },
    /**
     * Where what is written in a channel runs, or with no channel yet: the place that the person chose there, or the one that the gateway says. Nothing if there is only one.
     * @returns {{ name: string, title: string, missing?: string } | undefined} `missing` is why it cannot be used now
     */
    host(channel) {
      const { hosts = [] } = app.me();
      const there = channel == null ? app.me().host : rows.channel.get(channel)?.host; // none where no agent is, whatever was picked
      const picked = state.hosts[channel ?? ""];
      const name = there && (picked && picked !== "auto" ? picked : there);
      const found = hosts.find((one) => one.name === name);
      return !name || (found && !found.missing && hosts.length < 2) ? undefined : found ?? { name, title: name, missing: "it is not there, or it is not for you" };
    },
    /** All of them, as options to choose one. The title of Auto can say why it is another one, and `short` only says which one it is. What it is `about` is where Auto runs now. */
    hosts(channel) {
      const now = app.host(channel);
      if (!now) return [];
      const picked = state.hosts[channel ?? ""] ?? "auto";
      const instead = channel == null ? app.me().instead : rows.channel.get(channel)?.instead;
      const auto = instead ? `Auto: ${instead.runs ?? "nothing runs"}, as ${instead.skipped} cannot be used now` : "Auto";
      const { hosts = [] } = app.me();
      const usual = hosts.find(({ name }) => name === (channel == null ? app.me().host : rows.channel.get(channel).host));
      const option = (name, title, { short = title, about } = {}) => ({ title, short, about, checked: name === picked, run() {
        state.hosts[channel ?? ""] = name;
        tell("");
      } });
      const said = { short: usual && !usual.missing ? `Auto: ${usual.title}` : "Auto", about: instead ? auto : usual && !usual.missing ? `Auto runs in ${usual.title} now` : undefined };
      return [option("auto", auto, said), ...hosts.filter(({ missing }) => !missing).map(({ name, title }) => option(name, title))];
    },
    /** Whether the person can use what has that `by`, to hide what the gateway would refuse. */
    can: (by) => allows(hello.role, by),
    last: () => last ?? 0,
    views: () => sorted("view"),
    view: listOf,
    refresh,
    /** A UI says it each time that it draws: whether it has the focus, because only then the person sees the channel that is on it. */
    look(focused) { if (live) alerts.look(focused ? state.channel ?? undefined : undefined, focused ? seenUpTo(state.channel) : undefined); },
    looking: alerts.looking,
    /** How many messages of a channel the person has not seen. */
    unseen: (channel) => channel === alerts.looking() ? 0 : rows.channel.get(channel)?.unseen ?? 0,
    /** Whether one of those says that something failed, so it is not taken for an answer. */
    hasFailed: (channel) => app.unseen(channel) > 0 && rows.channel.get(channel)?.failed > 0,
    /** What is new in all of it: whether there is anything, and how many messages name the person. */
    news() {
      const fresh = sorted("channel").filter(({ id }) => app.unseen(id) > 0);
      return { isNew: fresh.length > 0, named: fresh.reduce((all, { named }) => all + named, 0) };
    },
    places: () => sorted("channel"),
    placeName: (channel) => rows.channel.get(channel)?.name ?? "",
    /** The same as a person reads it, as shownPlace() says. */
    titleOf: (channel) => shownPlace(app, app.placeName(channel)),
    commands: () => commands,
    /** The people and the bots, which have a `model`. */
    agents: () => sorted("agent"),
    /** The row of the person, with `ways`, the services where they can be told of what no screen has seen, and `away`, the one that they chose. */
    me: () => sorted("agent").find(({ name }) => name === state.person) ?? {},
    colorOf,
    master: () => hello.master,
    /** @returns {Promise<boolean | void>} when it was attended, and false if it was not sent, so the screen keeps what was written. While it is not known whether it arrived it is in `state.unsure`: the same one again is not written twice, so a screen forgets it when the text changes */
    send: (text, channel, quoted) => {
      const before = moves;
      let host = app.host(channel) && state.hosts[channel];
      const gone = host && host !== "auto" && !app.me().hosts.some(({ name, missing }) => name === host && !missing);
      if (gone) { // where it would go now has other files, so the person sends it again having seen that
        tell(`${app.host(channel).title} cannot be used now, so this is Auto again. Send it again`);
        state.hosts[channel] = "auto";
        return Promise.resolve(false);
      }
      const { unsure } = state;
      state.unsure = undefined;
      const isAgain = unsure?.text === text && unsure.channel === channel && unsure.quoted?.id === quoted?.id && unsure.quoted?.thread === quoted?.thread;
      const once = isAgain ? unsure.once : Math.floor(Math.random() * Number.MAX_SAFE_INTEGER);
      return turn = turn.then(() => submit(text, channel, before, quoted, host, once));
    },
  };
  for (const event of ["online", "offline"]) addEventListener(event, () => closed || (event === "online" && app.link ? app.retry() : changed()));
  return app;
}
