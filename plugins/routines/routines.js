/**
 * The routines: messages that are written later, once or every so often. Each one is left for later in the channel routines, with its first
 * time in `first`, in UTC, how often in `every`, once or a number of m, h, d or w, `stopped` when it was, and in `to` the conversation
 * where it was asked for, or the one with the person that it asks. guri writes it again when this plugin says that its time came, and never twice for the same time. One that is `paused` waits.
 */
import { Fatal } from "guri";
import { fullnameOf, shownName, userName } from "guri/ui";

const CHANNEL = "routines";
const UNITS = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };
const UNIT_NAMES = { m: "minute", h: "hour", d: "day", w: "week" };
const LAST_MS = Date.parse("9999-12-31T23:59Z"); // a date after it is not written with four digits in its year
const AHEAD_MS = 5 * UNITS.m; // a clock that goes back less than this was only corrected, and does no time again
const WAIT_MS = UNITS.m; // the longest timer: one does not count while the computer sleeps, and above 24.8 days it ends at once

const lengthOf = (every) => {
  const [, count, unit] = every.match(/^(\d+)([mhdw])$/) ?? [];
  return every === "once" ? Infinity : count * UNITS[unit];
};

/** The last time that a routine had until `now`, if any, and the next one, or Infinity. */
function timesOf({ first, every }, now) {
  const [start, length] = [Date.parse(first), lengthOf(every)];
  if (now < start) return { next: start };
  const last = start + (Math.floor((now - start) / length) * length || 0);
  return { last, next: last + length };
}

const utc = (ms) => new Date(ms).toISOString().slice(0, 16).replace("T", " ");

/** The name of the channel of one that has its own. */
const nameOf = (text) => (text.normalize("NFD").replace(/@\S+|\p{M}/gu, "").toLowerCase().match(/[a-z0-9]+/g) ?? ["routine"]).slice(0, 4).join("-").slice(0, 40);

/** How often, in words. */
function wordsOf(every) {
  if (every === "once") return every;
  const [, count, unit] = every.match(/^(\d+)([mhdw])$/);
  return Number(count) === 1 ? `every ${UNIT_NAMES[unit]}` : `every ${Number(count)} ${UNIT_NAMES[unit]}s`;
}

/** How often as it is kept, from the words or from the short form. */
const everyOf = (written) => String(written).trim().toLowerCase().replace(/^every\s*(\d*)\s*(minute|hour|day|week)s?$/, (_, count, unit) => `${count || 1}${unit[0]}`);

function stateOf(content) {
  const { next } = timesOf(content, Date.now());
  return `${wordsOf(content.every)} · ${content.stopped ? "stopped" : content.paused ? "paused" : next === Infinity ? "done" : `next ${utc(next)} UTC (${new Date(next).toLocaleString("sv").slice(0, 16)} here)`}`;
}

/** A routine as people and bots read it. */
const describe = ({ id, content }) => `routine ${id} · ${stateOf(content)} · ${content.text}`;

/** @type {Map<string, (woken: boolean) => void>} what ends the wait of open(), by the folder of the data */
const waits = new Map();
const wake = ({ dir }) => waits.get(dir)?.(true);

/** Asks for the ones whose time came, each one once however many times it missed. @returns {Promise<number>} when the nearest one is, or Infinity */
export async function attend(_, { call }) {
  const now = Date.now();
  const routines = (await call("later/list")).filter(({ content }) => !content.paused);
  const times = routines.map(({ content }) => timesOf(content, now).next);
  for (const { id, content } of routines) {
    const { last } = timesOf(content, now);
    if (last) await call("later/again", { id, since: last, until: content.every === "once" ? undefined : now + AHEAD_MS, name: nameOf(content.text) }).catch((error) => {
      if (error.status !== 423) throw error;
      times.push(now + WAIT_MS);
    });
  }
  return Math.min(...times);
}

/** service/routines/open */
export async function open(_, who) {
  who.signal.addEventListener("abort", () => wake(who));
  while (!who.signal.aborted) {
    const { promise, resolve } = Promise.withResolvers();
    waits.set(who.dir, resolve); // before it looks, so one that is saved in the middle is not missed
    let [now, before] = [Date.now(), 0];
    const next = await attend(_, who);
    while (now >= before && now < next) { // if the clock goes back, `next` can be far away
      if (await Promise.race([promise, Bun.sleep(Math.min(next - now, WAIT_MS))])) break;
      [now, before] = [Date.now(), now];
    }
  }
}

