/**
 * One Linux machine of boat.dev for each agent in each channel and for each person, where its commands run, and its whole turns if it is on, instead
 * of on the machine of the gateway. It starts with the message of a whole turn, or with the first command, and boat stops it by itself when it has been idle for idle_seconds. Its
 * disk stays for the next time. To start one again counts as much as a new one, and a plan of boat has few starts: ignite() looks after them.
 * An agent that is asked in another channel, or by another person, starts clean: nothing of one machine gets to another.
 *
 * All runs as the user of boat, so an agent can read what is in its machine, also the account of its person: that is why nobody shares one.
 * A secret only travels in `env` and `stdin`, which boat does not save.
 *
 * If boat fails, the bot gets the error, and nothing runs in another place.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CLEAN, Fatal, LOAD, LOAD_MS, WORKSPACE, both, loadOf, quote, scriptOf, writeWhole } from "guri";
import { DASHBOARD, KILLED, REASONS, SPARE_SECONDS, ask, execute, linesOf, send, settingsOf } from "./api.js";

const HOME = "/home/user"; // boat saves all of /home when a machine stops
const MAX_SECONDS = 590; // boat gives a command 600 at most, and the machine has to stop it before
const MAX_INPUT = 5_000_000; // bytes that boat takes for a program
const START_MS = 180_000;
const STOP_LEAD_S = 120; // before boat stops a machine, what is done first begins
const STOP_AGAIN_S = 300;
const POLL_MS = 500;
const STREAM_MS = 660_000; // boat ends the stream of a program after 10 minutes, and it is opened again
const TURN_SECONDS = 60; // that a machine has left at least while a turn runs in it: boat says something each 15 s
const CUTS = 5; // in a row, before a turn starts again
const MAX_ERRORS = 1_000;
const REFUSED_MS = 15_000; // before boat is asked for a start again, if it does not say when
const RESUMING_MS = 30_000; // that boat can say that a machine is archived after it was told to start it
const DAY_MS = 86_400_000;
const OTHERS = 0.9; // of the starts of a day, what can go to what no person just wrote
const UP = ["ready", "idle", "running"];
const KEEP_MS = 15_000; // between two looks at the machine of a turn that writes

const NO_LIMITS = `guri cannot see how many starts are left in Boat, because its API key does not have account.read, and Boat could charge the ones over the plan. Make a key that has it at ${DASHBOARD}?tab=api-keys and open the gateway again with --key, or make those starts fail at ${DASHBOARD}?tab=billing`;
const EXPIRED = "the files of the one before are gone, because nobody used it for weeks";
const DELETED = "the one before was deleted in Boat, with its files";

/**
 * What this process knows of each machine, by the folder of the data and its place. `last` ends when nothing is starting
 * it, so two messages at once do not make two. `until` is when boat stops it, `now` what was said last of it, and `gone` what
 * happened to its files, which is said until it goes to sleep. `running` counts its programs, `used` is when the last one ended, and `resumed`
 * when boat was told to start it, while it has not.
 * @type {Map<string, { last: Promise<any>, running: number, used?: number, resumed?: number, id?: string, known?: boolean, until: number, expired?: string, gone?: string, note?: string, now?: { state: string, at: number, text?: string, again?: number } }>}
 */
const machines = new Map();
/**
 * The starts that wait for each account of boat. They go one after another, and when it has none left all of them wait `until` it has. `blind` if its key cannot read how many are left, and `room` is how many machines can be on at once.
 * @type {Map<string, { queue: any[], going?: boolean, blind?: boolean, room?: number, refused?: { error: Error & { code: string }, until: number } }>}
 */
const accounts = new Map();

/** What makes a machine another one, as boat keeps it: the channel by its id, because its name can change. */
const labelsOf = ({ dir, bot, channel, starter, person }) => ({ guri: memoryOf(dir).guri, agent: bot, channel: String(channel), person: starter ?? person });

/** The name of a machine in boat.json. */
function keyOf({ bot, channel, starter, person }) {
  if (!bot || !channel || !(starter ?? person)) throw new Fatal("it is not known who a machine is for"); // without all of them, two people could get the same one
  return `${bot}/${channel}/${starter ?? person}`;
}

