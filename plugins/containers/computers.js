/**
 * The computers of the people, as the gateway sees them. The gateway cannot reach one, so `guri join`, in computer.js, opens all the connections: a
 * stream where the gateway writes each job, and requests with what happened to them. A job is only a program, a turn or its end, and whose container it
 * is for: what the containers are like is said by the computer.
 *
 * A computer does only the work of who added it, while they have access, and it is not a session: with its token nobody can ask for anything else.
 * Whoever has it reads all of the turns that run there and can answer anything for them, so what it says is not trusted.
 * computers.json, in the folder of the data, has them with the hash of their token, and in which one the files of each agent are.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Fatal, both, computerKey, readJson, writeWhole } from "guri";
import { MAX_ERRORS, WARNING, describe } from "./containers.js";

const CODE_MS = 10 * 60_000;
const LETTERS = "0123456789abcdefghjkmnpqrstvwxyz"; // 32, without the ones that look like others
const BEAT_MS = 15_000;
const SILENT_MS = 45_000; // one that says nothing for this long is away: it says something every 15 s
const AWAY_MS = 180_000; // that an agent waits for a computer that is away
const STOP_MS = 10_000; // for a job to end when it is told to
const PROGRAM = ["command", "env", "input", "seconds", "maxChars", "home", "under"];

/** `person` is the holder of who added it, which another user name does not change. */
/** @typedef {{ id: string, name: string, person: string, hash: string, joined: number, at: number, machines?: any[], nono?: string[], made?: Record<string, number> }} Computer `at` is when it was last here, `machines` the containers that it had then, and `nono` the ones where nono worked */
/** @typedef {{ id: string, isTurn: boolean, sent?: string, order: any, n: number, patience: number, heard?: (line: string) => void, end: (ran: any) => void, fail: (error: Error) => void, late?: any }} Job `sent` is to which opening of the computer it was sent, and `n` the last thing that it said */

/** The codes that nobody has used yet. @type {Map<string, { dir: string, person: string, until: number }>} */
const codes = new Map();
/** What this process knows of each computer, by its id. `send` is there while it is connected, and `stops` has the jobs that it has to end, until it says that they did. @type {Map<string, { send?: (order: any) => void, cut?: () => void, silent?: any, jobs: Map<string, Job>, stops: Set<string>, machines?: any[], arrived: PromiseWithResolvers<void> }>} */
const links = new Map();
// What a turn said last of its container, by the folder of the data and its place. It comes from another computer, so only its beginning is taken.
const notes = new Map();
const NOTE_CHARS = 300;

const hashOf = (token) => new Bun.CryptoHasher("sha256").update(String(token)).digest("hex");

/** @returns {{ computers: Computer[], places: Record<string, string> }} */
const memoryOf = (dir) => readJson(join(dir, "computers.json"), { computers: [], places: {} });
const save = (dir, changes) => writeWhole(join(dir, "computers.json"), JSON.stringify({ ...memoryOf(dir), ...changes }), 0o600);

function linkOf(id) {
  if (!links.has(id)) links.set(id, { jobs: new Map(), stops: new Set(), arrived: Promise.withResolvers() });
  return links.get(id);
}

/** Changes what is saved of a computer. */
const update = (dir, id, changes) => save(dir, { computers: memoryOf(dir).computers.map((one) => one.id === id ? { ...one, ...changes } : one) });

const isMachine = (one) => ["bot", "person", "state"].every((field) => typeof one?.[field] === "string") && Number.isInteger(one.channel) && ["at", "removed"].every((field) => ["undefined", "number"].includes(typeof one[field])) && ["undefined", "string"].includes(typeof one.text) && [undefined, one.person].includes(one.holder);

/** How loaded a computer says it is, with only what is a load. */
function loadSaid({ cpu, memory, disk } = {}) {
  const pair = (one) => Array.isArray(one) && one.length === 2 && one.every((n) => Number.isFinite(n) && n >= 0) && one[1] > 0 ? one : undefined;
  return { cpu: Number.isFinite(cpu) && cpu >= 0 && cpu <= 1 ? cpu : undefined, memory: pair(memory), disk: pair(disk) };
}

const heardLoad = (link, load) => { if (load) Object.assign(link, { load: loadSaid(load), loadAt: Date.now() }); };