const listOf = async ({ call }) => (await call("later/list")).filter(({ content }) => timesOf(content, Date.now()).next < Infinity);
const textOf = (routines) => routines.map(describe).join("\n") || "You have no routines.";

const GROUPS = ["Active", "Paused", "Finished", "Others"];

/** When it runs, in words. The times are of who looks, so each screen writes them. */
function scheduleOf(every, at) {
  if (every === "once") return ["Once, ", { at }];
  const [count, unit] = [Number.parseInt(every, 10), every.at(-1)];
  const often = wordsOf(every).replace("e", "E");
  if (unit === "w") return [...(count === 1 ? ["Every "] : [`${often}, on `]), { day: at }, " at ", { time: at }];
  return unit === "d" ? [`${often} at `, { time: at }] : [often];
}

const resultOf = ({ end }) => !end ? "not answered yet" : end.failed ? "failed" : "done";

/** A routine as a row of the view, with what is shown beside its conversation when it is open. */
function rowOf({ id, place, content, runs, agents, choices }, app) {
  const { next } = timesOf(content, Date.now());
  const status = content.paused ? "Paused" : next === Infinity && runs.length ? "Finished" : "Active";
  const what = content.text.replace(/^(@\S+\s+)+/, "");
  const at = next === Infinity ? Date.parse(content.first) : next;
  const when = scheduleOf(content.every, at);
  const soon = status === "Active" && content.every !== "once" ? ["Next ", { at: next }] : undefined;
  const last = runs.at(-1);
  const ran = last ? ["Last ", { at: last.at }, `: ${resultOf(last)}`] : ["Has not run yet"];
  const doers = agents.map((name) => shownName(app, name)).join(", ");
  const input = { id };
  const stopping = { path: "DELETE /routines/:id", input, ...(status === "Finished"
    ? { title: "remove", key: "x", confirm: "It leaves your routines, and what it wrote stays" }
    : { title: "stop", key: "s", confirm: "It will not be written again" }) };
  const fields = [
    { name: "text", title: "What it asks", kind: "long", value: content.text },
    { name: "first", title: content.every === "once" ? "When" : "Next time", help: "Year-month-day and hour, like 2027-01-31 09:00, or the hour alone", time: at },
    { name: "every", title: "How often", help: "once, or like every day, every 2 hours or 30m", value: wordsOf(content.every) },
    { name: "who", title: "Who does it", value: agents[0], choices: choices.map((name) => ({ value: name, title: userName(name), help: fullnameOf(app, name) })) },
  ];
  return {
    id, title: what, status,
    text: [...[when, soon, ran, [doers]].filter(Boolean).flatMap((part, i) => i ? [" · ", ...part] : part)],
    actions: [{ title: "open", path: "GET /channels/:channel", input: { channel: place } }, stopping],
    beside: {
      channel: place, about: content.text,
      only: runs.length ? runs.map(({ id: from, end }) => end?.id ? [from, end.id] : [from]) : [[id, id]],
      groups: [
        { facts: [["When", when], ...(soon ? [["Next", [{ at: next }]]] : []), ["Who", doers], ["Status", status]] },
        { title: "Last runs", facts: runs.slice(-5).reverse().map((run) => [[{ at: run.at }], resultOf(run)]), empty: "It has not run yet" },
      ],
      actions: [
        { title: "edit", key: "e", path: "PATCH /routines/:id", input, fields },
        { title: "run now", key: "r", path: "POST /routines/:id/runs", input },
        ...(status === "Finished" ? [] : [{ title: content.paused ? "resume" : "pause", key: "p", path: "PATCH /routines/:id", input: { id, paused: !content.paused } }]),
        stopping,
      ],
    },
  };
}