function machineOf(who) {
  const name = `${who.dir} ${keyOf(who)}`;
  if (!machines.has(name)) machines.set(name, { last: Promise.resolve(), running: 0, until: 0 });
  return machines.get(name);
}

function accountOf(who) {
  const name = `${settingsOf(who).url} ${who.key}`;
  if (!accounts.has(name)) accounts.set(name, { queue: [] });
  return accounts.get(name);
}

/** What is saved in the folder of the data: the id of this guri, which tells its machines from the ones of others with the same key, the id of each machine with when boat stops it, the starts of the last day with why each one was, and the limit of the `day` with how many `others` made with the same account. */
function memoryOf(dir) {
  const path = join(dir, "boat.json");
  if (!existsSync(path)) writeWhole(path, JSON.stringify({ guri: crypto.randomUUID(), machines: {} }));
  return JSON.parse(readFileSync(path, "utf8"));
}

function remember(who, id, until) {
  const memory = memoryOf(who.dir);
  const key = keyOf(who);
  const before = memory.machines[key];
  const now = id && { ...(before?.id === id && before), id, until: until ?? (before?.id === id ? before.until : undefined) };
  if (before?.id !== now?.id || before?.until !== now?.until) writeWhole(join(who.dir, "boat.json"), JSON.stringify({ ...memory, machines: { ...memory.machines, [key]: now } }));
}

/** Says what a machine does now to the screens of its person. */
async function tell(who, machine, state, more) {
  const now = { state, at: machine.now?.state === state ? machine.now.at : Date.now(), ...more };
  if (JSON.stringify(now) === JSON.stringify(machine.now)) return;
  machine.now = now;
  await who.call("agent/machines/refresh", {}, who.pass).catch(() => {}); // a machine starts also if the screens cannot be told
}

// ─── The starts ──────────────────────────────────────────────────────────────────────────────────

/** Whether something runs in a machine, or its agent is in a turn. */
async function isBusy({ dir, call, pass }, key) {
  const [bot, channel] = key.split("/");
  return machines.get(`${dir} ${key}`)?.running > 0 || (await call("agent/working", {}, pass)).some((one) => one.bot === bot && one.channel === Number(channel));
}

/** The one that asks as if it were for the machine of `key`. */
const ofMachine = (who, key) => {
  const [bot, channel, person] = key.split("/");
  return { ...who, bot, channel: Number(channel), person, starter: undefined };
};

/** Stops a machine that does nothing, and its disk stays. @returns {Promise<boolean>} whether it left a place */
async function halt(who, key, id) {
  const its = ofMachine(who, key);
  const machine = machineOf(its);
  const stop = async () => {
    if (await isBusy(who, key)) return false;
    const gone = await send(its, "POST", `/sandboxes/${id}/stop`).then(() => false, (error) => { // never with `force`, which loses the files
      if (error.code !== "not_found") throw error;
      return true;
    });
    remember(its, id, Date.now());
    Object.assign(machine, { known: false, until: 0, now: undefined, gone: undefined });
    await who.call("agent/machines/refresh", {}, who.pass);
    return !gone; // one that somebody deleted in boat leaves no place
  };
  machine.last = machine.last.then(stop, stop);
  return machine.last.catch(() => false);
}

/** Whether what is done before a machine stops is done, or nothing has to be. A machine that is not on is not asked, which would start it. */
async function isReady(who, key, id) {
  const { sandbox } = await ask(who, "GET", `/sandboxes/${id}`).catch(() => ({}));
  if (!UP.includes(sandbox?.state)) return true;
  const [bot, channel, person] = key.split("/");
  const { stop } = await who.call("agent/stops", { seconds: 0, bot, channel: Number(channel), person }, who.pass).catch(() => ({ stop: true }));
  return stop;
}

/** Stops the machine that was used least recently of the ones that do nothing. @returns {Promise<boolean>} whether there was one */
async function takePlace(who) {
  const usedAt = ([key, { until }]) => machines.get(`${who.dir} ${key}`)?.used ?? until - settingsOf(who).idle_seconds * 1_000;
  const on = Object.entries(memoryOf(who.dir).machines).filter(([key, { until }]) => key !== keyOf(who) && until > Date.now()).sort((a, b) => usedAt(a) - usedAt(b));
  for (const [key, { id }] of on) {
    if (await isBusy(who, key) || !await isReady(who, key, id)) continue;
    if (await halt(who, key, id)) return true;
  }
  return false;
}

