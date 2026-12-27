/**
 * The tasks: channels with a goal, where one agent does one thing for a person, inside their private conversation. Every channel there is one.
 * The person opens it, or an agent for another one or for itself. What is said in a task wakes nobody else: its agent sends a message to the
 * channel where it was asked, and whoever opened it sends one to the task.
 *
 * There is nothing to keep of a task but its messages. The first one, with `task`, is what it was asked, and what each state is comes
 * from there and from the last thing that its agent said: with `end` it said how it ended, or until when it waits.
 */
import { MAX_CHAIN } from "./attention.js";
import { Fatal } from "./db.js";
import { stateKey } from "./guri.js";
import { askedIn, decide, isCommand } from "./turns.js";

const CHECK_MS = 60_000; // the longest timer: one does not count while the computer sleeps
const AGAIN = "Try again";
const SKIP = "Archive and skip it";
const ANYWAY = "Go on anyway";
const COLUMN = { needs: "blocked", working: "in progress", todo: "to do", waiting: "blocked", stopped: "blocked", done: "done" }; // one that is archived is in none
const COLUMNS = ["to do", "in progress", "blocked", "done"];

/** @typedef {{ text: string, why?: string, many?: boolean, options: { title: string, note?: string }[] }} Question */
/** @typedef {{ done: string } | { reopened: true } | { failed: string } | { questions: Question[] } | { until: number }} End how an agent said that its task ended, or the time that it waits for */
/** @typedef {{ channel: number, agent: string, opening: import("./guri.js").Message, rows: import("./guri.js").Message[] }} Task `rows` are its messages with a text */
/**
 * What a screen shows of a task. `step` is a line of what happens with it, `host` where it runs if there is more than one place, `since` when that state started, `waits` the tasks that it waits for, and `until` the time.
 * What is todo or waiting goes on alone: the first has not started, and the other waits for a time or for the tasks that it opened. What was stopped only goes on when somebody writes in it.
 * One is done when its goal was met, and archived when it was put away, met or not, with the agent that did it in `step`: it has a `result`, which can be empty, only if it was met.
 * `column` is the one of a board: to do until its agent has worked, and blocked while it needs the person, waits or was stopped. A status with the
 * name of one puts it there until something new happens. In done, a person says that its goal was met, and taking a done one out opens it again.
 * @typedef {{ agent: string, by: string, from: number, state: "needs" | "working" | "todo" | "waiting" | "stopped" | "done" | "archived", column?: "to do" | "in progress" | "blocked" | "done", step: string, host?: string, since: number, waits: number[], until?: number, result?: string, needs?: { id: number, failed: boolean, text: string, questions: Question[] } }} TaskRow
 */

/** The path of a new channel inside another one, whose name is the first words of a text. */
export function pathFrom(guri, above, text, other = "task") {
  const words = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[a-z0-9]+/g)?.slice(0, 5).join(" ").slice(0, 40).trim() ?? other;
  let path = `${above}/${words}`;
  for (let i = 2; guri.exists(path); i++) path = `${above}/${words} ${i}`;
  return path;
}