/** The load of a computer that says it now. One older than a minute is asked again, and older than two it is not given. */
function loadNow(link) {
  const now = Date.now();
  if (now - (link.loadAt ?? 0) >= 60_000 && now - (link.askedAt ?? 0) >= 60_000) {
    link.askedAt = now;
    link.send({ load: true });
  }
  return now - link.loadAt < 120_000 ? link.load : undefined;
}

/** What a computer says of its containers goes in one list with the ones of everybody, and a wrong one would break it. */
function check(machines) {
  if (!Array.isArray(machines) || !machines.every(isMachine)) throw new Fatal("machines has to be a list of what each environment does", 400);
}

/** Keeps what the containers of a computer do. It is also saved, so a gateway that opens again knows which turns can be running there before the computer is back. */
function keep(dir, id, machines) {
  const link = linkOf(id);
  if (JSON.stringify(link.machines) === JSON.stringify(machines)) return false;
  // What was said of a container is said until it stops.
  for (const one of machines) if (one.state === "asleep" && notes.get(`${dir} ${computerKey(one)}`)?.computer === id) notes.delete(`${dir} ${computerKey(one)}`);
  const computer = memoryOf(dir).computers.find((one) => one.id === id);
  // In a container that was made again nono did not run yet.
  const made = new Map(machines.map((one) => [computerKey(one), one.made]));
  const nono = computer?.nono?.filter((key) => computer.made?.[key] === undefined || !made.has(key) || made.get(key) === computer.made[key]);
  update(dir, id, { machines, nono });
  link.machines = machines;
  return true;
}

async function changed({ call }) {
  await call("view/refresh", { path: "GET /settings" });
  await call("agent/machines/refresh");
}

// ─── Adding one and taking it away ───────────────────────────────────────────────────────────────

const joinWith = (url) => `guri join ${url ?? "<the address of this gateway>"}`;

/** POST /computers/codes */
export function addCode(_, { dir, holder: person, url }) {
  for (const [code, one] of codes) if ((one.dir === dir && one.person === person) || one.until < Date.now()) codes.delete(code);
  const letters = [...crypto.getRandomValues(new Uint8Array(10))].map((byte) => LETTERS[byte % LETTERS.length]).join("");
  const code = `${letters.slice(0, 5)}-${letters.slice(5)}`;
  codes.set(code, { dir, person, until: Date.now() + CODE_MS });
  const command = joinWith(url);
  return { code, copy: command, text: `${code} is the code, which works once, in ${CODE_MS / 60_000} minutes. It is asked for when you run this on the other computer, which needs guri, and docker, podman or the program container of Apple: ${command}` };
}

/** Whether a person can have a computer: they have access, no agent runs for a guest, and it was not given again after `time`: what an older one let them have is over. */
async function hasSince({ call }, holder, time) {
  const { access, role, since } = await call("person/access", { holder });
  return access && role !== "guest" && since <= time;
}

/** POST /computers */
export async function joinComputer({ code, name }, who) {
  const given = String(code).trim().toLowerCase();
  const found = codes.get(given);
  if (found?.dir !== who.dir || found.until <= Date.now() || !await hasSince(who, found.person, found.until - CODE_MS) || codes.get(given) !== found) throw new Fatal("that code is not valid. Get another one in the computers of your settings", 403); // it has 50 bits, so there is no limit of wrong ones, with which anybody could end it
  codes.delete(given);
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
  const computer = { id: crypto.randomUUID(), name: String(name).slice(0, 60), person: found.person, hash: hashOf(token), joined: Date.now(), at: Date.now() };
  save(who.dir, { computers: [...memoryOf(who.dir).computers, computer] });
  await changed(who);
  return { token };
}

/** Takes computers away: what they do fails at once, and what waits for one of them looks for another. */
function disconnect(dir, gone) {
  const { computers, places } = memoryOf(dir);
  const ids = new Set(gone.map(({ id }) => id));
  save(dir, { computers: computers.filter(({ id }) => !ids.has(id)), places: Object.fromEntries(Object.entries(places).filter(([, at]) => !ids.has(at))) });
  for (const { id, name } of gone) {
    const link = links.get(id);
    links.delete(id);
    link?.cut?.();
    link?.arrived.resolve();
    for (const { fail } of link?.jobs.values() ?? []) fail(new Fatal(`${name} was disconnected`));
  }
}