/** Says when boat stops the machine, a while before it, so what has to be done there first is done. */
async function sayStop(who) {
  const { until } = machineOf(who);
  const { idle_seconds: idle } = settingsOf(who);
  const lead = Math.min(STOP_LEAD_S, idle / 2);
  const left = (until - Date.now()) / 1_000 - lead;
  if (left > 0) await who.call("agent/stops", { seconds: left, again: Math.min(STOP_AGAIN_S, idle / 6) }).catch(() => {});
}

/** host/boat/stop, when guri did what it does before a machine stops. */
export async function stop(_, who) {
  const saved = memoryOf(who.dir).machines[keyOf(who)];
  if (saved?.until > Date.now()) await halt(who, keyOf(who), saved.id);
}

/** host/boat/stay: a machine that was going to stop stays on for these seconds, and the while before. */
export async function stay({ seconds }, who) {
  const saved = memoryOf(who.dir).machines[keyOf(who)];
  const machine = machineOf(who);
  if (!saved?.id || machine.running) return; // a command keeps it on for longer, and says when it stops as it ends
  const ttlSeconds = Math.ceil(seconds + Math.min(STOP_LEAD_S, settingsOf(who).idle_seconds / 2));
  await send(who, "PATCH", `/sandboxes/${saved.id}`, { ttlSeconds }).then(() => {
    machine.until = Date.now() + ttlSeconds * 1_000;
    remember(who, saved.id, machine.until);
  }, () => {}); // if boat cannot be told, it stops when it was going to
}

/** Fails if boat has no start left that the plan includes. One that is paid apart is never made here. */
function checkStarts({ nextStartDollars, startWindowFull: full, starts }) {
  const window = ["day", "hour", "minute"].find((name) => starts?.[name]?.remaining <= 0);
  if (!(nextStartDollars > 0) && !full && !window) return;
  const wait = Date.parse(full?.freesAt) - Date.now() || (window === "minute" ? 60_000 : 600_000);
  throw Object.assign(new Error("Boat: the plan has no start left (rate_limited)"), { code: "rate_limited", passing: true, reason: REASONS.rate_limited, wait: Math.max(wait, 1_000) });
}

function countStart({ who, cause }, day) {
  const at = Date.now();
  const memory = memoryOf(who.dir);
  const starts = [...(memory.starts ?? []).filter((one) => one.at > at - DAY_MS), { at, cause, machine: keyOf(who) }];
  writeWhole(join(who.dir, "boat.json"), JSON.stringify({ ...memory, starts, day: day && { limit: day.limit, others: day.used + 1 - starts.length } }));
  console.log(`Boat: start ${day ? `${day.used + 1} of ${day.limit}` : starts.length} of the last day, ${cause}: ${who.bot} in the channel ${who.channel}`);
}

/** Tells one that waits why, and it does not wait more than it can. */
function refuse({ queue, refused: { error, until } }, one) {
  one.said(error, until);
  if (until <= one.end) return;
  queue.splice(queue.indexOf(one), 1);
  one.reject(Object.assign(new Error(error.message), error, { wait: until - Date.now() }));
}

/** The turns with a machine that sleeps are held before they begin, and this is for the ones that never had one. */
function keepStarts(who, day) {
  if (!day || day.used < Math.floor(day.limit * OTHERS)) return;
  const first = memoryOf(who.dir).starts?.find(({ at }) => at > Date.now() - DAY_MS);
  throw Object.assign(new Error("Boat: the last starts of the day are for people (kept)"), { passing: true, reason: REASONS.kept, wait: first ? first.at + DAY_MS - Date.now() : 600_000 });
}