/** @param {import("./guri.js").Guri} guri */
export function createTasks(guri) {
  /** @type {Map<number, Task>} by channel */
  const known = new Map();
  let timer;

  /** Reads again the messages of a channel, if it is a task. */
  function read(channel) {
    const rows = guri.find("c.id = ? AND m.content ->> '$.text' IS NOT NULL", channel);
    const opening = rows.find(({ content }) => content.task);
    if (opening) known.set(channel, { channel, agent: guri.botsIn(opening.path)[0], opening, rows });
  }
  for (const { channel } of guri.sql("SELECT DISTINCT channel FROM messages WHERE content -> '$.task' IS NOT NULL")) read(channel);

  const fromOf = (channel) => known.get(channel)?.opening.content.task.from;
  /** The bot that a task sends messages to: the one that opened it, or the one of the channel where a person did. */
  const openerOf = ({ person, author, content }) => person ? guri.botsIn(guri.channelPath(content.task.from))[0] : author;
  const nameOf = (channel) => guri.channelPath(channel).split("/").slice(2).join("/");
  /** The last thing that a person asked the agent. What another agent sends is not a reason to open again one that they archived. */
  const lastAsk = ({ opening, rows }) => rows.findLast((row) => row === opening || (row.person && !row.content.child));
  const isArchived = (task) => lastAsk(task).id <= (task.opening.content.archived?.id ?? 0);

  /** What stopped a task, until a person writes in it, also before if it was not read yet, or whoever opened it sends it something. What the tasks that it opened send waits. */
  function stopOf({ opening, rows }) {
    const stop = rows.findLast(({ content }) => content.by);
    const goesOn = (row) => row.person ? row.id > stop.read && !row.content.child && !isCommand(row) : row.id > stop.id && row.content.from === opening.content.task.from;
    return stop && !rows.some((row) => goesOn(row) || (row.id > stop.id && row.content.end)) ? stop : undefined;
  }

  /** The time that a word says that the task waits for, until the agent is woken or a person archives it. */
  const untilOf = ({ channel, opening, rows }, word) => word?.id > (opening.content.archived?.id ?? 0) && !rows.some(({ id, content }) => id > word.id && content.from === channel) ? word.content.end?.until : undefined;

  /** The last thing that the agent said to end a turn. What it answers in one that is done, or that waits for a time, leaves it so, unless it says another end. */
  function lastWord(task) {
    const { agent, rows } = task;
    const said = rows.filter(({ author, content }) => author === agent && !content.sent && !content.child && (!content.system || content.failed || content.end));
    const end = said.findLast(({ content }) => content.end || content.failed);
    const last = said.at(-1);
    return last && (end?.content.end?.done !== undefined || untilOf(task, end)) ? end : last;
  }

  /** Whether the goal of a task was met. */
  function isDone(channel) {
    const task = known.get(channel);
    if (isArchived(task)) return task.opening.content.archived.as === "done";
    return !decide(guri.stateOf(task.agent, channel)) && lastWord(task)?.content.end?.done !== undefined;
  }
  const isSkipped = (channel) => isArchived(known.get(channel)) && known.get(channel).opening.content.archived.as === "skipped";

  /** The tasks that one still waits for before it starts. What a person writes in it starts it anyway. */
  const heldBy = (task, { waiting }) => !task.opening.content.task.anyway && lastAsk(task) === task.opening && waiting.some(({ id }) => id === task.opening.id) ? task.opening.content.task.waits.filter((one) => !isDone(one) && !isSkipped(one)) : [];

  /** What a bot does next in a channel, as decide() says it, but nothing in a task that is archived or that waits for others, and only commands in one that was stopped. */
  function next(state) {
    const task = known.get(state.channel);
    const work = decide(task && stopOf(task) ? { ...state, waiting: state.waiting.filter(isCommand) } : state);
    return work && task && (isArchived(task) || heldBy(task, state).length) ? undefined : work;
  }

  /** When what waits for a task could go on. One that is done can be archived later. */
  function endOf(task) {
    const word = lastWord(task);
    return word?.content.end?.done !== undefined ? word.at : task.opening.content.archived?.at ?? word?.at ?? 0;
  }
  /** When a turn could start: one that waited for other tasks, when the last of them ended. */
  const startOf = ({ at, content: { task } }) => Math.max(at, task?.anyway ?? 0, ...(task?.waits ?? []).map((one) => endOf(known.get(one))));

  /** The open tasks that the agent of one opened in it. */
  const openedIn = ({ channel, agent }) => [...known.values()].filter((one) => one.opening.content.task.from === channel && one.opening.author === agent && !isDone(one.channel) && !isArchived(one)).map((one) => one.channel);

  /** How many tasks cannot start because one does not go on, also through others. */
  function behind(channel) {
    const found = new Set([channel]);
    for (const one of found) for (const task of known.values()) if (!isArchived(task) && heldBy(task, guri.stateOf(task.agent, task.channel)).includes(one)) found.add(task.channel);
    const count = found.size - 1;
    return count ? ` · ${count} ${count === 1 ? "task" : "tasks"} after it` : "";
  }

  /** What happens in a task, without where somebody put it. */
  function stateOf(task) {
    const { channel } = task;
    const { agent, opening } = task;
    const { task: { from }, archived } = opening.content;
    const host = guri.hosts.label(guri.hosts.ofMessage(lastAsk(task)));
    const row = (state, step, since, more) => ({ agent, by: opening.author, from, state, column: COLUMN[state], step, host, since, waits: [], ...more });
    if (isArchived(task)) return row("archived", guri.agent(archived.by)?.model ? `by ${archived.by}` : "", archived.at, { result: archived.as === "done" ? lastWord(task)?.content.end?.done ?? "" : undefined });

    const stop = stopOf(task);
    if (stop) return row("stopped", `Stopped by ${stop.content.by}${behind(channel)}`, stop.at);
    const state = guri.stateOf(agent, channel);
    const work = next(state);
    if (work) return row("working", work.type === "tool" ? `Using ${work.open.call.name}` : "Thinking", startOf(askedIn(work.rows)));
    const held = heldBy(task, state);
    const running = held.filter((one) => !isArchived(known.get(one)));
    if (running.length) return row("todo", `After ${running.map(nameOf).join(", ")}`, opening.at, { waits: running });
    if (held.length) {
      const question = { text: `Go on without ${held.map(nameOf).join(", ")}?`, why: "It was to be done before this one, and it was archived without being done.", options: [{ title: ANYWAY }] };
      return row("needs", "", Math.max(...held.map((one) => known.get(one).opening.content.archived.at)), { needs: { id: opening.id, failed: false, text: question.text, questions: [question] } });
    }

    const word = lastWord(task);
    if (!word) return row("todo", "", opening.at);
    const { text, failed, end } = word.content;
    if (end?.done !== undefined) return row("done", "", word.at, { result: end.done });
    if (end?.reopened) return row("stopped", `Open again${behind(channel)}`, word.at);
    const until = untilOf(task, word);
    if (until) return row("waiting", "Waiting until", word.at, { until });
    const opened = openedIn(task);
    if (!failed && !end && opened.length) return row("waiting", `Waiting for ${opened.map(nameOf).join(", ")}`, word.at, { waits: opened });

    const why = end?.failed ?? (failed ? text : undefined);
    const questions = end?.questions ?? [{ text: why ?? (text || "It ended without saying anything"), options: why === undefined ? [] : [{ title: AGAIN }, { title: SKIP, note: "What waits for it goes on without it" }] }];
    return row("needs", "", word.at, { needs: { id: word.id, failed: why !== undefined, text: questions[0].text, questions } });
  }

  /** @returns {TaskRow | undefined} nothing if the channel is not one */
  function rowOf(channel) {
    const task = known.get(channel);
    if (!task) return undefined;
    const row = stateOf(task);
    const [{ status }] = guri.sql("SELECT status FROM channels WHERE id = ?", channel);
    if (row.state === "archived" || !COLUMNS.includes(status)) return row;
    return { ...row, column: status };
  }

  /** Somebody puts a task in a column. */
  function put(channel, column, by) {
    const task = known.get(channel);
    if (isArchived(task)) return;
    const { state } = stateOf(task);
    if (column === "done" && state === "working" && guri.agent(by)?.model) throw new Fatal("its agent works in it now, and says with task/done that its goal is met");
    if (column === "done" && state !== "done") guri.meet(task.agent, channel, by);
    if (column !== "done" && lastWord(task)?.content.end?.done !== undefined) {
      guri.amend(lastWord(task), by, { end: { done: null, reopened: true } });
      read(channel);
    }
  }

  /** What was put in a column goes where what happens says. */
  const release = (channel) => guri.sql(`UPDATE channels SET status = NULL WHERE id = ? AND status IN (${COLUMNS.map(() => "?")})`, channel, ...COLUMNS);

  /** Whether the agent of a task put it in its column since then. What it says next, to end that turn, does not take it out. */
  const movedBy = ({ agent, channel }, since) => guri.logOf("channels", channel).some(({ at, by, was }) => "status" in was && by === agent && at >= since);

  /** Where what is said in a channel can end: there, and where each task that led to it was asked. */
  const placesOf = (channel) => channel ? [guri.channelPath(channel), ...placesOf(fromOf(channel))] : [];

  /** Whether a path is where the task of a turn was asked, or a task that the bot opened from there. It can write in both, even if it reads neither. */
  function isNear(path, { bot, channel }) {
    const id = guri.exists(path) && guri.channelId(path);
    const isBelow = fromOf(id) === channel && openerOf(known.get(id).opening) === bot;
    return isBelow || fromOf(channel) === id;
  }

  /** No agent writes in an archived task, because nobody would read it. */
  function checkOpen(id) {
    if (known.has(id) && isArchived(known.get(id))) throw new Fatal(`${guri.channelPath(id)} is archived, and only a person can open it again`);
  }

  function checkChain(asked) {
    if (guri.attention.isTooLong({ content: { asked } })) throw new Fatal(`${MAX_CHAIN} turns of agents led to this one. Ask the person before you go on`);
  }

  /** Makes a task: a channel, with what has to be done in it. The one above has to be there. */
  function start(path, author, goal, { text, from, waits = [], ...sent }) {
    // Together, so closing in the middle does not leave a channel without what has to be done in it.
    const channel = guri.db.transaction(() => {
      const id = guri.channelId(path);
      guri.sql("UPDATE channels SET goal = ? WHERE id = ?", goal, id);
      guri.dispatch({ channel: from, author, content: { text: "opened a task", child: id } });
      guri.dispatch({ channel: id, author, content: { text, ...sent, task: { from, waits } } });
      return id;
    })();
    guri.pump();
    return channel;
  }

  function open({ agent, goal, text, name, waits = [], host: wanted }, who) {
    const { bot, starter, channel: from, work } = who;
    const doer = String(agent ?? bot).replace(/^@/, "");
    if (!starter) throw new Fatal("only what a person asked for can have tasks");
    if (!guri.agent(doer)?.model) throw new Fatal(`there is no bot called ${doer}`);
    guri.needAccounts(starter, [doer]);
    const host = guri.hosts.forTask(wanted, who);
    const before = [...new Set([waits].flat().map(Number))];
    const wrong = before.find((one) => !known.has(one) || one === from || !guri.isIn(starter, guri.channelPath(one)));
    if (wrong !== undefined) throw new Fatal(`${wrong} is not a task that it can wait for`);
    const { id: asked } = askedIn(work.rows);
    checkChain(asked);

    const above = guri.pathOf(`@${doer}`, starter);
    const path = pathFrom(guri, above, String(name ?? goal));
    guri.channelId(above);
    return { channel: start(path, bot, String(goal), { text: String(text), from, waits: before, sent: true, asked, host }), path };
  }

  /** A task that the bot of a turn opened from there. */
  function openedBy(named, { bot, channel, starter, person }) {
    const task = known.get(guri.enter(named, starter ?? person));
    if (task?.opening.author !== bot || fromOf(task.channel) !== channel) throw new Fatal(`${named} is not a task that you opened from here`);
    return task;
  }

  /** An agent stops a task that it opened, as a person stops a turn. */
  async function stop(named, who) {
    const { agent, channel } = openedBy(named, who);
    const turn = guri.turns.get(stateKey(agent, channel));
    if (!turn) throw new Fatal(`${guri.channelPath(channel)} is not working now`);
    turn.stop.abort(who.bot);
    await Bun.sleep(0); // so its turn ended, and what is sent to it now comes after
    return stopOf(known.get(channel)) ? "Stopped. What it did is still there." : "It stopped what it was doing, and goes on with what a person had written in it.";
  }

  /** What the agent of a stopped task answers to the one that opened it: once, without tools and without a turn of its own, so it wakes nobody. */
  async function question(named, text, who) {
    const { agent, channel, ...task } = openedBy(named, who);
    if (isArchived(task) || !stopOf(task)) throw new Fatal("only a task that is stopped answers. Stop it first");
    const { id: asked } = askedIn(who.work.rows);
    checkChain(asked);
    const say = (author, said) => guri.dispatch({ channel, author, content: { text: said, sent: true, quiet: true, asked } });
    const row = say(who.bot, text);
    const only = `${text}\n\n[Added by guri: you are stopped. Answer only this, in words and without using tools. What you were doing goes on later]`;
    const { text: answer } = await guri.ask(agent, channel, [{ ...row, asks: true, starter: who.starter, host: guri.tasks.hostOf(channel), content: { text: only } }], who.signal);
    who.signal?.throwIfAborted();
    if (!answer) throw new Error(`${agent} did not answer in words`);
    say(agent, answer);
    return answer;
  }

  /** Puts tasks away, all before any other starts. Each one says if it was done, and what waits for it only goes on if it was, or if the person `skips` it. */
  function archive(channels, person, { by = person, skips } = {}) {
    for (const channel of channels) putAway(channel, person, by, skips);
    guri.pump();
    guri.onChange();
  }

  /** With the open tasks that it opened, and theirs, unless it is done. */
  function putAway(channel, person, by, skips) {
    const { state, column } = rowOf(channel);
    if (state === "archived") return;
    const { opening } = known.get(channel);
    const as = column === "done" ? "done" : skips ? "skipped" : undefined;
    release(channel);
    guri.change("channels", channel, by, ...(skips ? [{ skipped: false }, { skipped: true }] : [{ archived: false }, { archived: true }]), () => guri.sql("UPDATE messages SET content = jsonb_set(content, '$.archived', jsonb(?)) WHERE id = ?", JSON.stringify({ id: guri.lastId(), at: Date.now(), by, as }), opening.id));
    read(channel);
    for (const { work, stop } of guri.turns.values()) if (work.channel === channel) stop.abort(person); // also when an agent does it for them, or it would be a failure to tell them of
    if (as !== "done") for (const one of openedIn(known.get(channel))) if (rowOf(one).column !== "done") putAway(one, person, by);
  }

  const isOpenedBy = (channel, bot, person) => known.get(channel)?.opening.author === bot && guri.isIn(person, guri.channelPath(channel));

  /** An agent puts away tasks that it opened, all or none, for the person who asks. */
  function archiveOwn(channels, { bot, person }) {
    if (guri.agent(person).model) throw new Fatal("only a person can ask for that", 403);
    const wrong = channels.find((one) => !isOpenedBy(Number(one), bot, person));
    if (wrong !== undefined) throw new Fatal(`${wrong} is not the id of a task that you opened for ${person}`);
    archive(channels.map(Number), person, { by: bot });
    return "Archived.";
  }

  /** How a task that a bot opened is, if everybody who reads where it answers now can know of it. */
  function ownOf(channel, { bot, person, starter = person, channel: here }) {
    if (!isOpenedBy(channel, bot, starter) || (fromOf(channel) !== here && !placesOf(here).every((path) => guri.pair(path)))) return undefined;
    return { state: rowOf(channel).state, waits: known.get(channel).opening.content.task.waits };
  }

  /** A person starts one without what it waited for. */
  function startAnyway(channel) {
    guri.sql("UPDATE messages SET content = jsonb_set(content, '$.task.anyway', ?) WHERE id = ?", Date.now(), known.get(channel).opening.id);
    read(channel);
    guri.pump();
    guri.onChange();
  }

  /** Wakes the agents of the tasks whose time came, also while the gateway was closed. The ones that work are looked at when they end. */
  function wake() {
    clearTimeout(timer);
    const now = Date.now();
    const waiting = [...known.values()].filter((task) => !isArchived(task) && !decide(guri.stateOf(task.agent, task.channel)))
      .map((task) => ({ ...task, word: lastWord(task), until: untilOf(task, lastWord(task)) })).filter(({ until }) => until);
    for (const { channel, agent, word, until } of waiting) {
      if (until <= now) guri.dispatch({ channel, author: agent, content: { text: "The time that this task waited for came. Go on with it.", sent: true, asked: word.read, from: channel } }); // from the agent, so it counts for MAX_CHAIN
    }
    const next = Math.min(...waiting.map(({ until }) => until).filter((until) => until > now));
    if (next < Infinity) timer = setTimeout(() => guri.stopped || guri.pump(), Math.min(next - now, CHECK_MS));
  }

  return {
    next, rowOf, put, start, open, stop, question, archive, archiveOwn, ownOf, startAnyway, placesOf, wake,
    has: (channel) => known.has(channel),
    /** Where it runs now. Nothing if the channel is not a task. */
    hostOf: (channel) => known.has(channel) ? guri.hosts.ofMessage(lastAsk(known.get(channel))) : undefined,
    /** How each task that one waited for is, for its agent. */
    waitedBy: (channel) => Object.fromEntries((known.get(channel)?.opening.content.task.waits ?? []).map((one) => [guri.channelPath(one), isDone(one) ? "done" : isArchived(known.get(one)) ? "archived, and not done" : "not done yet"])),
    isNear, checkOpen, checkChain, openingOf: (channel) => known.get(channel)?.opening,
    /** Who a message between a task and where it was asked is for. */
    heardBy: ({ channel, content: { from } }) => fromOf(from) === channel ? openerOf(known.get(from).opening) : known.get(channel)?.agent,
    /** A message was saved or changed. */
    changed({ id, author, channel, content }) {
      if (!content.task && (!known.has(channel) || content.text === undefined)) return;
      read(channel);
      const task = known.get(channel);
      const ask = lastAsk(task);
      const endsTurn = author === task.agent && !content.child && !content.sent && (!content.system || content.failed);
      if (id === ask.id || (endsTurn && (content.end?.done !== undefined || !movedBy(task, ask.at)))) release(channel);
    },
    isColumn: (status) => COLUMNS.includes(status),
  };
}