/** DELETE /computers/:computer. The owner can take away the one of anybody. */
export async function remove({ computer: id }, who) {
  const found = memoryOf(who.dir).computers.find((one) => one.id === id && (one.person === who.holder || who.person === who.owner));
  if (!found) throw new Fatal("you do not have that computer", 404);
  disconnect(who.dir, [found]);
  await changed(who);
  return { text: `${found.name} is disconnected. The environments of the agents stay in it, with their files: guri join turns them off there as soon as it hears of this, or when it runs there again.` };
}

/** person/removed */
export async function personRemoved({ holder }, who) {
  await who.call("person/removed", { holder });
  for (const [code, one] of codes) if (one.dir === who.dir && one.person === holder) codes.delete(code);
  const gone = memoryOf(who.dir).computers.filter((one) => one.person === holder);
  if (!gone.length) return;
  disconnect(who.dir, gone);
  await changed(who);
}

/** computers/reset. The other people are gone, and one who comes later with the same name must not get their computers. */
export function reset({ owner }, { dir }) {
  if (!existsSync(join(dir, "computers.json"))) return;
  for (const [code, one] of codes) if (one.dir === dir && one.person !== owner) codes.delete(code);
  disconnect(dir, memoryOf(dir).computers.filter((one) => one.person !== owner));
  save(dir, { computers: memoryOf(dir).computers.map(({ machines, ...one }) => one), places: {} });
}

/** GET /computers, for the settings: how to add one. The ones that there are come with `host/computer/status`. */
export const options = (_, { url }) => ({ title: "", options: [
  { name: "add", type: "action", title: "Add a computer", help: `Run "${joinWith(url)}" on it`, copy: joinWith(url), label: "Get a code", change: { path: "POST /computers/codes" } },
] });

/** host/computer/status */
export const statusFar = ({ load } = {}, { dir }) => ({ places: memoryOf(dir).computers.map(({ id, name, person, at }) => {
  const away = !links.get(id)?.send;
  return {
    id, name, person, away, at: away ? at : undefined, load: load && !away ? loadNow(links.get(id)) : undefined,
    options: [{ name: "remove", type: "action", title: "Disconnect it", label: "Disconnect", danger: true, confirm: `No agent will run in ${name} anymore, and their files stay in it`, change: { path: "DELETE /computers/:computer", input: { computer: id } } }],
  };
}) });

/** host/computer/people */
export const peopleFar = (_, { dir }) => [...new Set(memoryOf(dir).computers.map(({ person }) => person))];

// ─── The connection ──────────────────────────────────────────────────────────────────────────────

async function computerOf(who, token) {
  const find = () => memoryOf(who.dir).computers.find(({ hash }) => hash === hashOf(token));
  const gone = new Fatal("this computer was disconnected", 401);
  const found = find();
  if (!found) throw gone;
  const lasts = await hasSince(who, found.person, found.joined);
  if (!find()) throw gone; // it was taken away while that was asked
  if (lasts) return found;
  // Nothing told of it if the plugin was off, so it goes now: with access given again, its token would be good.
  disconnect(who.dir, [found]);
  await changed(who);
  throw gone;
}

const textOf = (value, most) => typeof value === "string" ? value.slice(-most) : "";

/** What a computer says that a job did, with only what a job says, and the end of its texts. */
const ranOf = ({ output, errors, code, stopped }, most) => ({
  output: textOf(output, most), errors: textOf(errors, most),
  code: Number.isInteger(code) ? code : undefined, stopped: Number.isFinite(stopped) ? stopped : undefined,
});

/** Counts from now the time that a computer can be silent. */
function hear(link) {
  clearTimeout(link.silent);
  link.silent = setTimeout(() => link.cut?.(), SILENT_MS).unref();
}