async function startAll(account) {
  const { queue } = account;
  if (account.going) return;
  account.going = true;
  while (queue.length) {
    const wait = (account.refused?.until ?? 0) - Date.now();
    if (wait > 0) {
      await Bun.sleep(wait);
      continue;
    }
    const one = queue.find(({ who }) => who.wrote) ?? queue[0]; // what a person just wrote goes before what a bot or a routine asked for
    try {
      one.who.signal?.throwIfAborted();
      if (Date.now() > one.end) throw Object.assign(new Error("Boat took too long"), { passing: true });
      const limits = account.blind ? {} : await ask(one.who, "GET", "/limits").catch((error) => {
        if (error.status !== 403) throw error;
        account.blind = true;
        one.who.call("plugin/notice", { text: NO_LIMITS }, one.who.pass).catch(() => {});
        return {};
      });
      account.room = limits.maxActiveSandboxes;
      checkStarts(limits);
      if (one.who.wrote === false) keepStarts(one.who, limits.starts?.day);
      if (limits.activeSandboxes >= limits.maxActiveSandboxes) throw Object.assign(new Error("Boat: too many machines at once (limit_reached)"), { code: "limit_reached", passing: true, reason: REASONS.limit_reached });
      const made = await one.act();
      countStart(one, limits.starts?.day);
      queue.splice(queue.indexOf(one), 1);
      one.resolve(made);
    } catch (error) {
      if (error.code === "limit_reached" && !one.took && (one.took = await takePlace(one.who).catch(() => false))) continue;
      if (Object.hasOwn(error, "code") && ["limit_reached", "rate_limited"].includes(error.code)) {
        one.took = false;
        account.refused = { error, until: Date.now() + (error.wait ?? REFUSED_MS) };
        for (const each of [...queue]) refuse(account, each);
      } else {
        queue.splice(queue.indexOf(one), 1);
        one.reject(error);
      }
    }
  }
  account.going = false;
}

/**
 * Starts a machine when boat can. Only one of all the gateway asks it at a time, and nobody does before it said that there is a start.
 * @param {{ cause: "new" | "woken" | "tried again", end: number, said: (error: any, until: number) => void }} how `end` is until when it can wait, and `said` hears why it does
 */
function ignite(who, how, act) {
  const account = accountOf(who);
  const { promise, resolve, reject } = Promise.withResolvers();
  const one = { who, ...how, act, resolve, reject };
  account.queue.push(one);
  if (account.refused?.until > Date.now()) refuse(account, one);
  void startAll(account);
  return promise;
}

// ─── The machines ────────────────────────────────────────────────────────────────────────────────

/** The machine of an agent in a channel as boat has it, or nothing if there is none. */
async function find(who, machine) {
  const id = memoryOf(who.dir).machines[keyOf(who)]?.id;
  if (id) {
    try {
      return (await ask(who, "GET", `/sandboxes/${id}`)).sandbox;
    } catch (error) {
      if (error.code !== "not_found") throw error;
    }
  }
  const labels = Object.entries(labelsOf(who)); // the answer that had the id can have been lost
  const { sandboxes } = await ask(who, "GET", `/sandboxes?${labels.map(([name, value]) => `label=${encodeURIComponent(`${name}=${value}`)}`).join("&")}`);
  const [found] = sandboxes
    .filter((box) => labels.every(([name, value]) => box.labels?.[name] === value)) // never the one of somebody else
    .filter(({ id, state, dataExpiredAt }) => state !== "cancelled" && !dataExpiredAt && id !== machine.expired)
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  remember(who, found?.id);
  return found;
}

/**
 * Makes the machine of an agent, starts it again or keeps it going.
 * @param {number} ttlSeconds boat stops it after them
 * @returns {Promise<string>} its id
 */
