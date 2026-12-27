/**
 * One Linux machine of boat.dev for each agent in each channel and for each person, where its whole turn runs instead of on the machine of the
 * gateway. It starts when somebody asks the agent something there, and boat stops it by itself when it has been idle for idle_seconds. Its
 * disk stays for the next time. An agent that is asked in another channel, or by another person, starts clean: nothing of one machine gets to another.
 *
 * All runs as the user of boat, so an agent can read what is in its machine, also the account of its person: that is why nobody shares one.
 * A secret only travels in `env` and `stdin`, which boat does not save.
 *
 * If boat fails, the bot gets the error, and nothing runs in another place.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Fatal, cut } from "guri";

/** What "boat" can change in config.json. */
const SETTINGS = { url: "https://boat.dev/api/v1", type: "small", idle_seconds: 1_800 };
const HOME = "/home/user"; // boat saves all of /home when a machine stops
const MAX_SECONDS = 590; // boat gives a command 600 at most, and the machine has to stop it before
const SPARE_SECONDS = 10;
const MAX_INPUT = 5_000_000; // bytes that boat takes for a program
const START_MS = 180_000;
const REQUEST_MS = 60_000;
const POLL_MS = 500;
const STREAM_MS = 660_000; // boat ends the stream of a program after 10 minutes, and it is opened again
const TURN_SECONDS = 60; // that a machine has left at least while a turn runs in it: boat says something each 15 s
const CUTS = 5; // in a row, before a turn starts again
const MAX_ERRORS = 1_000;
const LATE_MS = 1_000; // what the news of the start of a command can take
const LONGEST_MS = 2 ** 31 - 1; // a timer of more than this ends at once
const KILLED = 137; // how a program ends when it is stopped by force
const UP = ["ready", "idle", "running"];
const PASSING = ["machine_not_running", "sandbox_not_ready", "sandbox_stopping", "sandbox_resuming"]; // nothing was done, and it can be once the machine is there

const DASHBOARD = "https://boat.dev/dashboard";
/** What a person is told of the errors of boat that they can do something about, by their code. */
const REASONS = {
  billing_required: `there is no money left in boat. Whoever has the account has to add some at ${DASHBOARD}`,
  trial_compute_limit_reached: `the trial of boat ended. Whoever has the account has to choose a plan at ${DASHBOARD}`,
  limit_reached: "too many computers are on at the same time for the plan of boat",
  rate_limited: "too many computers were started in a short time",
};
const EXPIRED = "the files of the one before are gone, because nobody used it for weeks";
const DELETED = "the one before was deleted in boat, with its files";

/**
 * What this process knows of each machine, by the folder of the data and its place. `last` ends when nothing is starting
 * it, so two messages at once do not make two. `until` is when boat stops it, `now` what was said last of it, and `gone` what
 * happened to its files, which is said until it goes to sleep.
 * @type {Map<string, { last: Promise<any>, id?: string, known?: boolean, until: number, expired?: string, gone?: string, now?: { state: string, at: number, text?: string, again?: number } }>}
 */
const machines = new Map();
const timers = new Map(); // by the folder of the data, the one of the next machine that goes to sleep
const settingsOf = ({ settings }) => ({ ...SETTINGS, ...settings });

/** What makes a machine another one, as boat keeps it: the channel by its id, because its name can change. */
const labelsOf = ({ dir, bot, channel, starter, person }) => ({ guri: memoryOf(dir).guri, agent: bot, channel: String(channel), person: starter ?? person });

/** The name of a machine in boat.json. */
function keyOf({ bot, channel, starter, person }) {
  if (!bot || !channel || !(starter ?? person)) throw new Fatal("it is not known who a machine is for"); // without all of them, two people could get the same one
  return `${bot}/${channel}/${starter ?? person}`;
}

function machineOf(who) {
  const name = `${who.dir} ${keyOf(who)}`;
  if (!machines.has(name)) machines.set(name, { last: Promise.resolve(), until: 0 });
  return machines.get(name);
}

/** What is saved in the folder of the data: the id of this guri, which tells its machines from the ones of others with the same key, and the id of each machine with when boat stops it. */
function memoryOf(dir) {
  const path = join(dir, "boat.json");
  if (!existsSync(path)) writeFileSync(path, JSON.stringify({ guri: crypto.randomUUID(), machines: {} }));
  return JSON.parse(readFileSync(path, "utf8"));
}

