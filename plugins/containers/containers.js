/**
 * One container for each agent in each channel and for each person, in the computer of the gateway but closed: nothing of its disk is inside. The
 * program that has them can be docker, podman or the container of Apple, because only what the three do in the same way is used. The first command
 * makes it, and the next ones start it if it is not on. It stops when nobody used it for idle_seconds, and its disk stays.
 *
 * Nothing here deletes a container or an image.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Fatal, WORKSPACE, cut, quote, ranOf, runProgram, scriptOf } from "guri";

/** What "plugins.containers" can change in config.json. */
const SETTINGS = { program: "docker", image: "node:24", idle_seconds: 1_800 };
const START_SECONDS = 600; // the first time the image has to come
const SPARE_SECONDS = 10;
const STOP_MS = 500;
const MAX_ERRORS = 1_000;
const LONGEST_MS = 2 ** 31 - 1; // a timer of more than this ends at once
const MISSING = /no such container|no container with|not found/i; // as docker, podman and the one of Apple say it
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const OUTSIDE = "GURI_ENV_"; // before each variable until it is inside, because the program of containers would obey a DOCKER_HOST or a PATH
const DELETED = "the one before was deleted, with its files";

/**
 * What this process knows of each container, by the folder of the data and its place. `last` ends when nothing is starting or stopping it, `running`
 * counts its programs, `idle` is the timer that stops it, `now` what was said last of it, and `gone` what happened to its files.
 * @type {Map<string, { last: Promise<any>, running: number, idle?: any, gone?: string, now?: { state: string, at: number, text?: string } }>}
 */
const containers = new Map();
const settingsOf = ({ settings }) => ({ ...SETTINGS, ...settings });

/** The place of a container in containers.json: the channel by its id, because its name can change. */
function keyOf({ bot, channel, starter, person }) {
  if (!bot || !channel || !(starter ?? person)) throw new Fatal("it is not known who a container is for"); // without all of them, two people could get the same one
  return `${bot}/${channel}/${starter ?? person}`;
}

function containerOf(dir, key) {
  const name = `${dir} ${key}`;
  if (!containers.has(name)) containers.set(name, { last: Promise.resolve(), running: 0 });
  return containers.get(name);
}

/** What is saved in the folder of the data: the id of this guri, which tells its containers from the ones of another one, and since when each one is on or asleep. */
function memoryOf(dir) {
  const path = join(dir, "containers.json");
  if (!existsSync(path)) writeFileSync(path, JSON.stringify({ guri: crypto.randomUUID(), containers: {} }));
  return JSON.parse(readFileSync(path, "utf8"));
}

function remember(dir, key, state) {
  const memory = memoryOf(dir);
  if (memory.containers[key]?.state === state) return;
  writeFileSync(join(dir, "containers.json"), JSON.stringify({ ...memory, containers: { ...memory.containers, [key]: { state, at: Date.now() } } }));
}

/** By a hash, because "a-b" and "c" cannot get the one of "a" and "b-c". */
const nameOf = (dir, key) => `guri-${new Bun.CryptoHasher("sha256").update(`${memoryOf(dir).guri}/${key}`).digest("hex").slice(0, 24)}`;

/** Says what a container does now to the screens of its person. */
async function tell(who, container, state, text) {
  if (container.now?.state === state && container.now.text === text) return;
  container.now = { state, at: Date.now(), text };
  await who.call("agent/machines/refresh");
}

const ask = (who, args, more) => runProgram({ command: [settingsOf(who).program, ...args], seconds: START_SECONDS, maxChars: MAX_ERRORS, ...more }, { folder: who.dir, secrets: [], signal: who.signal });

// ─── On and off ──────────────────────────────────────────────────────────────────────────────────

/** Starts the container of a bot, which does nothing if it is on, or makes it. @returns {Promise<string>} its name */
function up(who) {
  const key = keyOf(who);
  const container = containerOf(who.dir, key);
  const next = async () => {
    who.signal?.throwIfAborted();
    const name = nameOf(who.dir, key);
    const saved = memoryOf(who.dir).containers[key];
    try {
      if (saved?.state !== "on") await tell(who, container, saved ? "waking" : "starting");
      const started = await ask(who, ["start", name]);
      who.signal?.throwIfAborted();
      if (started.code !== 0) {
        const { image } = settingsOf(who);
        const [bot, channel, person] = key.split("/");
        const labels = Object.entries({ guri: memoryOf(who.dir).guri, agent: bot, channel, person }).flatMap(([label, value]) => ["--label", `${label}=${value}`]);
        // The first process takes the ones that nobody waits for, or a turn that ended would look alive. /tmp has the turns that run, so it cannot stay when it stops.
        const made = await ask(who, ["run", "-d", "--init", "--name", name, ...labels, "--tmpfs", "/tmp", image, "sleep", "infinity"]);
        who.signal?.throwIfAborted();
        if (made.code !== 0) throw new Fatal(`the container of ${bot} did not start: ${cut(made.stopped ? `it took more than ${made.stopped} s` : [...new Set([made.errors, started.errors].map((text) => text.trim()))].join("\n"), MAX_ERRORS)}`);
        container.gone = saved && DELETED;
      }
      remember(who.dir, key, "on");
      await tell(who, container, "on", container.gone);
      return name;
    } catch (error) {
      if (who.signal?.aborted) {
        container.now = undefined; // somebody stopped it, so nothing failed
        await who.call("agent/machines/refresh");
      } else await tell(who, container, "failed", error.message);
      throw error;
    }
  };
  container.last = container.last.then(next, next);
  return container.last;
}