async function start(who, machine, ttlSeconds) {
  const once = { headers: { "idempotency-key": crypto.randomUUID() } }; // if the answer is lost, sending it again does not make another one
  const end = Date.now() + START_MS;
  const stopAt = () => Date.now() + ttlSeconds * 1_000;
  let had = Boolean(memoryOf(who.dir).machines[keyOf(who)]?.id);
  let doing = had ? "waking" : "starting";
  let box;
  let state;
  let reason;
  let lost = 0;
  let tried = false;
  const begin = (cause, act) => {
    const how = { cause: tried ? "tried again" : cause, end, said: (error, until) => void tell(who, machine, doing, { text: error.reason, again: until }).catch(() => {}) };
    return ignite(who, how, () => {
      tried = true;
      return act();
    });
  };

  for (let resumes = 0, wait = POLL_MS; ; wait = POLL_MS) {
    try {
      reason = undefined;
      box = await find(who, machine);
      state = box?.state;
      if (box && UP.includes(state)) {
        await send(who, "PATCH", `/sandboxes/${box.id}`, { ttlSeconds });
        const until = stopAt();
        remember(who, box.id, until);
        Object.assign(machine, { id: box.id, known: true, until, resumed: undefined });
        await tell(who, machine, "on", { text: both(machine.gone, machine.note) });
        return box.id;
      }
      if (!box) doing = "starting";
      else if (state === "archived") doing = "waking";
      if (!box && had) machine.gone = DELETED;
      if (state === "archived" && machine.now?.state === "on") machine.gone = undefined;
      if (state === "archived" || !box) machine.note = undefined; // nono said nothing of the one that comes
      await tell(who, machine, doing, { text: both(machine.gone, machine.note) });
      if (!box) {
        machine.known = false;
        const wanted = { name: `guri ${who.bot} ${who.channel}`, type: settingsOf(who).type, labels: labelsOf(who), ttlSeconds, noEnv: true, monitoring: false }; // nothing of the account goes in, and boat keeps no commands
        remember(who, (await begin("new", () => ask(who, "POST", "/sandboxes", wanted, once))).sandbox.id, stopAt());
      } else if ((state === "archived" && !(machine.resumed > Date.now() - RESUMING_MS)) || state === "error") {
        if (++resumes > 3) throw new Fatal(`the machine of ${who.bot} does not start: ${box.error ?? state}`);
        machine.known = false;
        await begin("woken", () => {
          machine.resumed = Date.now(); // boat goes on saying for a while that it is archived, and each time that it is told is a start
          return send(who, "POST", `/sandboxes/${box.id}/resume`, { ttlSeconds }).catch((error) => {
            if (!error.lost) machine.resumed = undefined;
            throw error;
          });
        });
        remember(who, box.id, stopAt());
      } else if (state === "cancelled") {
        remember(who, undefined);
        throw new Fatal(`Boat could not give ${who.bot} a machine: ${box.error ?? state}`);
      }
    } catch (error) {
      if (error.code === "snapshot_data_expired") { // it goes on with a new one
        machine.expired = box.id;
        machine.gone = EXPIRED;
        had = false;
        remember(who, undefined);
      } else if (error.lost ? ++lost > 2 : !error.passing) throw error;
      else [state, reason] = [error.message, error.reason];
      wait = error.wait ?? wait;
      if (reason) await tell(who, machine, doing, { text: reason, again: error.wait && Date.now() + wait });
    }
    if (Date.now() + wait > end) {
      const later = wait > POLL_MS;
      throw Object.assign(new Error(`the machine of ${who.bot} did not start: ${state}${later ? `. It can be tried again in ${Math.ceil(wait / 1_000)} s` : ` after ${START_MS / 1_000} s`}`), { reason: reason ?? "it took too long", again: Date.now() + (later ? wait : 0) });
    }
    await Bun.sleep(wait);
  }
}

/**
 * The machine of an agent, ready to run something.
 * @param {number} seconds that it has to be there at least
 * @param {boolean} again look at it even if it should be there
 */
async function up(asker, seconds, again) {
  const { text: pass } = await asker.call("pass/keep");
  const who = { ...asker, pass };
  const machine = machineOf(who);
  const { idle_seconds: idle } = settingsOf(who);
  const next = async () => {
    const enough = Date.now() + Math.max(seconds, idle * 0.9) * 1_000; // so each command does not have to ask for more time
    if (!again && machine.known && machine.until > enough) {
      await tell(who, machine, "on", { text: both(machine.gone, machine.note) }); // the last time that it was looked at can have failed
      return machine.id;
    }
    try {
      return await start(who, machine, Math.max(seconds, idle));
    } catch (error) {
      if (who.signal?.aborted) {
        machine.now = undefined; // somebody stopped it, so nothing failed
        await who.call("agent/machines/refresh", {}, who.pass);
      } else await tell(who, machine, "failed", { text: error.reason ?? error.message, again: error.again });
      throw error;
    }
  };
  machine.last = machine.last.then(next, next);
  return machine.last;
}

