/**
 * The computers of the people, as the gateway sees them. The gateway cannot reach one, so `guri join`, in computer.js, opens all the connections: a
 * stream where the gateway writes each job, and requests with what happened to them. A job is only a program, a turn or its end, and whose container it
 * is for: what the containers are like is said by the computer.
 *
 * A computer does only the work of who added it, and it is not a session: with its token nobody can ask for anything else.
 * computers.json, in the folder of the data, has them with the hash of their token, and in which one the files of each agent are.
 */
import { join } from "node:path";
import { Fatal, readJson, writeWhole } from "guri";
import { describe } from "./containers.js";

const CODE_MS = 10 * 60_000;
const LETTERS = "0123456789abcdefghjkmnpqrstvwxyz"; // 32, without the ones that look like others
const BEAT_MS = 15_000;
const SILENT_MS = 45_000; // one that says nothing for this long is away: it says something every 15 s
const AWAY_MS = 180_000; // that an agent waits for a computer that is away
const STOP_MS = 10_000; // for a job to end when it is told to
const PROGRAM = ["command", "env", "input", "seconds", "maxChars", "home"];

/** @typedef {{ id: string, name: string, person: string, hash: string, at: number, machines?: any[] }} Computer `at` is when it was last here, and `machines` the containers that it had then */
/** @typedef {{ id: string, isTurn: boolean, sent?: string, order: any, n: number, patience: number, heard?: (line: string) => void, end: (ran: any) => void, fail: (error: Error) => void, late?: any }} Job `sent` is to which opening of the computer it was sent, and `n` the last thing that it said */

/** The codes that nobody has used yet. @type {Map<string, { dir: string, person: string, until: number }>} */
const codes = new Map();
/** What this process knows of each computer, by its id. `send` is there while it is connected, and `stops` has the jobs that it has to end, until it says that they did. @type {Map<string, { send?: (order: any) => void, cut?: () => void, silent?: any, jobs: Map<string, Job>, stops: Set<string>, machines?: any[], arrived: PromiseWithResolvers<void> }>} */
const links = new Map();

const hashOf = (token) => new Bun.CryptoHasher("sha256").update(String(token)).digest("hex");
const keyOf = ({ bot, channel, starter, person }) => `${bot}/${channel}/${starter ?? person}`;

/** @returns {{ computers: Computer[], places: Record<string, string> }} */
const memoryOf = (dir) => readJson(join(dir, "computers.json"), { computers: [], places: {} });
const save = (dir, changes) => writeWhole(join(dir, "computers.json"), JSON.stringify({ ...memoryOf(dir), ...changes }), 0o600);

function linkOf(id) {
  if (!links.has(id)) links.set(id, { jobs: new Map(), stops: new Set(), arrived: Promise.withResolvers() });
  return links.get(id);
}

/** Changes what is saved of a computer. */
const update = (dir, id, changes) => save(dir, { computers: memoryOf(dir).computers.map((one) => one.id === id ? { ...one, ...changes } : one) });

const isMachine = (one) => ["bot", "person", "state"].every((field) => typeof one?.[field] === "string") && Number.isInteger(one.channel) && ["undefined", "number"].includes(typeof one.at) && ["undefined", "string"].includes(typeof one.text);

/** What a computer says of its containers goes in one list with the ones of everybody, and a wrong one would break it. */
function check(machines) {
  if (!Array.isArray(machines) || !machines.every(isMachine)) throw new Fatal("machines has to be a list of what each container does", 400);
}

/** Keeps what the containers of a computer do. It is also saved, so a gateway that opens again knows which turns can be running there before the computer is back. */
function keep(dir, id, machines) {
  const link = linkOf(id);
  if (JSON.stringify(link.machines) === JSON.stringify(machines)) return false;
  update(dir, id, { machines });
  link.machines = machines;
  return true;
}

async function changed({ call }) {
  await call("view/refresh", { path: "GET /settings" });
  await call("agent/machines/refresh");
}

// ─── Adding one and taking it away ───────────────────────────────────────────────────────────────

/** POST /computers/codes */
export function addCode(_, { dir, person, url }) {
  for (const [code, one] of codes) if ((one.dir === dir && one.person === person) || one.until < Date.now()) codes.delete(code);
  const letters = [...crypto.getRandomValues(new Uint8Array(10))].map((byte) => LETTERS[byte % LETTERS.length]).join("");
  const code = `${letters.slice(0, 5)}-${letters.slice(5)}`;
  codes.set(code, { dir, person, until: Date.now() + CODE_MS });
  const command = `guri join ${url ?? "<the address of this gateway>"}`;
  return { code, copy: command, text: `${code} is the code, which works once, in ${CODE_MS / 60_000} minutes. It is asked for when you run this on the other computer, which needs guri, and docker, podman or the container of Apple: ${command}` };
}

/** POST /computers */
export async function joinComputer({ code, name }, who) {
  const given = String(code).trim().toLowerCase();
  const found = codes.get(given);
  if (found?.dir !== who.dir || found.until <= Date.now()) throw new Fatal("that code is not valid. Get another one in the accounts of your settings", 403); // it has 50 bits, so there is no limit of wrong ones, with which anybody could end it
  codes.delete(given);
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
  const computer = { id: crypto.randomUUID(), name: String(name).slice(0, 60), person: found.person, hash: hashOf(token), at: Date.now() };
  save(who.dir, { computers: [...memoryOf(who.dir).computers, computer] });
  await changed(who);
  return { token };
}

