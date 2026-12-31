/**
 * The chats: channels with a goal, where one agent does one thing for a person, inside their private conversation. Every channel there is one.
 * The person opens it, or an agent for another one or for itself. What is said in a chat wakes nobody else: its agent sends a message to the
 * channel where it was asked, and whoever opened it sends one to the chat.
 *
 * There is nothing to keep of a chat but its messages. The first one, the one that opens(), is what it was asked, and what each state is comes
 * from there and from the last thing that its agent said: with `end` it said how it ended, or until when it waits.
 *
 * Between two people it is the same, with one of them in the place of the agent: people-chats.js says how it is then.
 */
import { MAX_CHAIN } from "./attention.js";
import { Fatal, SAVED, opens } from "./db.js";
import { stateKey } from "./guri.js";
import { AWAY, isPutAway, lastMove, moveOf, peoplesState } from "./people-chats.js";
import { sameIn } from "./places.js";
import { askedIn, decide, isCommand } from "./turns.js";
import { shownName } from "./who.js";

const CHECK_MS = 60_000; // the longest timer: one does not count while the computer sleeps
const AGAIN = "Try again";
const SKIP = "Archive and skip it";
const ANYWAY = "Go on anyway";
const COLUMN = { needs: "blocked", working: "in progress", todo: "to do", waiting: "blocked", stopped: "blocked", done: "done" }; // one that is archived is in none
export const COLUMNS = ["to do", "in progress", "blocked", "done"];
/** The column that a status puts a chat in. A status can have it with other capitals. */
const columnOf = (status) => sameIn(COLUMNS, status ?? "");

/** @typedef {{ text: string, why?: string, many?: boolean, options: { title: string, note?: string }[] }} Question */
/** @typedef {{ done: string } | { reopened: true } | { failed: string } | { questions: Question[] } | { until: number } | { started: true } | { answered: true } | { came: true }} End how who is in charge said that a chat ended, or the time that it waits for. Only people say that they `started`, or that a question of theirs was `answered`, and only theirs says that its time `came` */
/** @typedef {{ channel: number, agent: string, asker?: string, opening: import("./guri.js").Message, rows: import("./guri.js").Message[] }} Chat `agent` is who is in charge, an agent or a person, `rows` are its messages with a text, and `asker` is the other one between two people */
/**
 * What a screen shows of a chat. `step` is a line of what happens with it, `host` where it runs if there is more than one place, `since` when that state started, `waits` the chats that it waits for, `until` the time, and `queued` why it did not start yet if nothing else holds it.
 * What is todo or waiting goes on alone: the first has not started, and the other waits for a time or for the chats that it opened. What was stopped only goes on when somebody writes in it.
 * One is done when its goal was met, and archived when it was put away, met or not, with the agent that did it in `step`: it has a `result`, which can be empty, only if it was met.
 * `column` is the one of a board: to do until its agent has worked, and blocked while it needs the person, waits or was stopped. A status with the
 * name of one puts it there until something new happens. In done, a person says that its goal was met, and taking a done one out opens it again.
 * `on` is who has to do something for it to go on, if somebody has to, and `offered` the agent that proposed one between people.
 * @typedef {{ agent: string, by: string, on?: string, offered?: string, from: number, state: "needs" | "working" | "todo" | "waiting" | "stopped" | "done" | "archived", column?: "to do" | "in progress" | "blocked" | "done", step: string, host?: string, since: number, waits: number[], until?: number, queued?: import("./machines.js").Queued, result?: string, needs?: { id: number, failed: boolean, text: string, questions: Question[] } }} Progress
 */

/** The path of a new channel inside another one, whose name is the first words of a text. */
export function pathFrom(guri, above, text, other = "chat") {
  const words = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[a-z0-9]+/g)?.slice(0, 5).join(" ").slice(0, 40).trim() ?? other;
  return numbered(guri, `${above}/${words}`);
}
/** The path itself, or with the first number that nothing has. */
function numbered(guri, path) {
  let free = path;
  for (let i = 2; guri.exists(guri.placed(free)); i++) free = `${path} ${i}`;
  return free;
}