// ─── The paths ───────────────────────────────────────────────────────────────────────────────────

const WAITS = [300, 900, 1_800, 3_600, 7_200]; // seconds, that a screen offers
const said = (seconds) => seconds % 3_600 ? `${Math.round(seconds / 60)} minutes` : `${seconds / 3_600} hour${seconds > 3_600 ? "s" : ""}`;

/** GET /boat/settings, in the settings of the owner. */
export function settings(_, who) {
  const { idle_seconds: idle } = settingsOf(who);
  return {
    options: [{
      name: "idle_seconds", type: "choice", title: "Waiting time of the computers", value: String(idle),
      choices: [...new Set([...WAITS, idle])].sort((a, b) => a - b).map((seconds) => ({ value: String(seconds), title: said(seconds) })),
      help: "How long the computer of an agent stays on when nobody writes to it, before it stops. A longer one costs more, and a shorter one spends more of the starts of the day",
      change: { path: "PATCH /boat/settings", field: "idle_seconds" },
    }],
  };
}

export async function saveSettings({ idle_seconds: chosen }, who) {
  const seconds = Number(chosen);
  if (seconds !== settingsOf(who).idle_seconds && !WAITS.includes(seconds)) throw new Fatal(`the waiting time can be ${WAITS.join(", ")} seconds`, 400);
  await who.call("config/save", { values: { idle_seconds: seconds } });
  return {};
}

/** host/boat/room: what boat said last, and nothing before the first start. A tenth of the starts of a day is only for what a person just wrote. */
export function room(_, who) {
  const { starts = [], day } = memoryOf(who.dir);
  const own = starts.filter(({ at }) => at > Date.now() - DAY_MS);
  const { room: turns } = accountOf(who);
  if (!day || !own.length) return { turns };
  return { turns, starts: Math.floor(day.limit * OTHERS) - day.others - own.length, again: own[0].at + DAY_MS, next: own.at(-1).at + DAY_MS / day.limit };
}

/** host/boat/wake. It starts no machine: one that is on stays for longer, because its agent is asked something. */
export async function wake(_, who) {
  const machine = machineOf(who);
  const next = async () => {
    const saved = memoryOf(who.dir).machines[keyOf(who)];
    const left = (saved?.until - Date.now()) / 1_000;
    if (!(left > 0)) return;
    const ttlSeconds = Math.ceil(Math.max(settingsOf(who).idle_seconds, left));
    const box = await ask(who, "PATCH", `/sandboxes/${saved.id}`, { ttlSeconds }).then(({ sandbox }) => sandbox, () => undefined);
    machine.until = UP.includes(box?.state) ? Date.now() + ttlSeconds * 1_000 : 0; // with 0 the next command looks at what happened to it
    if (machine.until) remember(who, saved.id, machine.until);
  };
  machine.last = machine.last.then(next, next);
  await machine.last;
  await sayStop(who);
}

/** host/boat/note: what a turn says of its machine, which is shown while it is on, and whether nono runs in it, which is kept. */
export async function note({ text, ran }, who) {
  const machine = machineOf(who);
  const memory = memoryOf(who.dir);
  const key = keyOf(who);
  const saved = memory.machines[key];
  if (ran && saved && !saved.nono) writeWhole(join(who.dir, "boat.json"), JSON.stringify({ ...memory, machines: { ...memory.machines, [key]: { ...saved, nono: true } } }));
  machine.note = text || machine.note; // a turn without nono can leave a program that runs, so it is said until the machine stops
  if (machine.now?.state === "on") await tell(who, machine, "on", { text: both(machine.gone, machine.note) });
}

/** boat/reset: the machines stay in boat, and with another id of this guri none is used again. The starts count for the account all the same. */
export function reset(_, { dir }) {
  const { starts, day } = memoryOf(dir);
  writeWhole(join(dir, "boat.json"), JSON.stringify({ guri: crypto.randomUUID(), machines: {}, starts, day }));
}