/** POST /computers/stream. `open` changes each time that the program of the computer opens, and `jobs` are the ones that it has. */
export async function stream({ token, open, jobs, machines, load }, who) {
  const { id } = await computerOf(who, token);
  check(machines);
  const link = linkOf(id);
  link.cut?.();
  heardLoad(link, load);
  let beat;
  let cut;
  const body = new ReadableStream({
    start(to) {
      const write = (text) => { try { to.enqueue(new TextEncoder().encode(text)); } catch { cut(); } };
      const send = (order) => write(`data: ${JSON.stringify(order)}\n\n`);
      cut = async () => {
        if (link.send !== send) return;
        clearInterval(beat);
        clearTimeout(link.silent);
        Object.assign(link, { send: undefined, cut: undefined, arrived: Promise.withResolvers() });
        try { to.close(); } catch {}
        for (const job of link.jobs.values()) job.late = setTimeout(() => {
          link.stops.add(job.id);
          job.fail(new Fatal(lostIn(who.dir, id).message)); // trying again would wait as long again
        }, job.patience).unref();
        // What was saved stays when it is the gateway that closes, for when it opens again.
        if (await who.call("agent/machines/refresh").then((said) => said?.closing, () => true)) return;
        if (link.send) return; // it connected again meanwhile
        keep(who.dir, id, (link.machines ?? []).map((one) => ({ ...one, state: "asleep" }))); // what runs there does not run for guri
        update(who.dir, id, { at: Date.now() });
        await changed(who).catch(() => {});
      };
      Object.assign(link, { send, cut });
      beat = setInterval(() => write(": still here\n\n"), BEAT_MS);
      write(": hello\n\n");
      for (const job of link.jobs.values()) {
        clearTimeout(job.late);
        if (jobs.includes(job.id)) continue;
        if (job.sent && job.sent !== open) job.fail(lostIn(who.dir, id)); // it closed in the middle, and doing it again could do it twice
        else sendTo(link, job, open);
      }
      for (const stop of link.stops) jobs.includes(stop) ? send({ stop }) : link.stops.delete(stop);
      link.open = open;
    },
    cancel: () => cut(),
  });
  hear(link);
  keep(who.dir, id, machines);
  link.arrived.resolve();
  await changed(who);
  return new Response(body, { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } });
}

const lostIn = (dir, id) => new Error(`${memoryOf(dir).computers.find((one) => one.id === id)?.name ?? "the computer"} went away while this ran. It may have been done: check it before you do it again`);

function sendTo(link, job, open = link.open) {
  job.sent = open;
  link.send(job.order);
}

/** POST /computers/results. What arrives twice is heard once. It returns the jobs that nobody waits for here. */
export async function results({ token, events, machines, load }, who) {
  const { id } = await computerOf(who, token);
  check(machines);
  const link = linkOf(id);
  hear(link);
  heardLoad(link, load);
  if (keep(who.dir, id, machines)) await who.call("agent/machines/refresh");
  const unknown = new Set();
  for (const { job: name, n, line, ran, error } of events) {
    const job = link.jobs.get(name);
    if (line === undefined) link.stops.delete(name);
    if (!job) unknown.add(name);
    else if (n > job.n) {
      job.n = n;
      if (line !== undefined) job.heard?.(String(line));
      else if (ran) job.end(ranOf(ran, job.isTurn ? MAX_ERRORS : job.order.program.maxChars ?? Infinity));
      else job.fail(new (error?.fatal ? Fatal : Error)(textOf(error?.message, MAX_ERRORS) || "it failed there"));
    }
  }
  return { unknown: [...unknown] };
}

// ─── The host ────────────────────────────────────────────────────────────────────────────────────

/** The computer that has the files of an agent, or for a new one the first that is connected. */
function choose({ dir, holder }, key) {
  const { computers, places } = memoryOf(dir);
  const mine = computers.filter((one) => one.person === holder);
  return mine.find(({ id }) => id === places[key]) ?? mine.find(({ id }) => links.get(id)?.send) ?? mine[0];
}

/** Waits for the computer of an agent, for a while. */
async function reach(who) {
  const key = computerKey(who);
  const stopped = Promise.withResolvers();
  const stop = () => stopped.reject(who.signal.reason);
  who.signal?.addEventListener("abort", stop);
  try {
    for (const end = Date.now() + AWAY_MS; ;) {
      who.signal?.throwIfAborted();
      const computer = choose(who, key);
      if (!computer) throw new Fatal("you have no computer connected. Add one in the computers of your settings, or choose another place next to where you write");
      const link = linkOf(computer.id);
      if (link.send) {
        const { places } = memoryOf(who.dir);
        if (places[key] !== computer.id) save(who.dir, { places: { ...places, [key]: computer.id } });
        return link;
      }
      const left = end - Date.now();
      if (left <= 0) throw new Fatal(`${computer.name} is away, so nothing ran. Open it and run guri join there, or choose another place next to where you write`);
      await Promise.race([link.arrived.promise, stopped.promise, Bun.sleep(left)]);
    }
  } finally { who.signal?.removeEventListener("abort", stop); }
}