/** @param {import("./guri.js").Guri} guri */
export function createChats(guri) {
  /** @type {Map<number, Chat>} by channel */
  const known = new Map();
  let timer;

  /** Reads again the messages of a channel, if it is a chat. */
  function read(channel) {
    const rows = guri.find("c.id = ? AND m.content ->> '$.text' IS NOT NULL", channel);
    const opening = rows.find(opens);
    if (!opening) return;
    const { to } = opens(opening);
    const pair = guri.pair(opening.path) ?? [];
    known.set(channel, { channel, agent: to ?? guri.botsIn(opening.path)[0], asker: to && (pair.find(({ name }) => name !== to)?.name ?? to), opening, rows });
  }
  /** Reads the chats that it could not read before. In a sealed database, one between people is closed until one of them logs in. */
  function load() {
    for (const { channel } of guri.sql(`SELECT DISTINCT channel FROM messages WHERE content -> '$.${SAVED}' IS NOT NULL`)) if (!known.has(channel)) read(channel);
  }
  load();

  /** The channels that a bot opened inside another one. */
  const byBots = new Set(guri.sql("SELECT m.content ->> '$.child' AS id FROM messages m JOIN agents a ON a.name = m.author WHERE m.content ->> '$.child' IS NOT NULL AND a.model IS NOT NULL").map(({ id }) => id));

  const fromOf = (channel) => opens(known.get(channel)?.opening)?.from;
  /** Whether nobody but people is in a private conversation. */
  const isPeoples = (path) => Boolean(guri.pair(path)?.every(({ model }) => !model));
  /** The bot that a chat sends messages to, and that can write in it: the one that opened it, or the one of the channel where a person did. Between people only the one that offered it, or any bot of that channel could write in what is theirs. */
  const openerOf = (message) => !message.person ? message.author : isPeoples(message.path) ? opens(message).offered : guri.botsIn(guri.channelPath(opens(message).from))[0];
  const called = (name) => shownName(guri, name);
  const nameOf = (channel) => guri.channelPath(channel).split("/").slice(2).join("/");
  /** The last thing that a person asked the agent. What another agent sends is not a reason to open again one that they archived. */
  const lastAsk = ({ opening, rows }) => rows.findLast((row) => row === opening || (row.person && !row.content.child));
  /** One that is closed is not known, as load() says, so it is neither archived nor done until somebody opens it. */
  const isArchived = (chat) => Boolean(chat) && (chat.asker ? isPutAway(chat) : lastAsk(chat).id <= (chat.opening.content.archived?.id ?? 0));

  /** What stopped a chat, until a person writes in it, also before if it was not read yet, or whoever opened it sends it something. What the chats that it opened send waits. */
  function stopOf({ opening, rows }) {
    const stop = rows.findLast(({ content }) => content.by);
    const goesOn = (row) => row.person ? row.id > stop.read && !row.content.child && !isCommand(row) : row.id > stop.id && row.content.from === opens(opening).from;
    return stop && !rows.some((row) => goesOn(row) || (row.id > stop.id && row.content.end)) ? stop : undefined;
  }

  /** The time that a word says that the chat waits for, until the agent is woken or a person archives it. */
  const untilOf = ({ channel, opening, rows }, word) => word?.id > (opening.content.archived?.id ?? 0) && !rows.some(({ id, content }) => id > word.id && content.from === channel) ? word.content.end?.until : undefined;

  /** The last thing that the agent said to end a turn. What it answers in one that is done, or that waits for a time, leaves it so, unless it says another end. */
  function lastWord(chat) {
    if (chat.asker) return lastMove(chat);
    const { agent, rows } = chat;
    const said = rows.filter(({ author, content }) => author === agent && !content.sent && !content.child && (!content.system || content.failed || content.end));
    const end = said.findLast(({ content }) => content.end || content.failed);
    const last = said.at(-1);
    return last && (end?.content.end?.done !== undefined || untilOf(chat, end)) ? end : last;
  }

  /** Whether the goal of a chat was met. */
  function isDone(channel) {
    const chat = known.get(channel);
    if (!chat) return false;
    if (isArchived(chat)) return chat.opening.content.archived.as === "done";
    if (chat.asker) return lastMove(chat)?.content.end.done !== undefined;
    return !decide(guri.stateOf(chat.agent, channel)) && lastWord(chat)?.content.end?.done !== undefined;
  }
  const isSkipped = (channel) => isArchived(known.get(channel)) && known.get(channel).opening.content.archived.as === "skipped";

  /** The chats that one still waits for before it starts. What a person writes in it starts it anyway. */
  const heldBy = (chat, { waiting }) => !opens(chat.opening).anyway && lastAsk(chat) === chat.opening && waiting.some(({ id }) => id === chat.opening.id) ? opens(chat.opening).waits.filter((one) => !isDone(one) && !isSkipped(one)) : [];

  /** What a bot does next in a channel, as decide() says it, but nothing in a chat that is archived or that waits for others, and only commands in one that was stopped. */
  function next(state) {
    const chat = known.get(state.channel);
    const work = decide(chat && stopOf(chat) ? { ...state, waiting: state.waiting.filter(isCommand) } : state);
    return work && chat && (isArchived(chat) || heldBy(chat, state).length) ? undefined : work;
  }

  /** When what waits for a chat could go on. One that is done can be archived later. */
  function endOf(chat) {
    if (!chat) return 0;
    const word = lastWord(chat);
    return word?.content.end?.done !== undefined ? word.at : chat.opening.content.archived?.at ?? word?.at ?? 0;
  }
  /** When a turn could start: one that waited for other chats, when the last of them ended. */
  const startOf = (message) => Math.max(message.at, opens(message)?.anyway ?? 0, ...(opens(message)?.waits ?? []).map((one) => endOf(known.get(one))));

  /** The open chats that the agent of one opened in it. */
  const openedIn = ({ channel, agent }) => [...known.values()].filter((one) => opens(one.opening).from === channel && one.opening.author === agent && !isDone(one.channel) && !isArchived(one)).map((one) => one.channel);

  /** How many chats cannot start because one does not go on, also through others. */
  function behind(channel) {
    const found = new Set([channel]);
    for (const one of found) for (const chat of known.values()) if (!chat.asker && !isArchived(chat) && heldBy(chat, guri.stateOf(chat.agent, chat.channel)).includes(one)) found.add(chat.channel);
    const count = found.size - 1;
    return count ? ` · ${count} ${count === 1 ? "chat" : "chats"} after it` : "";
  }

  /** What happens in a chat, without where somebody put it. */
  function stateOf(chat) {
    const { agent, channel, opening } = chat;
    const { archived } = opening.content;
    const { from, offered } = opens(opening);
    if (chat.asker) {
      const { state, ...more } = peoplesState(chat, called);
      return { agent, by: opening.author, from, offered, state, column: COLUMN[state], waits: [], ...more };
    }
    const asked = lastAsk(chat);
    const host = guri.hosts.label(guri.hosts.ofMessage(asked), guri.attention.starterOf(asked));
    const on = guri.pair(opening.path)?.find(({ model }) => !model)?.name;
    const row = (state, step, since, more) => ({ agent, by: opening.author, ...(state === "needs" && { on }), from, state, column: COLUMN[state], step, host, since, waits: [], ...more });
    if (isArchived(chat)) return row("archived", guri.agent(archived.by)?.model ? `by ${shownName(guri, archived.by)}` : "", archived.at, { result: archived.as === "done" ? lastWord(chat)?.content.end?.done ?? "" : undefined });

    const stop = stopOf(chat);
    if (stop) return row("stopped", `Stopped by ${shownName(guri, stop.content.by)}${behind(channel)}`, stop.at);
    const state = guri.stateOf(agent, channel);
    const work = next(state);
    const key = stateKey(agent, channel);
    if (work && !guri.isWorking(key)) return row("todo", "", startOf(askedIn(work.rows)), { queued: guri.queueOf(key) });
    if (work) return row("working", work.type === "tool" ? `Using ${work.open.call.name}` : "Thinking", startOf(askedIn(work.rows)));
    const held = heldBy(chat, state);
    const running = held.filter((one) => !isArchived(known.get(one)));
    if (running.length) return row("todo", `After ${running.map(nameOf).join(", ")}`, opening.at, { waits: running });
    if (held.length) {
      const question = { text: `Go on without ${held.map(nameOf).join(", ")}?`, why: "It was to be done before this one, and it was archived without being done.", options: [{ title: ANYWAY }] };
      return row("needs", "", Math.max(...held.map((one) => known.get(one).opening.content.archived.at)), { needs: { id: opening.id, failed: false, text: question.text, questions: [question] } });
    }

    const word = lastWord(chat);
    if (!word) return row("todo", "", opening.at);
    const { text, failed, end } = word.content;
    if (end?.done !== undefined) return row("done", "", word.at, { result: end.done });
    if (end?.reopened) return row("stopped", `Open again${behind(channel)}`, word.at);
    const until = untilOf(chat, word);
    if (until) return row("waiting", "Waiting until", word.at, { until });
    const opened = openedIn(chat);
    if (!failed && !end && opened.length) return row("waiting", `Waiting for ${opened.map(nameOf).join(", ")}`, word.at, { waits: opened });

    const why = end?.failed ?? (failed ? text : undefined);
    const questions = end?.questions ?? [{ text: why ?? (text || "It ended without saying anything"), options: why === undefined ? [] : [{ title: AGAIN }, { title: SKIP, note: "What waits for it goes on without it" }] }];
    return row("needs", "", word.at, { needs: { id: word.id, failed: why !== undefined, text: questions[0].text, questions } });
  }

  /** @returns {Progress | undefined} nothing if the channel is not one */
  function rowOf(channel) {
    const chat = known.get(channel);
    if (!chat) return undefined;
    const row = stateOf(chat);
    const [{ status }] = guri.sql("SELECT status FROM channels WHERE id = ?", channel);
    const column = columnOf(status);
    return row.state === "archived" || !column ? row : { ...row, column };
  }

  /** Somebody puts a chat in a column. */
  function put(channel, column, by) {
    const chat = known.get(channel);
    if (chat.asker) return putPeoples(chat, column, by);
    if (isArchived(chat)) return;
    const { state } = stateOf(chat);
    if (column === "done" && state === "working" && guri.agent(by)?.model) throw new Fatal("its agent works in it now, and says with chat/done that its goal is met");
    if (column === "done" && state !== "done") guri.meet(chat.agent, channel, by);
    if (column !== "done" && lastWord(chat)?.content.end?.done !== undefined) {
      guri.amend(lastWord(chat), by, { end: { done: null, reopened: true } });
      read(channel);
    }
  }

  /** The same between people. In progress says that who is in charge started, so only they put it there. */
  function putPeoples(chat, column, by) {
    const { state } = stateOf(chat);
    if (column === "in progress" && by !== chat.agent && state !== "working") throw new Fatal(`only ${chat.agent} can say that they started`, 403);
    if (column === "done" && state === "done") return;
    if (["done", "archived"].includes(state)) move(chat.channel, by, { is: "reopened" });
    if (column === "done") move(chat.channel, by, { is: "done" });
    else if (column === "in progress" && state !== "working") move(chat.channel, by, { is: "started" });
  }

  /** One of two people says how their chat is. */
  function move(channel, person, how) {
    const chat = known.get(channel);
    if (!chat.asker) throw new Fatal(`${chat.agent} says how this chat is. Write to it`, 400);
    const { id } = guri.dispatch({ channel, author: person, content: moveOf(chat, person, called(person), how) });
    guri.pump(); // for what waits for this chat, and for the time that it waits for
    return id;
  }

  /** What was put in a column goes where what happens says. */
  const release = (channel) => guri.sql("UPDATE channels SET status = NULL WHERE id = ? AND lower(status) IN (SELECT value FROM json_each(?))", channel, JSON.stringify(COLUMNS));

  /** Whether the agent of a chat put it in its column since then. What it says next, to end that turn, does not take it out. */
  const movedBy = ({ agent, channel }, since) => guri.logOf("channels", channel).some(({ at, by, was }) => "status" in was && by === agent && at >= since);

  /** Where what is said in a channel can end: there, and where each chat that led to it was asked. */
  const placesOf = (channel) => channel ? [guri.channelPath(channel), ...placesOf(fromOf(channel))] : [];

  /** Whether a path is where the chat of a turn was asked, or a chat that the bot opened from there. It can write in both, even if it reads neither. */
  function isNear(path, { bot, channel }) {
    const id = guri.exists(path) && guri.channelId(path);
    const isBelow = fromOf(id) === channel && openerOf(known.get(id).opening) === bot;
    return isBelow || fromOf(channel) === id;
  }

  /** No agent writes in an archived chat, because nobody would read it. */
  function checkOpen(id) {
    if (known.has(id) && isArchived(known.get(id))) throw new Fatal(`${guri.channelPath(id)} is archived, and only a person can open it again`);
  }

  function checkChain(asked) {
    if (guri.attention.isTooLong({ content: { asked } })) throw new Fatal(`${MAX_CHAIN} turns of agents led to this one. Ask the person before you go on`);
  }

  /** Makes a chat: a channel, with what has to be done in it. The one above has to be there. Between people, `to` is who is in charge and `offered` the bot that proposed it, if one did. With `isLinked` a message there leads to it already. */
  function start(path, author, goal, { text, from, waits = [], to, offered, isLinked, ...sent }) {
    guri.clearSettings(path);
    // Together, so closing in the middle does not leave a channel without what has to be done in it.
    const channel = guri.db.transaction(() => {
      const id = guri.channelId(path);
      guri.startGoal(id, goal);
      if (!isLinked) guri.dispatch({ channel: from, author, content: { text: "opened a chat", child: id } });
      guri.dispatch({ channel: id, author, content: { text, ...sent, [SAVED]: { from, waits, to, offered } } });
      return id;
    })();
    guri.pump();
    return channel;
  }

  /** A person asks the other one of a private conversation, an agent or a person, for something. `place` is where they asked it, which says the host. Between people, with `mine` the author does it for the other one. */
  function ask(path, author, goal, { host, place, mine, ...sent }) {
    const pair = guri.pair(path);
    const { name, model } = pair.find((one) => one.name !== author) ?? pair[0]; // it can be a conversation with oneself
    if (!model && guri.people.isGuest(name)) throw new Fatal(`${name} is a guest, and does not see private conversations`, 403);
    return start(path, author, goal, { ...sent, ...(model ? { host: guri.hosts.choose(host, author, place) } : { to: mine ? author : name }) });
  }

  /** Where a channel that a bot wants goes, and its name. A conversation alone, like @helper, has none: it is made of the goal. */
  function placeIn(wanted, person) {
    const names = String(wanted).split("/");
    const at = Math.max(names[0].startsWith("@") ? 1 : 2, names.length - 1);
    return { above: guri.pathOf(names.slice(0, at).join("/"), person), name: names.slice(at).join("/") };
  }

  /** Whether a channel that a bot wants is inside the conversation with an agent. */
  const isInside = (wanted, person) => Boolean(guri.pair(placeIn(wanted, person).above)?.some(({ model }) => model));

  function open({ channel, goal, text = goal, waits = [], host: wanted }, who) {
    const { bot, starter, channel: from, work } = who;
    if (!starter) throw new Fatal("only what a person asked for can have chats");
    const { above, name } = placeIn(channel, starter);
    guri.enter(above, starter);
    guri.needAccounts(starter, guri.botsIn(above));
    const host = guri.hosts.forChat(wanted, who);
    const before = [...new Set([waits].flat().map(Number))];
    const wrong = before.find((one) => !known.has(one) || one === from || !guri.isIn(starter, guri.channelPath(one)) || (isPeoples(guri.channelPath(one)) && openerOf(known.get(one).opening) !== bot));
    if (wrong !== undefined) throw new Fatal(`${wrong} is not a chat that it can wait for`);
    const { id: asked } = askedIn(work.rows);
    checkChain(asked);

    const path = name ? numbered(guri, guri.pathOf(`${above}/${name}`, starter)) : pathFrom(guri, above, String(goal));
    return start(path, bot, String(goal), { text: String(text), from, waits: before, sent: true, asked, host });
  }

  /** Makes the channel that a bot wants, which is a chat inside the conversation with an agent. One inside any other always has a goal. */
  function make(input, who) {
    const { channel, goal } = input;
    const person = who.starter ?? who.person;
    const path = guri.pathOf(channel, person);
    if (path.includes("/") && !String(goal ?? "").trim()) throw new Fatal(`${path} is inside another channel, so it needs a goal: send in goal, in one sentence, what has to be true to end it. If there is nothing to end, write in the channel above`, 400);
    if (isPeoples(path)) throw new Fatal("only a person asks something of another one. Offer it to the person with the call message/offer", 403);
    return isInside(channel, person) ? open(input, who) : guri.create(channel, person, who.bot, String(goal ?? ""));
  }

  /** A chat that the bot of a turn opened from there. */
  function openedBy(named, { bot, channel, starter, person }) {
    const chat = known.get(guri.enter(named, starter ?? person));
    if (chat?.opening.author !== bot || fromOf(chat.channel) !== channel) throw new Fatal(`${named} is not a chat that you opened from here`);
    return chat;
  }

  /** An agent stops a chat that it opened, as a person stops a turn. */
  async function stop(named, who) {
    const { channel } = openedBy(named, who);
    const [turn] = guri.turnsIn(channel);
    if (!turn) throw new Fatal(`${guri.channelPath(channel)} is not working now`);
    turn.stop(who.bot);
    await Bun.sleep(0); // so its turn ended, and what is sent to it now comes after
    return stopOf(known.get(channel)) ? "Stopped. What it did is still there." : "It stopped what it was doing, and goes on with what a person had written in it.";
  }

  /** What the agent of a stopped chat answers to the one that opened it: once, without tools and without a turn of its own, so it wakes nobody. */
  async function question(named, text, who) {
    const { agent, channel, ...chat } = openedBy(named, who);
    if (isArchived(chat) || !stopOf(chat)) throw new Fatal("only a chat that is stopped answers. Stop it first");
    const { id: asked } = askedIn(who.work.rows);
    checkChain(asked);
    const say = (author, said) => guri.dispatch({ channel, author, content: { text: said, sent: true, quiet: true, asked } });
    const row = say(who.bot, text);
    const added = "you are stopped. Answer only this, in words and without using tools. What you were doing goes on later";
    const { text: answer } = await guri.ask(agent, channel, [{ ...row, asks: true, starter: who.starter, host: guri.chats.hostOf(channel), content: { text, added } }], who.signal);
    who.signal?.throwIfAborted();
    if (!answer) throw new Error(`${agent} did not answer in words`);
    say(agent, answer);
    return answer;
  }

  /** Puts chats away, all before any other starts. Each one says if it was done, and what waits for it only goes on if it was, or if the person `skips` it. */
  function archive(channels, person, { by = person, skips } = {}) {
    for (const channel of channels) putAway(channel, person, by, skips);
    guri.pump();
    guri.onChange();
  }

  /** With the open chats that it opened, and theirs, unless it is done. */
  function putAway(channel, person, by, skips) {
    const { state, column } = rowOf(channel);
    if (state === "archived") return;
    const { opening } = known.get(channel);
    const as = column === "done" ? "done" : skips ? "skipped" : undefined;
    release(channel);
    guri.change("channels", channel, by, ...(skips ? [{ skipped: false }, { skipped: true }] : [{ archived: false }, { archived: true }]), () => guri.alter(opening.id, { archived: { id: guri.lastId(), at: Date.now(), by, as } }));
    read(channel);
    for (const { work, stop } of guri.turns.values()) if (work.channel === channel) stop.abort(person); // also when an agent does it for them, or it would be a failure to tell them of
    if (as !== "done") for (const one of openedIn(known.get(channel))) if (rowOf(one).column !== "done") putAway(one, person, by);
  }

  const isOpenedBy = (channel, bot, person) => known.get(channel)?.opening.author === bot && guri.isIn(person, guri.channelPath(channel));

  /** An agent puts away chats that it opened, all or none, for the person who asks. */
  function archiveOwn(channels, { bot, person }) {
    if (guri.agent(person).model) throw new Fatal("only a person can ask for that", 403);
    const wrong = channels.find((one) => !isOpenedBy(Number(one), bot, person));
    if (wrong !== undefined) throw new Fatal(`${wrong} is not the id of a chat that you opened for ${person}`);
    archive(channels.map(Number), person, { by: bot });
    return "Archived.";
  }

  /** How a chat that a bot opened is, if everybody who reads where it answers now can know of it. */
  function ownOf(channel, { bot, person, starter = person, channel: here }) {
    if (!isOpenedBy(channel, bot, starter) || (fromOf(channel) !== here && !placesOf(here).every((path) => guri.pair(path)))) return undefined;
    return { state: rowOf(channel).state, waits: opens(known.get(channel).opening).waits };
  }

  /** A person starts one without what it waited for. */
  function startAnyway(channel) {
    const { opening } = known.get(channel);
    guri.alter(opening.id, { [SAVED]: { anyway: Date.now() } });
    read(channel);
    guri.pump();
    guri.onChange();
  }

  /** Whether what is written in a chat can be sealed now. */
  const isOpen = (channel) => !guri.sealed || guri.locks.open.has(guri.locks.rootOf(guri.channelPath(channel)));

  /** Wakes the agents of the chats whose time came, also while the gateway was closed, and tells the people of theirs. The ones that work are looked at when they end. */
  function wake() {
    clearTimeout(timer);
    const now = Date.now();
    const waiting = [...known.values()].filter((chat) => !chat.asker && !isArchived(chat) && !decide(guri.stateOf(chat.agent, chat.channel)))
      .map((chat) => ({ ...chat, word: lastWord(chat), until: untilOf(chat, lastWord(chat)) })).filter(({ word, until }) => until && word.at >= guri.sessions.accessOf(guri.attention.starterOf(word)).since); // not for who had that name before
    for (const { channel, agent, word, until } of waiting) {
      if (until <= now) guri.dispatch({ channel, author: agent, content: { text: "The time that this chat waited for came. Go on with it.", sent: true, asked: word.read, from: channel } }); // from the agent, so it counts for MAX_CHAIN
    }
    const theirs = [...known.values()].filter((chat) => chat.asker && !isArchived(chat)).flatMap((chat) => ({ ...chat, until: lastMove(chat)?.content.end.until })).filter(({ until }) => until);
    for (const { channel, agent, asker, until } of theirs) {
      if (until <= now && isOpen(channel)) guri.dispatch({ channel, author: asker, content: { text: `The time that ${called(agent)} waited for came.`, system: true, end: { came: true } } }); // from the other one, or it would not be new for who is in charge
    }
    const next = Math.min(...[...waiting, ...theirs].map(({ until }) => until).filter((until) => until > now));
    if (next < Infinity) timer = setTimeout(() => guri.stopped || guri.pump(), Math.min(next - now, CHECK_MS));
  }

  return {
    next, startOf, rowOf, put, move, start, ask, make, stop, question, archive, archiveOwn, ownOf, startAnyway, placesOf, wake,
    /** For when some channels opened. */
    load() {
      load();
      guri.pump();
    },
    has: (channel) => known.has(channel),
    isByBot: (channel) => byBots.has(channel),
    /** Where it runs now. Nothing if the channel is not a chat with an agent. */
    hostOf: (channel) => known.has(channel) && !known.get(channel).asker ? guri.hosts.ofMessage(lastAsk(known.get(channel))) : undefined,
    /** How each chat that one waited for is, for its agent. */
    waitedBy: (channel) => Object.fromEntries((opens(known.get(channel)?.opening)?.waits ?? []).map((one) => [guri.channelPath(one), isDone(one) ? "done" : isArchived(known.get(one)) ? "archived, and not done" : "not done yet"])),
    isNear, checkOpen, checkChain, openingOf: (channel) => known.get(channel)?.opening,
    /** Who a message between a chat and where it was asked is for. */
    heardBy: ({ channel, content: { from } }) => fromOf(from) === channel ? openerOf(known.get(from).opening) : known.get(channel)?.agent,
    /** A message was saved or changed. */
    changed({ id, author, person, channel, content }) {
      if (content.child && !person) byBots.add(content.child);
      if (!content[SAVED] && (!known.has(channel) || content.text === undefined)) return;
      read(channel);
      const chat = known.get(channel);
      if (chat.asker) {
        if (content[SAVED] || content.end) release(channel);
        return;
      }
      const ask = lastAsk(chat);
      const endsTurn = author === chat.agent && !content.child && !content.sent && (!content.system || content.failed);
      if (id === ask.id || (endsTurn && (content.end?.done !== undefined || !movedBy(chat, ask.at)))) release(channel);
    },
    /** Somebody deleted a message. What a plugin says of the chat goes too, because it can come from there. */
    deleted({ channel }) {
      if (!known.has(channel)) return;
      guri.alter(known.get(channel).opening.id, { summary: null });
      read(channel);
    },
    columnOf,
  };
}