/** host/boat/list. It asks nothing to boat: what is not starting is on until boat stops it. */
export function list(_, { dir }) {
  const saved = memoryOf(dir).machines;
  const inMemory = [...machines].filter(([name, { now }]) => now && name.startsWith(`${dir} `)).map(([name]) => name.slice(dir.length + 1));

  return [...new Set([...Object.keys(saved), ...inMemory])].map((key) => {
    const [bot, channel, person] = key.split("/");
    const { now } = machines.get(`${dir} ${key}`) ?? {};
    const until = saved[key]?.until;
    const doing = now && now.state !== "on" ? now : until > Date.now() ? { state: "on", text: now?.text, until } : { state: "asleep", at: until };
    return { bot, channel: Number(channel), person, ...doing };
  });
}

const OLD = "/home/guri/workspace"; // where the machines that are there since before the whole turns have the files of the agent
const MOVE = `[ -e ${HOME}/workspace ] || ! sudo test -d ${OLD} || { sudo chown -R user: ${OLD} && sudo mv -n ${OLD} ${HOME}/workspace; } || [ -e ${HOME}/workspace ] || { echo "the files of ${OLD} could not be moved" >&2; exit 1; }`;
const IN_WORKSPACE = `${CLEAN}; unset NODE_OPTIONS; export HOME=${HOME}; ${MOVE}; ${WORKSPACE}`;

/** host/boat/status. A command in a machine that is on neither starts it nor leaves it on for longer. */
export async function status({ load }, who) {
  const { type, idle_seconds: idle } = settingsOf(who);
  const places = [{ facts: [`${type} computers`, `each one stops after ${Math.round(idle / 60)} min idle`, "a stopped one uses no machine time"], to: "plugins" }];
  if (!load) return { places };
  const saved = memoryOf(who.dir).machines;
  const loads = await Promise.all(list(undefined, who).filter(({ state }) => state === "on").map(async ({ bot, channel, person }) => {
    const measured = execute(who, saved[`${bot}/${channel}/${person}`].id, { command: `/bin/bash -c ${quote(`${CLEAN}\n${LOAD}`)}`, seconds: SPARE_SECONDS }).catch(() => ({}));
    const ran = await Promise.race([measured, Bun.sleep(LOAD_MS)]);
    return { bot, channel, person, ...loadOf(ran?.output) };
  }));
  return { places, loads };
}

/** host/boat/run. `Program` in src/gateway.js says what it takes and returns. */
export async function run(program, who) {
  const machine = machineOf(who);
  machine.running++;
  try { return await runThere(program, who); } finally {
    machine.running--;
    machine.used = Date.now();
    await sayStop(who);
  }
}

async function runThere(program, who) {
  const { env, input, maxChars } = program;
  if (Buffer.byteLength(input ?? "") > MAX_INPUT) throw new Fatal("Boat takes 5 MB for a program, and this conversation with its images is bigger");
  const limit = Math.min(program.seconds, MAX_SECONDS);
  const nono = Boolean(memoryOf(who.dir).machines[keyOf(who)]?.nono); // until it worked there, a program that gets a key runs from anywhere, as without nono
  const { script, stop: end } = scriptOf({ ...program, seconds: limit }, IN_WORKSPACE, nono);
  const bash = (text) => `/bin/bash -c ${quote(text)}`;

  for (let tries = 1; ; tries++) {
    const id = await up(who, limit + SPARE_SECONDS, tries > 1);
    who.signal?.throwIfAborted();
    let ended = false;
    const kill = () => execute(who, id, { command: bash(end), seconds: SPARE_SECONDS }).catch(() => {});
    const stop = async () => { for (; !ended; await Bun.sleep(POLL_MS)) await kill(); }; // again, because it can be about to start
    who.signal?.addEventListener("abort", stop);
    try {
      return await execute(who, id, { command: bash(script), env, input, seconds: limit, maxChars });
    } catch (error) {
      if (!error.passing) await kill(); // it can go on there, next to the one that is sent again
      if (error.lost) throw new Error(`${error.message}. The command may have been done: check it before you do it again`, { cause: error });
      if (!(error.passing || error.code === "not_found") || tries === 3) throw error; // somebody can have deleted it in boat
      await Bun.sleep(error.wait ?? POLL_MS);
    } finally {
      ended = true;
      who.signal?.removeEventListener("abort", stop);
    }
  }
}