function remember(who, id, until) {
  const memory = memoryOf(who.dir);
  const key = keyOf(who);
  const before = memory.machines[key];
  const now = id && { id, until: until ?? (before?.id === id ? before.until : undefined) };
  if (before?.id !== now?.id || before?.until !== now?.until) writeFileSync(join(who.dir, "boat.json"), JSON.stringify({ ...memory, machines: { ...memory.machines, [key]: now } }));
}

/** Says what a machine does now to the screens of its person. */
async function tell(who, machine, state, more) {
  const now = { state, at: machine.now?.state === state ? machine.now.at : Date.now(), ...more };
  if (JSON.stringify(now) === JSON.stringify(machine.now)) return;
  machine.now = now;
  await who.call("agent/machines/refresh");
}

// ─── The API ─────────────────────────────────────────────────────────────────────────────────────

/** @returns {Error} with `passing` if nothing was done and it can be sent again, after `wait` milliseconds */
function problem({ status, code, message, retryable, after }) {
  if (status === 401) return new Fatal("boat rejected the API key. Open the gateway again with --key to change it");
  const passing = Boolean(retryable) || (status === 429 && code !== "trial_compute_limit_reached") || PASSING.includes(code); // 429: too many machines, or too many starts for the plan
  const text = `boat: ${cut(String(message ?? "something I do not understand"), 300)} (${code ?? status})`;
  return Object.assign(new (passing || status >= 500 ? Error : Fatal)(text), { code, passing, reason: REASONS[code], wait: after ? after * 1_000 : undefined });
}

/** @returns {Promise<Response>} one that is not an error */
async function send(who, method, path, body, { headers = {}, ms = REQUEST_MS } = {}) {
  if (!who.key) throw new Fatal("the boat API key is missing. Open the gateway again with --key, or with it in BOAT_API_KEY");
  const response = await fetch(settingsOf(who).url + path, {
    method,
    redirect: "error", // the key is only for boat
    timeout: false, // Bun cuts at five minutes by default
    signal: AbortSignal.any([AbortSignal.timeout(ms)]), // with the one of timeout() alone, Bun can leave the answer without an end
    headers: { authorization: `Bearer ${who.key}`, "content-type": "application/json", ...headers },
    body: body && JSON.stringify(body),
  }).catch((error) => { throw Object.assign(new Error(`boat does not answer: ${error.message}`), { lost: true, reason: "boat does not answer" }); });
  if (response.ok) return response;

  const { error = {} } = await response.json().catch(() => ({}));
  throw problem({ status: response.status, code: error.code, message: error.message, retryable: error.details?.retryable, after: Number(response.headers.get("retry-after")) });
}

const ask = async (...request) => (await send(...request)).json();

/** What boat says while something runs, which comes in lines. */
async function* linesOf(response) {
  let rest = "";
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop();
    for (const line of lines.filter(Boolean)) yield JSON.parse(line);
  }
}

/** Runs a command in a machine and waits for it. */
async function execute(who, id, { command, env, input, seconds, maxChars = Infinity }) {
  const body = { command, env, stdin: input, timeoutSeconds: seconds + SPARE_SECONDS, stream: true };
  const response = await send(who, "POST", `/sandboxes/${id}/commands`, body, { ms: (seconds + SPARE_SECONDS) * 1_000 + 2 * REQUEST_MS });
  const ran = { output: "", errors: "" };
  let began = Date.now();

  for await (const { type, data, exitCode, error, message, retryable } of linesOf(response)) {
    if (type === "started") began = Date.now();
    if (type === "stdout") ran.output = (ran.output + data).slice(-maxChars);
    if (type === "stderr") ran.errors = (ran.errors + data).slice(-maxChars);
    if (type === "error") throw problem({ code: error, message, retryable });
    if (type === "exit") return (exitCode ?? KILLED) === KILLED && Date.now() - began >= seconds * 1_000 - LATE_MS ? { ...ran, stopped: seconds } : { ...ran, code: exitCode ?? KILLED };
  }
  throw new Error("boat cut the connection before the command ended. It may have been done: check it before you do it again");
}