/** The ones of a tool of a bot, whatever way it wrote them. */
function questionsOf(given) {
  const questions = [given].flat().map((one) => typeof one === "string" ? { text: one } : one ?? {})
    .map(({ text, why, many, options = [] }) => ({ text, why, many: Boolean(many), options: options.map((option) => typeof option === "string" ? { title: option } : { title: String(option.title), note: option.note }) }));
  if (!questions.length || !questions.every(({ text }) => text)) throw new Fatal("each question needs a text");
  return questions;
}

/** A time that a bot wrote, in UTC if it does not say another zone. */
function timeOf(text) {
  const [, day, hour, zone = "Z"] = String(text).match(/^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d(?::\d\d)?)(Z|[+-]\d\d:\d\d)?$/) ?? [];
  const at = Date.parse(`${day}T${hour}${zone}`);
  if (!(at > Date.now())) throw new Fatal(`write a time that has not passed, in UTC, like 2027-01-31T09:00. Now it is ${new Date().toISOString().slice(0, 16)}`);
  return at;
}

/** The same, from a person or a plugin. */
export function whenOf(text) {
  try { return timeOf(text); } catch ({ message }) { throw new Fatal(message, 400); }
}

/** What a person answered, as they would write it. Only one that they write in the field can be a command. */
function answerOf(questions, answers) {
  const given = questions.map(({ text }, i) => ({ text, answer: [answers?.[i] ?? []].flat().join(", ").trim() })).filter(({ answer }) => answer);
  if (!given.length) throw new Fatal("there is no answer", 400);
  const text = questions.length === 1 ? given[0].answer : given.map((one) => `${one.text} ${one.answer}`).join("\n");
  return text.startsWith("/") ? ` ${text}` : text;
}