/** host/boat/turn. Runs a program in the background, without a limit of time, and gives guri each line that it writes, with agent/heard. */
export async function turn({ command, listener }, who) {
  const id = await up(who, TURN_SECONDS, true);
  who.signal?.throwIfAborted();
  const machine = machineOf(who);
  const ran = memoryOf(who.dir).machines[keyOf(who)]?.nono; // then a turn does not go on without it, whatever fails
  const { processId } = await ask(who, "POST", `/sandboxes/${id}/commands`, { command: `/bin/bash -c ${quote(`${IN_WORKSPACE}; export GURI_NONO=${ran ? "ran" : ""}; exec ${command.map(quote).join(" ")}`)}`, detached: true });
  const program = `/sandboxes/${id}/commands/${processId}`;
  const next = { stdoutOffset: 0, stderrOffset: 0 };
  let [line, errors, cuts, ended, asked, code] = ["", "", 0, false, Date.now()];
  const stop = async () => { for (; !ended; await Bun.sleep(POLL_MS)) await send(who, "DELETE", program).catch(() => {}); };
  machine.running++;
  who.signal.stopped.addEventListener("abort", stop); // not who.signal, which also ends when the gateway closes, and the program goes on then
  if (who.signal.stopped.aborted) void stop(); // while it was starting

  /** @returns {Promise<number | undefined>} how the program ended, or nothing if the stream did before */
  async function follow() {
    const response = await send(who, "GET", `${program}/stream?${new URLSearchParams(next)}`, undefined, { ms: STREAM_MS });
    for await (const { type, data, nextOffset, exitCode } of linesOf(response)) {
      cuts = 0;
      if (Date.now() - asked >= KEEP_MS) { asked = Date.now(); up(who, TURN_SECONDS).catch(() => { asked = 0; }); } // each time makes a pass, and if boat does not answer now it is asked with the next line
      if (type === "exit") return exitCode ?? KILLED;
      if (type === "stderr") errors = (errors + data).slice(-MAX_ERRORS);
      if (type === "stdout") {
        const lines = (line + data).split("\n");
        const rest = lines.pop();
        for (const one of lines) await who.call("agent/heard", { listener, line: one }); // if it fails, the same data comes again
        line = rest;
      }
      if (type === "stdout" || type === "stderr") next[`${type}Offset`] = nextOffset;
    }
  }

  try {
    for (;;) {
      code = await follow().catch((error) => { if (error instanceof Fatal || ++cuts > CUTS) throw error; return Bun.sleep(POLL_MS * cuts); });
      if (code !== undefined) return { code, errors };
    }
  } finally {
    ended = true;
    const left = who.signal.aborted && !who.signal.stopped.aborted; // for the gateway that opens again
    for (let tries = 0; !left && code === undefined && tries < CUTS; tries++) { // it was lost, and it would go on alone next to the one that comes after it
      const gone = await send(who, "DELETE", program).then(() => true, (error) => error.code === "not_found");
      if (gone) break;
      await Bun.sleep(POLL_MS);
    }
    machine.running--;
    machine.used = Date.now();
    who.signal.stopped.removeEventListener("abort", stop);
    await sayStop(who);
  }
}

/** host/boat/place */
export const place = (_, { bot }) => ({
  text: [
    `Your commands run in a Linux machine of your own, only for this channel and the person who asks, Ubuntu on x86_64, in ${HOME}/workspace: leave your files there. Do not count on sudo: where it can, the machine takes it from you to hide keys. The files that you or others have in other channels are not in it, and nobody gets the ones of this one: what another agent needs to know has to be in what you write to it, and what others should have, in your answer. Only your home stays when it stops, so install what you need there. The machine starts when you need it and stops when you have been idle for a while, and the programs that you left running end. If nobody writes to you for weeks, you can get an empty one.`,
    "guri itself runs in another machine that you cannot reach: its code, its settings, its messages, its plugins and the images that they attach are not in yours. Ask guri for its messages and settings, not the files here. You cannot change them with bash: if something of guri has to change, tell the person what and where. You can make a plugin for it, or a copy of a screen with changes, which waits for the yes of its owner: read GET /guides/:name of guri first, with make-plugin.",
  ].join("\n\n"),
  commands: `in ${HOME}/workspace, in the machine that ${bot} has in Boat for this channel and person`,
});