/** GET /routines, which also has the channels of the ones that were stopped and of other people, or they could not be reached. */
export async function list(_, who) {
  const [all, channels, everybody] = await Promise.all([who.call("later/list"), who.call("GET /channels"), who.call("GET /agents")]);
  const app = { agents: () => everybody };
  const rows = all.map((one) => rowOf(one, app));
  const taken = new Set(all.map(({ place }) => place));
  const stopped = channels.filter(({ id, path }) => path.startsWith(`${CHANNEL}/`) && !taken.has(id)).sort((a, b) => b.id - a.id)
    .map(({ id, path }) => ({ id: `#${id}`, title: path.slice(CHANNEL.length + 1), text: "No routine of yours writes here", status: "Others", actions: [{ title: "open", path: "GET /channels/:channel", input: { channel: id } }] }));
  return {
    kind: "list",
    text: textOf(all.filter(({ content }) => timesOf(content, Date.now()).next < Infinity)),
    rows: [...rows, ...stopped].sort((a, b) => GROUPS.indexOf(a.status) - GROUPS.indexOf(b.status)),
  };
}

async function find(id, { call }) {
  const routine = (await call("later/list")).find((one) => one.id === Number(id));
  if (!routine) throw new Fatal(`you have no routine ${id}`, 404);
  return routine;
}

/** The time that is written, in UTC, or the next one with that hour. */
function startOf(first, now, wrong = `write a time that has not passed, in UTC, like 09:00 or 2027-01-31T09:00. Now it is ${utc(now)}`) {
  const [, day, hour] = first.match(/^(?:(\d{4}-\d\d-\d\d)[T ])?(\d\d:\d\d)Z?$/) ?? [];
  const start = Date.parse(`${day ?? utc(now).slice(0, 10)}T${hour}Z`);
  const at = !day && start <= now ? start + UNITS.d : start;
  if (!(at > now)) throw new Fatal(wrong);
  return at;
}

function checkEvery(every) {
  const length = lengthOf(every);
  if (!(length > 0)) throw new Fatal("after the time write how often: once, or like every day, every 2 hours or 30m, from 1m");
  if (every !== "once" && Date.now() + length > LAST_MS) throw new Fatal("that is after the year 9999");
}

/** PATCH /routines/:id */
export async function change({ id, text, first, every: written, paused, who: doer }, who) {
  const { content } = await find(id, who);
  const now = Date.now();
  const every = written === undefined ? undefined : everyOf(written);
  if (every !== undefined) checkEvery(every);
  // One that is on again, or that runs every other time, does not do at once a time that has passed.
  const often = every ?? content.every;
  const moved = often !== content.every || (content.paused && paused === false);
  const { next } = timesOf({ ...content, every: often === "once" ? content.every : often }, now); // once, it does the next one that it had
  const start = first !== undefined ? startOf(first, now, "write a time that has not passed") : moved && next < Infinity ? next : undefined;
  await who.call("later/change", { id, text, every, paused, who: doer, first: start === undefined ? undefined : new Date(start).toISOString() });
  wake(who);
  return {};
}

/** POST /routines/:id/runs */
export async function run({ id }, who) {
  const { content } = await find(id, who);
  const { done } = await who.call("later/again", { id: Number(id), since: Date.now() + 1, until: 0, name: nameOf(content.text) });
  if (!done) throw new Fatal("it was not written: the last time is still being answered", 409);
  return {};
}

async function end(id, { call, ...who }) {
  const stopped = await call("later/stop", { id }).catch((error) => { throw error.status === 404 ? new Fatal(`you have no routine ${id}`, 404) : error; });
  wake(who);
  return describe(stopped);
}

/** DELETE /routines/:id */
export const stop = async ({ id }, who) => ({ text: await end(id, who) });

/** POST /routines */
export async function write({ first, every: written = "", text = "", who: doer, stop: id }, who) {
  if (id !== undefined) return end(id, who);
  if (!first) return textOf(await listOf(who));
  const now = Date.now();
  const at = startOf(first, now);
  const every = everyOf(written);
  checkEvery(every);
  const routine = await who.call("later/save", { text, first: at, every, who: doer });
  wake(who);
  if (routine.asks) return `${describe(routine)}\nIt opens a chat with ${routine.asks} each time, if the one before is done, and whoever is in #${CHANNEL} can read what it asks.${routine.content.paused ? ` It is paused: only a person asks something of another one, so ${who.person} has to resume it in Routines.` : ""}`;
  const { to } = routine.content;
  const where = !to ? `in a channel of its own inside #${CHANNEL}` : to === who.channel ? "in this conversation" : `in the private conversation with ${routine.agent}`;
  const alone = routine.shared ? " There it gets only what it asked and answered before, and not what others write." : "";
  return `${describe(routine)}\nIt writes ${where} each time, and whoever is in #${CHANNEL} can read what it asks.${alone}`;
}