/** Counts the idle time of a container from now, and stops it after that. */
function rest(who, key) {
  const container = containerOf(who.dir, key);
  const stop = async () => {
    if (container.running || memoryOf(who.dir).containers[key]?.state !== "on") return;
    const name = nameOf(who.dir, key);
    const { code, errors, stopped } = await ask({ ...who, signal: undefined }, ["stop", name]).catch((error) => ({ errors: error.message }));
    if (code !== 0 && !MISSING.test(errors)) {
      console.error(`containers: ${name} did not stop, and it is tried again later: ${cut(stopped ? `it took more than ${stopped} s` : errors.trim(), MAX_ERRORS)}`);
      return rest(who, key);
    }
    Object.assign(container, { now: undefined, gone: undefined });
    remember(who.dir, key, "asleep");
    await who.call("agent/machines/refresh");
  };
  clearTimeout(container.idle);
  container.idle = setTimeout(() => { container.last = container.last.then(stop, stop); }, Math.min(settingsOf(who).idle_seconds * 1_000, LONGEST_MS)).unref();
}

/** Runs a script in the container of a bot. If it has to end before its time `stop` runs there, because the one that waits for it here can end alone. */
async function runThere(who, { script, stop }, { env = {}, input, seconds, maxChars, heard }) {
  const names = Object.keys(env);
  const wrong = names.find((name) => !NAME.test(name)); // they go in the script
  if (wrong !== undefined) throw new Fatal(`${JSON.stringify(wrong)} cannot be the name of a variable`);
  const key = keyOf(who);
  const container = containerOf(who.dir, key);
  container.running++;
  clearTimeout(container.idle);
  let ended = false;
  let end;
  try {
    const name = await up(who);
    end = async () => { for (; !ended; await Bun.sleep(STOP_MS)) await ask({ ...who, signal: undefined }, ["exec", name, "/bin/bash", "-c", stop], { seconds: SPARE_SECONDS }).catch(() => {}); }; // again, because it can be about to start
    who.signal?.addEventListener("abort", end);
    if (who.signal?.aborted) end();
    const restore = names.map((each) => `export ${each}="$${OUTSIDE}${each}"; unset ${OUTSIDE}${each}; `).join("");
    // The values are not in the command, which anybody in the computer can read.
    const command = ["exec", ...(input === undefined ? [] : ["-i"]), ...names.flatMap((each) => ["-e", OUTSIDE + each]), name, "/bin/bash", "-c", restore + script];
    const began = Date.now();
    return { began, ...await ask({ ...who, signal: undefined }, command, { env: Object.fromEntries(Object.entries(env).map(([each, value]) => [OUTSIDE + each, value])), input, seconds: seconds && seconds + SPARE_SECONDS, maxChars, heard }) };
  } finally {
    ended = true;
    if (end) who.signal?.removeEventListener("abort", end);
    container.running--;
    rest(who, key);
  }
}

// ─── The paths ───────────────────────────────────────────────────────────────────────────────────

/** host/containers/run. `Program` in src/gateway.js says what it takes and returns. */
export async function run(program, who) {
  const { env, input, seconds, maxChars } = program;
  const { code, began, ...ran } = await runThere(who, scriptOf(program), { env, input, seconds, maxChars });
  return ran.stopped ? ran : ranOf(ran, code, began, seconds);
}

/** host/containers/turn. Runs a program without a limit of time, and gives each line that it writes to `heard`. */
export function turn({ command, heard }, who) {
  const pid = `/tmp/guri-${crypto.randomUUID()}`;
  const script = `${WORKSPACE}; echo $$ > ${pid}; exec ${command.map(quote).join(" ")}`;
  return runThere(who, { script, stop: `[ ! -e ${pid} ] || kill -TERM "$(cat ${pid})"` }, { heard, seconds: undefined, maxChars: MAX_ERRORS });
}

/** host/containers/wake. It starts none: one that is on stays for longer, because its agent is asked something. */
export function wake(_, who) {
  const key = keyOf(who);
  if (memoryOf(who.dir).containers[key]?.state === "on") rest(who, key);
}

/** host/containers/list. One that was on when the gateway closed has its idle time again, because nobody else stops it. */
export function list(_, who) {
  const saved = memoryOf(who.dir).containers;
  const inMemory = [...containers].filter(([name, { now }]) => now && name.startsWith(`${who.dir} `)).map(([name]) => name.slice(who.dir.length + 1));
  return [...new Set([...Object.keys(saved), ...inMemory])].map((key) => {
    const container = containerOf(who.dir, key);
    if (saved[key]?.state === "on" && !container.idle && !container.running) rest(who, key);
    const [bot, channel, person] = key.split("/");
    return { bot, channel: Number(channel), person, ...(container.now ?? saved[key]) };
  });
}

/** What a bot has to know of its container, which is `where`. */
export function describe(where) {
  return [
    `Your commands run in a Linux container of your own, ${where}, only for this channel and the person who asks, in the folder workspace of your home: leave your files there. The files that you or others have in other channels are not in it, and nobody gets the ones of this one: what another agent needs to know has to be in what you write to it, and what others should have, in your answer. It starts with your first command and stops when you have been idle for a while: the programs that you left running end, /tmp is emptied and the rest of its disk stays.`,
    "guri itself runs outside of it, where you cannot reach: its code, its data and its settings are not here. Use your other tools for that.",
  ].join("\n\n");
}

/** host/containers/place */
export const place = (_, { bot, settings }) => ({ text: describe(`made from the image ${settingsOf({ settings }).image}`), commands: `in a container of ${bot}` });

export { openComputer } from "./computer.js";
export { addCode, joinComputer, listFar, options, peopleFar, placeFar, remove, results, runFar, stream, turnFar } from "./computers.js";
