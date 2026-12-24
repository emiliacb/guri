/**
 * The routines: messages that are written later, once or every so often. schema.sql says how each one is saved, and paths.js has the path.
 */
import { Fatal, mentionsOf } from "./guri.js";

const CHANNEL = "routines";
const UNITS = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };
const MIN_MS = 5 * UNITS.m; // each time leaves a channel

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

/** A routine as people and bots read it. */
export function describe({ id, content }) {
  const { next } = timesOf(content, Date.now());
  const state = content.stopped ? "stopped" : next === Infinity ? "done" : `next ${utc(next)} UTC (${new Date(next).toLocaleString("sv").slice(0, 16)} here)`;
  return `routine ${id} · ${content.every} · ${state} · ${content.text}`;
}

/** @param {import("./guri.js").Guri} guri */
export function createRoutines(guri) {
  const scheduled = () => guri.find("m.content ->> '$.first' IS NOT NULL AND m.content ->> '$.stopped' IS NULL");
  const listOf = (person) => scheduled().filter(({ author }) => author === person);

  return {
    list: (person) => listOf(person).map(describe).join("\n") || "You have no routines.",

    stop(id, person) {
      const routine = listOf(person).find((one) => one.id === Number(id));
      if (!routine) throw new Fatal(`you have no routine ${id}`);
      return describe(guri.dispatch({ ...routine, content: { ...routine.content, stopped: true } }));
    },

    /** @param {string} bot who does it if the text names nobody */
    create({ first, every = "", text = "" }, person, bot) {
      const now = Date.now();
      const [, day, hour] = first.match(/^(?:(\d{4}-\d\d-\d\d)[T ])?(\d\d:\d\d)Z?$/) ?? [];
      const start = Date.parse(`${day ?? utc(now).slice(0, 10)}T${hour}Z`);
      const at = !day && start <= now ? start + UNITS.d : start;

      if (!(at > now)) throw new Fatal(`write a time that has not passed, in UTC, like 09:00 or 2027-01-31T09:00. Now it is ${utc(now)}`);
      if (!(lengthOf(every) >= MIN_MS)) throw new Fatal("after the time write how often: once, or a number with m, h, d or w, like 1d, from 5m");
      if (!text.trim() || text.startsWith("/")) throw new Fatal("write at the end what to do, and not a command");
      const channel = guri.exists(CHANNEL) ? guri.join(CHANNEL, person) : guri.create(CHANNEL, person);
      const bots = guri.botsIn(CHANNEL);
      const named = mentionsOf(text).some((name) => bots.includes(name));
      const content = { text: named ? text : `@${bots.includes(bot) ? bot : bots[0]} ${text}`, first: new Date(at).toISOString(), every };
      return `${describe(guri.dispatch({ channel, author: person, content }))}\nWhoever is in #${CHANNEL} can read it, and its answers.`;
    },
  };
}