/** The ones of a tool of a bot, whatever way it wrote them. */
function questionsOf(given) {
  const questions = [given].flat().map((one) => typeof one === "string" ? { text: one } : one ?? {})
    .map(({ text, why, many, options = [] }) => ({ text, why, many: Boolean(many), options: options.map((option) => typeof option === "string" ? { title: option } : { title: String(option.title), note: option.note }) }));
  if (!questions.length || !questions.every(({ text }) => text)) throw new Error("each question needs a text");
  return questions;
}

/** A time that a bot wrote, in UTC if it does not say another zone. */
function timeOf(text) {
  const [, day, hour, zone = "Z"] = String(text).match(/^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d(?::\d\d)?)(Z|[+-]\d\d:\d\d)?$/) ?? [];
  const at = Date.parse(`${day}T${hour}${zone}`);
  if (!(at > Date.now())) throw new Error(`write a time that has not passed, in UTC, like 2027-01-31T09:00. Now it is ${new Date().toISOString().slice(0, 16)}`);
  return at;
}

/** What a person answered, as they would write it. Only one that they write in the field can be a command. */
function answerOf(questions, answers) {
  const given = questions.map(({ text }, i) => ({ text, answer: [answers?.[i] ?? []].flat().join(", ").trim() })).filter(({ answer }) => answer);
  if (!given.length) throw new Fatal("there is no answer", 400);
  const text = questions.length === 1 ? given[0].answer : given.map((one) => `${one.text} ${one.answer}`).join("\n");
  return text.startsWith("/") ? ` ${text}` : text;
}