/** Ends a program with its children, by the `mark` in its arguments. Boat goes on with a command that nobody listens to, and its API only stops the ones that it runs in the background. */
async function kill(who, id, mark) {
  const groups = `ps -ewwo pgid=,args= | awk '/^ *[0-9]+ \\/bin\\/bash -c "[$]@".* ${mark} / { print $1 }'`;
  await execute(who, id, { command: `for group in $(${groups}); do kill -KILL -- "-$group"; done`, seconds: SPARE_SECONDS });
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

  for (let resumes = 0, wait = POLL_MS; ; wait = POLL_MS) {
    try {
      reason = undefined;
      box = await find(who, machine);
      state = box?.state;
      if (box && UP.includes(state)) {
        await send(who, "PATCH", `/sandboxes/${box.id}`, { ttlSeconds });
        const until = stopAt();
        remember(who, box.id, until);
        Object.assign(machine, { id: box.id, known: true, until });
        await tell(who, machine, "on", { text: machine.gone });
        return box.id;
      }
      if (!box) doing = "starting";
      else if (state === "archived") doing = "waking";
      if (!box && had) machine.gone = DELETED;
      if (state === "archived" && machine.now?.state === "on") machine.gone = undefined;
      await tell(who, machine, doing, { text: machine.gone });
      if (!box) {
        machine.known = false;
        const wanted = { name: `guri ${who.bot} ${who.channel}`, type: settingsOf(who).type, labels: labelsOf(who), ttlSeconds, noEnv: true, monitoring: false }; // nothing of the account goes in, and boat keeps no commands
        remember(who, (await ask(who, "POST", "/sandboxes", wanted, once)).sandbox.id, stopAt());
      } else if (state === "archived" || state === "error") {
        if (++resumes > 3) throw new Fatal(`the machine of ${who.bot} does not start: ${box.error ?? state}`);
        machine.known = false;
        await send(who, "POST", `/sandboxes/${box.id}/resume`, { ttlSeconds });
        remember(who, box.id, stopAt());
      } else if (state === "cancelled") {
        remember(who, undefined);
        throw new Fatal(`boat could not give ${who.bot} a machine: ${box.error ?? state}`);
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
function up(who, seconds, again) {
  const machine = machineOf(who);
  const { idle_seconds: idle } = settingsOf(who);
  const next = async () => {
    const enough = Date.now() + Math.max(seconds, idle / 2) * 1_000; // so each command does not have to ask for more time
    if (!again && machine.known && machine.until > enough) {
      await tell(who, machine, "on", { text: machine.gone }); // the last time that it was looked at can have failed
      return machine.id;
    }
    try {
      return await start(who, machine, Math.max(seconds, idle));
    } catch (error) {
      await tell(who, machine, "failed", { text: error.reason ?? error.message, again: error.again });
      throw error;
    }
  };
  machine.last = machine.last.then(next, next);
  return machine.last;
}

// ─── The paths ───────────────────────────────────────────────────────────────────────────────────

/** host/boat/wake */
export async function wake(_, who) {
  await up(who, 0, true);
}

/** host/boat/list. It asks nothing to boat: what is not starting is on until boat stops it. */
export function list(_, { dir, call }) {
  const saved = memoryOf(dir).machines;
  const inMemory = [...machines].filter(([name, { now }]) => now && name.startsWith(`${dir} `)).map(([name]) => name.slice(dir.length + 1));
  const ends = Object.values(saved).map(({ until }) => until).filter((until) => until > Date.now());

  clearTimeout(timers.get(dir));
  if (ends.length) timers.set(dir, setTimeout(() => call("agent/machines/refresh"), Math.min(Math.min(...ends) - Date.now(), LONGEST_MS)).unref());
  return [...new Set([...Object.keys(saved), ...inMemory])].map((key) => {
    const [bot, channel, person] = key.split("/");
    const { now } = machines.get(`${dir} ${key}`) ?? {};
    const until = saved[key]?.until;
    const doing = now && now.state !== "on" ? now : until > Date.now() ? { state: "on", text: now?.text } : { state: "asleep", at: until };
    return { bot, channel: Number(channel), person, ...doing };
  });
}

const IN_WORKSPACE = `export HOME=${HOME}; mkdir -p ${HOME}/workspace && cd ${HOME}/workspace || exit 1`;
const quote = (word) => `'${word.replaceAll("'", "'\\''")}'`;

/** host/boat/run. `Program` in src/gateway.js says what it takes and returns. */
export async function run({ command, env, input, seconds, maxChars, home }, who) {
  if (Buffer.byteLength(input ?? "") > MAX_INPUT) throw new Fatal("boat takes 5 MB for a program, and this conversation with its images is bigger");
  const limit = Math.min(seconds, MAX_SECONDS);
  const place = home
    ? `umask 077; home=$(mktemp -d) && cd "$home" || exit 1; trap 'rm -rf "$home"' EXIT; export ${home.map((name) => `${name}="$home"`).join(" ")}`
    : IN_WORKSPACE;
  const mark = `run-${crypto.randomUUID()}`;
  // The inner cat waits for whoever still has the output, and timeout stops them all. The machine keeps only the end of it, in bytes.
  const program = `timeout -s KILL ${limit} /bin/bash -c '"$@" | cat; exit \${PIPESTATUS[0]}' ${mark} ${command.map(quote).join(" ")}${input === undefined ? " </dev/null" : ""}`;
  const script = `/bin/bash -c ${quote(`${place}; ${maxChars ? `${program} | tail -c ${maxChars * 4}; exit \${PIPESTATUS[0]}` : program}`)}`;

  for (let tries = 1; ; tries++) {
    const id = await up(who, limit + SPARE_SECONDS, tries > 1);
    who.signal?.throwIfAborted();
    let ended = false;
    const stop = async () => { for (; !ended; await Bun.sleep(POLL_MS)) await kill(who, id, mark).catch(() => {}); }; // again, because it can be about to start
    who.signal?.addEventListener("abort", stop);
    try {
      return await execute(who, id, { command: script, env, input, seconds: limit, maxChars });
    } catch (error) {
      if (error.lost) throw new Error(`${error.message}. The command may have been done: check it before you do it again`);
      if (!error.passing || tries === 3) throw error;
      await Bun.sleep(error.wait ?? POLL_MS);
    } finally {
      ended = true;
      who.signal?.removeEventListener("abort", stop);
    }
  }
}

/** host/boat/turn. Runs a program in the background, without a limit of time, and gives each line that it writes to `heard`. */
export async function turn({ command, heard }, who) {
  const id = await up(who, TURN_SECONDS, true);
  who.signal?.throwIfAborted();
  const { processId } = await ask(who, "POST", `/sandboxes/${id}/commands`, { command: `/bin/bash -c ${quote(`${IN_WORKSPACE}; exec ${command.map(quote).join(" ")}`)}`, detached: true });
  const program = `/sandboxes/${id}/commands/${processId}`;
  const next = { stdoutOffset: 0, stderrOffset: 0 };
  let [line, errors, cuts, ended] = ["", "", 0, false];
  const stop = async () => { for (; !ended; await Bun.sleep(POLL_MS)) await send(who, "DELETE", program).catch(() => {}); };
  who.signal?.addEventListener("abort", stop);

  /** @returns {Promise<number | undefined>} how the program ended, or nothing if the stream did before */
  async function follow() {
    const response = await send(who, "GET", `${program}/stream?${new URLSearchParams(next)}`, undefined, { ms: STREAM_MS });
    for await (const { type, data, nextOffset, exitCode } of linesOf(response)) {
      cuts = 0;
      up(who, TURN_SECONDS).catch(() => {}); // if boat does not answer now, it is asked with the next line
      if (type === "exit") return exitCode ?? KILLED;
      if (type === "stderr") errors = (errors + data).slice(-MAX_ERRORS);
      if (type === "stdout") {
        const lines = (line + data).split("\n");
        line = lines.pop();
        lines.forEach(heard);
      }
      if (type === "stdout" || type === "stderr") next[`${type}Offset`] = nextOffset;
    }
  }

  try {
    for (;;) {
      const code = await follow().catch((error) => { if (error instanceof Fatal || ++cuts > CUTS) throw error; return Bun.sleep(POLL_MS * cuts); });
      if (code !== undefined) return { code, errors };
    }
  } finally {
    ended = true;
    who.signal?.removeEventListener("abort", stop);
  }
}

/** host/boat/place */
export const place = (_, { bot }) => ({
  text: [
    `Your commands run in a Linux machine of your own, only for this channel and the person who asks, Ubuntu on x86_64, as a user with sudo and in ${HOME}/workspace: leave your files there. The files that you or others have in other channels are not in it, and nobody gets the ones of this one: what another agent needs to know has to be in what you write to it, and what others should have, in your answer. Only your home stays when it stops, so install what you need there. The machine starts when somebody writes to you and stops when you have been idle for a while, and the programs that you left running end. If nobody writes to you for weeks, you can get an empty one.`,
    "guri itself runs in another machine that you cannot reach: its code, its settings, its messages, its plugins and the images that they attach are not in yours. To see messages use read and recall, and to see the settings use config. You cannot change them with bash: if something of guri has to change, tell the person what and where.",
  ].join("\n\n"),
  commands: `in ${HOME}/workspace, in the machine that ${bot} has in boat for this channel and person`,
});
