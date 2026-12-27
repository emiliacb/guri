/**
 * The routines: messages that are written later, once or every so often. Each one is left for later in the channel routines, with its first
 * time in `first`, in UTC, how often in `every`, once or a number of m, h, d or w, `stopped` when it was, and in `to` the conversation
 * where it was asked for. guri writes it again when this plugin says that its time came, and never twice for the same time.
 */
import { Fatal } from "guri";

const CHANNEL = "routines";
const UNITS = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };
const MIN_MS = 5 * UNITS.m;
const WAIT_MS = UNITS.m; // the longest timer: one does not count while the computer sleeps, and above 24.8 days it ends at once

const lengthOf = (every) => {
  const [, count, unit] = every.match(/^(\d{1,3})([mhdw])$/) ?? [];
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

function stateOf(content) {
  const { next } = timesOf(content, Date.now());
  return `${content.every} · ${content.stopped ? "stopped" : next === Infinity ? "done" : `next ${utc(next)} UTC (${new Date(next).toLocaleString("sv").slice(0, 16)} here)`}`;
}

/** A routine as people and bots read it. */
const describe = ({ id, content }) => `routine ${id} · ${stateOf(content)} · ${content.text}`;

/** @type {Map<string, (woken: boolean) => void>} what ends the wait of open(), by the folder of the data */
const waits = new Map();
const wake = ({ dir }) => waits.get(dir)?.(true);

/** Asks for the ones whose time came, each one once however many times it missed. @returns {Promise<number>} when the nearest one is, or Infinity */
export async function attend(_, { call }) {
  const now = Date.now();
  const routines = await call("later/list");
  for (const { id, content } of routines) {
    const { last } = timesOf(content, now);
    if (!last) continue;
    const words = content.text.normalize("NFD").replace(/@\S+|\p{M}/gu, "").toLowerCase().match(/[a-z0-9]+/g) ?? ["routine"];
    await call("later/again", { id, since: last, name: words.slice(0, 4).join("-").slice(0, 40) });
  }
  return Math.min(...routines.map(({ content }) => timesOf(content, now).next));
}

/** service/routines/open */
export async function open(_, who) {
  who.signal.addEventListener("abort", () => wake(who));
  while (!who.signal.aborted) {
    const { promise, resolve } = Promise.withResolvers();
    waits.set(who.dir, resolve); // before it looks, so one that is saved in the middle is not missed
    const next = await attend(_, who);
    for (let woken = false; !woken && Date.now() < next;) woken = await Promise.race([promise, Bun.sleep(Math.min(next - Date.now(), WAIT_MS))]);
  }
}

const listOf = async ({ call }) => (await call("later/list")).filter(({ content }) => timesOf(content, Date.now()).next < Infinity);
const textOf = (routines) => routines.map(describe).join("\n") || "You have no routines.";

/** GET /routines, which also has the channels that the routines opened. */
export async function list(_, who) {
  const open = (channel) => ({ title: "open", path: "GET /channels/:channel", input: { channel } });
  const [routines, channels] = await Promise.all([listOf(who), who.call("GET /channels")]);
  const opened = channels.filter(({ path }) => path.startsWith(`${CHANNEL}/`)).sort((a, b) => b.id - a.id);
  const rows = routines.map(({ id, place, content }) => ({
    id, title: content.text, text: stateOf(content),
    actions: [open(place), { title: "stop", key: "s", path: "DELETE /routines/:id", input: { id }, confirm: "It will not be written again" }],
  }));
  return {
    kind: "list", text: textOf(routines),
    rows: [...rows, ...opened.map(({ id, path }) => ({ id: `#${id}`, title: path.slice(CHANNEL.length + 1), status: "opened", actions: [open(id)] }))],
  };
}

async function end(id, { call, ...who }) {
  const stopped = await call("later/stop", { id }).catch((error) => { throw error.status === 404 ? new Fatal(`you have no routine ${id}`, 404) : error; });
  wake(who);
  return describe(stopped);
}

/** DELETE /routines/:id */
export const stop = async ({ id }, who) => ({ text: await end(id, who) });

/** POST /routines */
export async function write({ first, every = "", text = "", stop: id }, who) {
  if (id !== undefined) return end(id, who);
  if (!first) return textOf(await listOf(who));
  const now = Date.now();
  const [, day, hour] = first.match(/^(?:(\d{4}-\d\d-\d\d)[T ])?(\d\d:\d\d)Z?$/) ?? [];
  const start = Date.parse(`${day ?? utc(now).slice(0, 10)}T${hour}Z`);
  const at = !day && start <= now ? start + UNITS.d : start;

  if (!(at > now)) throw new Fatal(`write a time that has not passed, in UTC, like 09:00 or 2027-01-31T09:00. Now it is ${utc(now)}`);
  if (!(lengthOf(every) >= MIN_MS)) throw new Fatal("after the time write how often: once, or a number with m, h, d or w, like 1d, from 5m");
  const routine = await who.call("later/save", { text, first: at, every });
  wake(who);
  const { to } = routine.content;
  const where = !to ? `in a channel of its own inside #${CHANNEL}` : to === who.channel ? "in this conversation" : `in the private conversation with ${routine.agent}`;
  const alone = routine.shared ? " There it gets only what it asked and answered before, and not what others write." : "";
  return `${describe(routine)}\nIt writes ${where} each time, and whoever is in #${CHANNEL} can read what it asks.${alone}`;
}