/** The paths of the tasks, which createPaths() adds to the others. */
export function tasksPaths(guri) {
  /** An end is of the task where the bot is, and it counts when its answer ends. */
  const ending = (read) => (input, { channel, work }) => {
    if (!guri.tasks.has(channel)) throw new Error("this channel is not a task: say it in your answer");
    const end = read(input, work);
    return { text: end.until ? `Saved: it goes on at ${new Date(end.until).toLocaleString("sv")} in the clock of this computer.` : "Saved.", end };
  };
  const taskOf = (named, person) => {
    const channel = guri.enter(named, person);
    if (!guri.tasks.has(channel)) throw new Fatal("that channel is not a task", 400);
    return channel;
  };

  return {
    "POST /tasks": {
      by: "bot", params: ["goal", "text", "agent?", "name?", "waits?", "host?"], help: "open a task for an agent",
      call: '{goal, text, agent?, name?, waits?, host?}: opens a task for an agent, or for yourself without one, in a channel of its own that the person who asks sees. goal is what has to be true to end it, in one sentence. text is all that it needs to know: whoever does it is new there and knows nothing of this conversation. name has to be understood alone, in a list with many others: in up to five words and 40 characters, say what is done and about what, with the topic of a pull request and not only its number, like "review login redirect fix". waits has the ids of the tasks that have to be done before, like [12]. host is where its commands run, if you have more than one place: without it, where yours do. Nothing comes back by itself: if you need something from it, say in text what its agent has to send you. End your answer and do not wait for it.',
      run(input, who) {
        const { channel, path } = guri.tasks.open(input, who);
        return `Opened ${path}, with the id ${channel}.`;
      },
    },
    "POST /channels/:channel/questions": {
      by: "bot", params: ["channel", "text"], help: "ask something to a task that you opened and stopped",
      call: "{channel, text}: asks the agent of a task that you opened and stopped, like what it was doing and what is missing. It answers here at once, and stays stopped.",
      run: ({ channel, text }, who) => guri.tasks.question(channel, String(text), who),
    },
    "task/done": { by: "bot", params: ["result?"], help: "say that the goal of a task is met", call: "{result}: in a task, says that its goal is met. result is what the person sees in its card. It goes to nobody else.", run: ending(({ result = "" }) => ({ done: String(result) })) },
    "task/failed": { by: "bot", params: ["why"], help: "say that a task could not be done", call: "{why}: in a task, says that you cannot meet its goal, and why. The person decides what to do.", run: ending(({ why }) => ({ failed: String(why) })) },
    "task/ask": {
      by: "bot", params: ["questions"], help: "ask the person something in a task",
      call: "{questions: [{text, why?, many?, options: [{title, note?}]}]}: in a task, asks the person what you need to go on. Give options when you can: they can always write another answer. many lets them choose more than one. End your answer after it.",
      run: ending(({ questions }) => ({ questions: questionsOf(questions) })),
    },
    "task/wait": {
      by: "bot", params: ["until"], help: "wait for a time in a task, and go on then",
      call: "{until}: in a task that cannot go on before a time, waits for it, and then you are woken in this same channel to go on. until is in UTC, like 2027-01-31T09:00: turn the time of the person into it. The person has nothing to do meanwhile. End your answer after it.",
      run: ending(({ until }, { rows }) => {
        guri.tasks.checkChain(askedIn(rows).id);
        return { until: timeOf(until) };
      }),
    },
    "POST /channels/:channel/answers": {
      by: "person", params: ["channel", "id", "answers", "host?"], help: "answer what the agent of a task asks. id is the one in needs, and answers has one for each question, in order: a text, a list of them, or null to skip it",
      run({ channel: named, id, answers, host }, { person }) {
        const channel = taskOf(named, person);
        const { needs } = guri.tasks.rowOf(channel);
        if (needs?.id !== Number(id)) throw new Fatal("it does not ask that anymore", 409);
        const text = answerOf(needs.questions, [answers].flat());
        if (needs.failed && text === SKIP) return guri.tasks.archive([channel], person, { skips: true }) ?? {};
        if (needs.id === guri.tasks.openingOf(channel).id && text === ANYWAY) return guri.tasks.startAnyway(channel) ?? {};
        return { id: guri.send(text, { channel, author: person, host }).id };
      },
    },
    "POST /channels/:channel/archive": {
      by: "person bot", params: ["channel"], help: "put a task away, done or not, and stop it if it was working. One that is not done takes the open tasks that it opened with it. What waits for one that is not done asks the person before it goes on. Writing in it opens it again",
      call: "{channel}: cancels tasks that you opened, only when a person asks you to. channel has their ids, like [12, 13], which GET /channels says: to cancel a chain send all of them at once, and none starts. Only the person can open them again.",
      run: ({ channel }, who) => who.tool ? guri.tasks.archiveOwn([channel].flat(), who) : guri.tasks.archive([taskOf(channel, who.person)], who.person) ?? {},
    },
  };
}