/** DELETE /computers/:computer */
export async function remove({ computer: id }, who) {
  const { computers, places } = memoryOf(who.dir);
  const found = computers.find((one) => one.id === id && one.person === who.person);
  if (!found) throw new Fatal("you do not have that computer", 404);
  save(who.dir, { computers: computers.filter((one) => one !== found), places: Object.fromEntries(Object.entries(places).filter(([, at]) => at !== id)) });
  const link = links.get(id);
  links.delete(id);
  link?.cut?.();
  for (const { fail } of link?.jobs.values() ?? []) fail(new Fatal(`${found.name} was disconnected`));
  await changed(who);
  return { text: `${found.name} is disconnected. The containers of your agents are still in it, turned off.` };
}

/** GET /computers, for the settings. */
export function options(_, { dir, person }) {
  const items = memoryOf(dir).computers.filter((one) => one.person === person).map(({ id, name, at }) => ({
    name: id, title: name, help: links.get(id)?.send ? "Connected" : "Away", at: links.get(id)?.send ? undefined : at,
    options: [{ name: "remove", type: "action", title: "Disconnect it", label: "Disconnect", danger: true, confirm: `Your agents will not run in ${name} anymore, and their files stay in it`, change: { path: "DELETE /computers/:computer", input: { computer: id } } }],
  }));
  return { title: "Computers", options: [
    ...(items.length ? [{ name: "list", type: "list", title: "Where your agents can run", items }] : []),
    { name: "add", type: "action", title: "Add a computer", help: "Your agents run in it, each one in its container, and they can reach its network. Nobody else uses it", label: "Get a code", change: { path: "POST /computers/codes" } },
  ] };
}

/** host/computer/people */
export const peopleFar = (_, { dir }) => [...new Set(memoryOf(dir).computers.map(({ person }) => person))];

// ─── The connection ──────────────────────────────────────────────────────────────────────────────

function computerOf(dir, token) {
  const found = memoryOf(dir).computers.find(({ hash }) => hash === hashOf(token));
  if (!found) throw new Fatal("this computer was disconnected", 401);
  return found;
}

/** Counts from now the time that a computer can be silent. */
function hear(link) {
  clearTimeout(link.silent);
  link.silent = setTimeout(() => link.cut?.(), SILENT_MS).unref();
}

/** POST /computers/stream. `open` changes each time that the program of the computer opens, and `jobs` are the ones that it has. */
export async function stream({ token, open, jobs, machines }, who) {
  const { id } = computerOf(who.dir, token);
  check(machines);
  const link = linkOf(id);
  link.cut?.();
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
export async function results({ token, events, machines }, who) {
  const { id } = computerOf(who.dir, token);
  check(machines);
  const link = linkOf(id);
  hear(link);
  if (keep(who.dir, id, machines)) await who.call("agent/machines/refresh");
  const unknown = new Set();
  for (const { job: name, n, line, ran, error } of events) {
    const job = link.jobs.get(name);
    if (line === undefined) link.stops.delete(name);
    if (!job) unknown.add(name);
    else if (n > job.n) {
      job.n = n;
      if (line !== undefined) job.heard?.(line);
      else if (ran) job.end(ran);
      else job.fail(error.fatal ? new Fatal(error.message) : new Error(error.message));
    }
  }
  return { unknown: [...unknown] };
}

// ─── The host ────────────────────────────────────────────────────────────────────────────────────

/** The computer that has the files of an agent, or for a new one the first that is connected. */
function choose({ dir, starter, person }, key) {
  const { computers, places } = memoryOf(dir);
  const mine = computers.filter((one) => one.person === (starter ?? person));
  return mine.find(({ id }) => id === places[key]) ?? mine.find(({ id }) => links.get(id)?.send) ?? mine[0];
}

/** Waits for the computer of an agent, for a while. */
async function reach(who) {
  if (!who.bot || !who.channel || !(who.starter ?? who.person)) throw new Fatal("it is not known who a computer is for");
  const key = keyOf(who);
  const stopped = Promise.withResolvers();
  const stop = () => stopped.reject(who.signal.reason);
  who.signal?.addEventListener("abort", stop);
  try {
    for (const end = Date.now() + AWAY_MS; ;) {
      who.signal?.throwIfAborted();
      const computer = choose(who, key);
      if (!computer) throw new Fatal("you have no computer connected. Add one in the accounts of your settings, or choose another place next to where you write");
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
  const { bot, channel, starter, person } = who;
  const order = { job: id, isTurn, program, bot, channel, person: starter ?? person };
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

/** host/computer/run */
export const runFar = (program, who) => giveTo(who, false, Object.fromEntries(PROGRAM.map((name) => [name, program[name]])), { patience: program.seconds * 1_000 + 60_000 });

/** host/computer/turn */
export async function turnFar({ command, listener }, who) {
  let sent = Promise.resolve();
  const heard = (line) => { sent = sent.then(() => who.call("agent/heard", { listener, line })).catch(() => {}); }; // the program asks again what gets lost
  const ran = await giveTo(who, true, { command }, { patience: AWAY_MS, heard });
  await sent;
  return ran;
}

/** host/computer/list */
export const listFar = (_, { dir }) => memoryOf(dir).computers.flatMap(({ id, person, machines = [] }) => machines.filter((one) => one.person === person)
  // guri asks again at `until`, which would be all the time once it passed, and what a computer that is away saved does not change until it is back.
  .map((one) => ({ ...one, until: links.get(id)?.send && one.until > Date.now() ? one.until : undefined })));

/** host/computer/place */
export function placeFar(_, who) {
  const { name = "a computer" } = choose(who, keyOf(who)) ?? {};
  return { text: describe(`in ${name}, a computer of the person`), commands: `in a container of ${who.bot}, in ${name}` };
}