/** The paths of the chats, which createPaths() adds to the others. */
export function chatsPaths(guri) {
  /** An end is of the chat where the bot is, and it counts when its answer ends. */
  const ending = (read) => (input, { channel, work }) => {
    if (!guri.chats.has(channel)) throw new Fatal("this channel is not a chat with a goal: say it in your answer");
    const end = read(input, work);
    return { text: end.until ? `Saved: it goes on at ${new Date(end.until).toLocaleString("sv")} in the clock of this computer.` : "Saved.", end };
  };
  const chatOf = (named, person) => {
    const channel = guri.enter(named, person);
    if (!guri.chats.has(channel)) throw new Fatal("that channel is not a chat", 400);
    return channel;
  };

  return {
    "POST /channels/:channel/questions": {
      by: "bot", params: ["channel", "text"], help: "ask something in a chat that you opened and stopped",
      call: "{channel, text}: asks the agent of a chat that you opened and stopped, like what it was doing and what is missing. It answers here at once, and stays stopped.",
      run: ({ channel, text }, who) => guri.chats.question(channel, String(text), who),
    },
    "chat/done": { by: "bot", params: ["result?"], help: "say that the goal of a chat is met", call: "{result}: in a chat with a goal, says that its goal is met. result is what the person sees in its card. It goes to nobody else.", run: ending(({ result = "" }) => ({ done: String(result) })) },
    "chat/failed": { by: "bot", params: ["why"], help: "say that the goal of a chat cannot be met", call: "{why}: in a chat with a goal, says that you cannot meet its goal, and why. The person decides what to do.", run: ending(({ why }) => ({ failed: String(why) })) },
    "chat/ask": {
      by: "bot", params: ["questions"], help: "ask the person something in a chat",
      call: "{questions: [{text, why?, many?, options: [{title, note?}]}]}: in a chat with a goal, asks the person what you need to go on. Give options when you can: they can always write another answer. many lets them choose more than one. End your answer after it.",
      run: ending(({ questions }) => ({ questions: questionsOf(questions) })),
    },
    "chat/wait": {
      by: "bot", params: ["until"], help: "wait for a time in a chat, and go on then",
      call: "{until}: in a chat with a goal that cannot go on before a time, waits for it, and then you are woken in this same channel to go on. until is in UTC, like 2027-01-31T09:00: turn the time of the person into it. The person has nothing to do meanwhile. End your answer after it.",
      run: ending(({ until }, { rows }) => {
        guri.chats.checkChain(askedIn(rows).id);
        return { until: timeOf(until) };
      }),
    },
    "POST /channels/:channel/answers": {
      by: "member", params: ["channel", "id", "answers", "host?"], help: "answer what the agent or the person in charge of a chat asks. id is the one in needs, and answers has one for each question, in order: a text, a list of them, or null to skip it",
      run({ channel: named, id, answers, host }, { person }) {
        const channel = chatOf(named, person);
        const { needs, on, agent } = guri.chats.rowOf(channel);
        if (needs?.id !== Number(id)) throw new Fatal("it does not ask that anymore", 409);
        const text = answerOf(needs.questions, [answers].flat());
        if (!guri.agent(agent).model) {
          if (person !== on) throw new Fatal(`only ${on} can answer that`, 403);
          if (needs.failed && text === AWAY) return guri.chats.archive([channel], person) ?? {};
          return { id: guri.dispatch({ channel, author: person, content: { text, end: { answered: true } } }).id };
        }
        if (needs.failed && text === SKIP) return guri.chats.archive([channel], person, { skips: true }) ?? {};
        if (needs.id === guri.chats.openingOf(channel).id && text === ANYWAY) return guri.chats.startAnyway(channel) ?? {};
        return { id: guri.send(text, { channel, author: person, host }).id };
      },
    },
    "POST /channels/:channel/progress": {
      by: "member", params: ["channel", "is", "text?", "until?"], texts: ["text"], help: "say how a chat between two people is. Who is in charge says that they started, failed, with why in text, asks, with the question in text, or waits, with until in UTC, like 2027-01-31T09:00. Any of the two says that it is done, with its result in text if it has one, or that it is reopened",
      run: ({ channel, is, text, until }, { person }) => ({ id: guri.chats.move(chatOf(channel, person), person, { is, text: String(text ?? ""), until: is === "waits" ? whenOf(until) : undefined }) }),
    },
    "POST /channels/:channel/archive": {
      by: "member bot", params: ["channel"], help: "put a chat away, done or not, and stop it if it was working. One that is not done takes the open chats that it opened with it. What waits for one that is not done asks the person before it goes on. Writing in one with an agent opens it again",
      call: "{channel}: cancels chats that you opened, only when a person asks you to. channel has their ids, like [12, 13], which GET /channels says: to cancel a chain send all of them at once, and none starts. Only the person can open them again.",
      run: ({ channel }, who) => who.tool ? guri.chats.archiveOwn([channel].flat(), who) : guri.chats.archive([chatOf(channel, who.person)], who.person) ?? {},
    },
  };
}