/** Gives a job to the computer of an agent, and waits for it. */
async function giveTo(who, isTurn, program, { patience, heard }) {
  const link = await reach(who);
  const { promise, resolve, reject } = Promise.withResolvers();
  const id = crypto.randomUUID();
  const { bot, channel, holder, removed } = who;
  const order = { job: id, isTurn, program, bot, channel, person: holder, removed };
  const job = { id, isTurn, order, n: 0, patience, heard, end: resolve, fail: reject };
  const stop = () => {
    link.stops.add(id);
    link.send?.({ stop: id });
    setTimeout(() => reject(who.signal.reason), link.send ? STOP_MS : 0);
  };
  link.jobs.set(id, job);
  const over = isTurn ? who.signal?.stopped ?? who.signal : who.signal; // a turn goes on there while the gateway is closed
  over?.addEventListener("abort", stop);
  if (link.send) sendTo(link, job);
  try { return await promise; } finally {
    clearTimeout(job.late);
    link.jobs.delete(id);
    over?.removeEventListener("abort", stop);
  }
}

/**
 * Whether nono worked in the container of an agent in a computer, which the gateway keeps: then nothing runs there without it.
 * @returns {number | boolean} when that container was made, if its computer says it
 */
function ranIn(who) {
  const key = computerKey(who);
  const { computers, places } = memoryOf(who.dir);
  const computer = computers.find(({ id }) => id === places[key]);
  return computer?.nono?.includes(key) ? computer.made?.[key] ?? true : false;
}

/** host/computer/note: what a turn says of its container in a computer, which is shown while it is on, and whether nono runs there, which is kept. */
export async function noteFar({ text, ran }, who) {
  const key = computerKey(who);
  const { computers, places } = memoryOf(who.dir);
  const computer = computers.find(({ id }) => id === places[key]);
  if (!computer) return;
  const made = links.get(computer.id)?.machines?.find((one) => computerKey(one) === key)?.made;
  if (ran === true && (!computer.nono?.includes(key) || computer.made?.[key] !== made)) update(who.dir, computer.id, { nono: [...new Set([...computer.nono ?? [], key])], made: { ...computer.made, [key]: made } });
  const said = String(text ?? "").slice(0, NOTE_CHARS);
  const place = `${who.dir} ${key}`;
  const before = notes.get(place);
  if (!said || (before?.text === said && before.made === made)) return; // an empty one keeps what was said
  notes.set(place, { computer: computer.id, made, text: said });
  await who.call("agent/machines/refresh");
}

/** host/computer/run */
export async function runFar(program, who) {
  await reach(who); // which says in what computer it is
  return giveTo(who, false, { ...Object.fromEntries(PROGRAM.map((name) => [name, program[name]])), ran: ranIn(who) }, { patience: program.seconds * 1_000 + 60_000 });
}

/** host/computer/turn */
export async function turnFar({ command, listener }, who) {
  let sent = Promise.resolve();
  const heard = (line) => { sent = sent.then(() => who.call("agent/heard", { listener, line })).catch(() => {}); }; // the program asks again what gets lost
  await reach(who);
  const ran = await giveTo(who, true, { command, ran: ranIn(who) }, { patience: AWAY_MS, heard });
  await sent;
  return ran;
}

/** host/computer/list */
export const listFar = (_, { dir }) => memoryOf(dir).computers.flatMap(({ id, person, machines = [] }) => machines.filter((one) => one.person === person)
  // guri asks again at `until`, which would be all the time once it passed, and what a computer that is away saved does not change until it is back.
  .map((one) => {
    const said = notes.get(`${dir} ${computerKey(one)}`);
    return { ...one, ...(said?.computer === id && said.made === one.made && one.state === "on" && { text: both(one.text, said.text) }), place: id, until: links.get(id)?.send && one.until > Date.now() ? one.until : undefined, warning: one.warning ? WARNING : undefined };
  }));

/** host/computer/place */
export function placeFar(_, who) {
  const { name = "a computer" } = choose(who, computerKey(who)) ?? {};
  return { text: describe(`in ${name}, a computer of the person`), commands: `in an environment of ${who.bot}, in ${name}` };
}
