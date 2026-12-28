/**
 * One container for each agent in each channel and for each person, in the computer of the gateway but closed: nothing of its disk is inside. The
 * program that has them can be docker, podman or the container of Apple, because only what the three do in the same way is used. The first command
 * makes it, and the next ones start it if it is not on. It stops when nobody used it for idle_seconds, and its disk stays. What it says to guri
 * after a request ends does not arrive, so list() says `until` when each one stops and guri asks again then.
 *
 * Nothing here deletes a container or an image.
 */
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { CLEAN, Fatal, LOAD, LOAD_MS, WORKSPACE, both, cut, loadOf, quote, ranOf, readJson, runProgram, scriptOf, writeWhole } from "guri";

/** What "plugins.containers" can change in config.json. */
const SETTINGS = { program: "docker", image: "node:24", idle_seconds: 1_800 };
const START_SECONDS = 600; // the first time the image has to come
const SPARE_SECONDS = 10;
const STOP_MS = 500;
export const MAX_ERRORS = 1_000;
const LONGEST_MS = 2 ** 31 - 1; // a timer of more than this ends at once
const MISSING = /no such container|no container with|not found/i; // as docker, podman and the one of Apple say it
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const OUTSIDE = "GURI_ENV_"; // before each variable until it is inside, because the program of containers would obey a DOCKER_HOST or a PATH
const DELETED = "the one before was deleted, with its files";
export const WARNING = "ran an agent as root before, and what that one changed can still read the keys that are used there: remove its environment to get a new one, without its files, where no agent was ever root";
/**
 * What makes a user other than root to run what is of an agent, which as root could read any key of its container: the one of the image if it has
 * `node`, or one that is made. It gets the home of root with all that is there, once, so what a container already had goes on at the same paths.
 * It prints the user and the home, or nothing if the image already runs as another user.
 */
const OWNER = `${CLEAN}; [ "$(id -u)" = 0 ] || exit 0
user=node
[ "$(id -u "$user" 2>/dev/null || echo 0)" != 0 ] || { user=guri; id -u "$user" >/dev/null 2>&1 || useradd -M -d "$HOME" -s /bin/bash "$user" >&2 || adduser -D -H -h "$HOME" "$user" >&2 || exit 1; }
[ -e /var/tmp/guri-owned ] || {
  was=; [ ! -e "$HOME/workspace" ] || was=root
  mkdir -p "$HOME/workspace" && chown -R "$user:" "$HOME" || exit 1
  for one in /var/tmp/guri-*; do [ ! -e "$one" ] || chown -R "$user:" "$one" || exit 1; done
  echo "$was" > /var/tmp/guri-owned
}
printf '%s\\n%s\\n%s\\n' "$user" "$HOME" "$(cat /var/tmp/guri-owned)"`; // the last one says whether an agent ran there as root

/**
 * What this process knows of each container, by the folder of the data and its place. `last` ends when nothing is starting or stopping it, `running`
 * counts its programs, `idle` is the timer that stops it, at `stopsAt`, `now` what was said last of it, and `gone` what happened to its files.
 * @type {Map<string, { last: Promise<any>, running: number, idle?: any, stopsAt?: number, gone?: string, note?: string, as?: { user: string, home: string } | null, now?: { state: string, at: number, text?: string } }>}
 */
const containers = new Map();
export const settingsOf = ({ settings }) => ({ ...SETTINGS, ...settings });

/** The place of a container in containers.json: the channel by its id, because its name can change. */
function keyOf({ bot, channel, starter, person }) {
  if (!bot || !channel || !(starter ?? person)) throw new Fatal("it is not known who an environment is for"); // without all of them, two people could get the same one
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
  if (!existsSync(path)) writeWhole(path, JSON.stringify({ guri: crypto.randomUUID(), containers: {} }));
  return readJson(path);
}

const save = (dir, memory, key, saved) => writeWhole(join(dir, "containers.json"), JSON.stringify({ ...memory, containers: { ...memory.containers, [key]: saved } }));

function remember(dir, key, state) {
  const memory = memoryOf(dir);
  if (memory.containers[key]?.state === state) return;
  save(dir, memory, key, { ...memory.containers[key], state, at: Date.now() });
}

/** By a hash, because "a-b" and "c" cannot get the one of "a" and "b-c". */
const nameOf = (dir, key) => `guri-${new Bun.CryptoHasher("sha256").update(`${memoryOf(dir).guri}/${key}`).digest("hex").slice(0, 24)}`;

const refresh = (who) => who.call("agent/machines/refresh").catch(() => {}); // a container works also if the screens cannot be told

/** Says what a container does now to the screens of its person. */
async function tell(who, container, state, text) {
  if (container.now?.state === state && container.now.text === text) return;
  container.now = { state, at: Date.now(), text };
  await refresh(who);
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
        // The first process takes the ones that nobody waits for, or a turn that ended would look alive. /tmp is emptied when it stops, as in any computer.
        const made = await ask(who, ["run", "-d", "--init", "--name", name, ...labels, "--tmpfs", "/tmp", image, "sleep", "infinity"]);
        who.signal?.throwIfAborted();
        if (made.code !== 0) throw new Fatal(`the environment of ${bot} did not start: ${cut(made.stopped ? `it took more than ${made.stopped} s` : [...new Set([made.errors, started.errors].map((text) => text.trim()))].join("\n"), MAX_ERRORS)}`);
        container.gone = saved && DELETED;
        save(who.dir, memoryOf(who.dir), key, { ...saved, nono: undefined, root: undefined, made: Date.now() }); // another one, where nothing ran yet
        container.note = undefined;
        container.as = undefined;
      }
      remember(who.dir, key, "on"); // also if what comes next fails, so it is stopped when nobody uses it
      if (container.as === undefined) container.as = await userOf(who, name);
      await tell(who, container, "on", both(container.gone, container.note));
      return name;
    } catch (error) {
      if (who.signal?.aborted) {
        container.now = undefined; // somebody stopped it, so nothing failed
        await refresh(who);
      } else await tell(who, container, "failed", error.message);
      throw error;
    }
  };
  container.last = container.last.then(next, next);
  return container.last;
}

/** @returns {Promise<{ user: string, home: string } | null>} who runs what is of the agent in a container whose own user is root, or nothing */
async function userOf(who, name) {
  const { code, errors, output } = await ask(who, ["exec", name, "/bin/bash", "-c", OWNER]);
  if (code !== 0) throw new Fatal(`the container could not get a user other than root: ${cut(errors.trim(), MAX_ERRORS)}`);
  const [user, home, was] = output.trim().split("\n");
  const key = keyOf(who);
  const memory = memoryOf(who.dir);
  if (was === "root" && !memory.containers[key]?.root) save(who.dir, memory, key, { ...memory.containers[key], root: true });
  return user ? { user, home } : null;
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
    Object.assign(container, { now: undefined, gone: undefined, note: undefined });
    remember(who.dir, key, "asleep");
    await refresh(who);
  };
  clearTimeout(container.idle);
  const idle = Math.min(settingsOf(who).idle_seconds * 1_000, LONGEST_MS);
  container.stopsAt = Date.now() + idle;
  container.idle = setTimeout(() => { container.last = container.last.then(stop, stop); }, idle).unref();
}

/** Runs a script in the container of a bot. If it has to end before its time `stop` runs there, because the one that waits for it here can end alone. */
async function runThere(who, prepare, { input, seconds, maxChars, heard }) {
  const key = keyOf(who);
  const container = containerOf(who.dir, key);
  container.running++;
  clearTimeout(container.idle);
  let ended = false;
  let end;
  const over = heard ? who.signal?.stopped ?? who.signal : who.signal; // a turn goes on in its container while the gateway is closed
  try {
    const name = await up(who);
    const { script, stop, env = {} } = prepare(memoryOf(who.dir).containers[key]); // once it is up, because it can be another one
    const names = Object.keys(env);
    const wrong = names.find((one) => !NAME.test(one)); // they go in the script
    if (wrong !== undefined) throw new Fatal(`${JSON.stringify(wrong)} cannot be the name of a variable`);
    const { as } = container;
    const user = as ? ["-u", as.user] : [];
    end = async () => { for (; !ended; await Bun.sleep(STOP_MS)) await ask({ ...who, signal: undefined }, ["exec", ...user, name, "/bin/bash", "-c", stop], { seconds: SPARE_SECONDS }).catch(() => {}); }; // again, because it can be about to start
    over?.addEventListener("abort", end);
    if (over?.aborted) void end();
    const restore = names.map((each) => `export ${each}="$${OUTSIDE}${each}"; unset ${OUTSIDE}${each}; `).join("");
    // The values are not in the command, which anybody in the computer can read.
    const command = ["exec", ...(input === undefined ? [] : ["-i"]), ...user, ...names.flatMap((each) => ["-e", OUTSIDE + each]), name, "/bin/bash", "-c", (as ? `export HOME=${quote(as.home)}; ` : "") + restore + script];
    const began = Date.now();
    return { began, ...await ask({ ...who, signal: undefined }, command, { env: Object.fromEntries(Object.entries(env).map(([each, value]) => [OUTSIDE + each, value])), input, seconds: seconds && seconds + SPARE_SECONDS, maxChars, heard }) };
  } finally {
    ended = true;
    if (end) over?.removeEventListener("abort", end);
    container.running--;
    rest(who, key);
    await refresh(who); // so guri knows when it stops
  }
}

// ─── The paths ───────────────────────────────────────────────────────────────────────────────────

/** Whether nono ran in a container, of which the computer of a person is told by its gateway: `told` is when the one where it ran was made. */
const ranThere = (saved, told) => Boolean(saved?.nono || (told && (told === true || told === saved?.made)));

/** host/containers/run. `Program` in src/gateway.js says what it takes and returns. */
export async function run(program, who) {
  const { env, input, seconds, maxChars } = program;
  const script = (saved) => ({ ...scriptOf(program, undefined, ranThere(saved, program.ran)), env });
  const { code, began, ...ran } = await runThere(who, script, { input, seconds, maxChars });
  return ran.stopped ? ran : ranOf(ran, code, began, seconds);
}

/** host/containers/turn. Runs a program without a limit of time, and gives guri each line that it writes, with agent/heard. */
export async function turn({ command, listener, heard, ran: told }, who) {
  let sent = Promise.resolve();
  heard ??= (line) => { sent = sent.then(() => who.call("agent/heard", { listener, line })).catch(() => {}); }; // the program asks again what gets lost. A computer of a person brings its own `heard`
  const pid = `/tmp/guri-${crypto.randomUUID()}`;
  const script = `${WORKSPACE}; echo $$ > ${pid}; exec ${command.map(quote).join(" ")}`;
  const stop = `[ ! -e ${pid} ] || kill -TERM "$(cat ${pid})"`;
  // Where nono ran a turn does not go on without it, whatever fails.
  const ran = await runThere(who, (saved) => ({ script, stop, env: { GURI_NONO: ranThere(saved, told) ? "ran" : "" } }), { heard, seconds: undefined, maxChars: MAX_ERRORS });
  await sent;
  return ran;
}

/** host/containers/wake. It starts none: one that is on stays for longer, because its agent is asked something. */
export async function wake(_, who) {
  const key = keyOf(who);
  if (memoryOf(who.dir).containers[key]?.state !== "on") return;
  rest(who, key);
  await refresh(who);
}

/** host/containers/note: what a turn says of its container, which is shown while it is on, and whether nono runs in it, which is kept. */
export async function note({ text, ran }, who) {
  const key = keyOf(who);
  const container = containerOf(who.dir, key);
  const memory = memoryOf(who.dir);
  const saved = memory.containers[key];
  if (ran && saved && !saved.nono) save(who.dir, memory, key, { ...saved, nono: true });
  container.note = text || container.note; // a turn without nono can leave a program that runs, so it is said until the container stops
  if (container.now?.state === "on") await tell(who, container, "on", both(container.gone, container.note));
}

/** containers/reset. The ones that are on are stopped first, because nobody else does it once they are forgotten. */
export async function reset(_, who) {
  if (!existsSync(join(who.dir, "containers.json"))) return;
  const memory = memoryOf(who.dir);
  for (const [key, { state }] of Object.entries(memory.containers)) {
    if (state !== "on") continue;
    const { code, errors = "" } = await ask(who, ["stop", nameOf(who.dir, key)]);
    if (code !== 0 && !MISSING.test(errors)) throw new Error(`an environment did not stop: ${cut(errors.trim(), MAX_ERRORS)}`);
  }
  writeWhole(join(who.dir, "containers.json"), JSON.stringify({ ...memory, containers: {} }));
}

/** Turns off the containers of all the agents. */
export async function stopAll(who) {
  for (const key of Object.keys(memoryOf(who.dir).containers)) {
    const { code, errors = "" } = await ask(who, ["stop", nameOf(who.dir, key)]);
    if (code !== 0 && !MISSING.test(errors)) throw new Error(`an environment did not stop: ${cut(errors.trim(), MAX_ERRORS)}`);
    clearTimeout(containerOf(who.dir, key).idle);
    remember(who.dir, key, "asleep");
  }
}

/** host/containers/list. One that was on when the gateway closed has its idle time again, because nobody else stops it. */
export function list(_, who) {
  const saved = memoryOf(who.dir).containers;
  const inMemory = [...containers].filter(([name, { now }]) => now && name.startsWith(`${who.dir} `)).map(([name]) => name.slice(who.dir.length + 1));
  return [...new Set([...Object.keys(saved), ...inMemory])].map((key) => {
    const container = containerOf(who.dir, key);
    if (saved[key]?.state === "on" && !container.idle && !container.running) rest(who, key);
    const [bot, channel, person] = key.split("/");
    const doing = container.now ?? saved[key];
    const until = doing.state === "on" && !container.running ? Math.max(container.stopsAt ?? 0, Date.now()) + 1_000 : undefined; // after it stopped, which takes a moment
    return { bot, channel: Number(channel), person, ...doing, until, made: saved[key]?.made, warning: saved[key]?.root ? WARNING : undefined };
  });
}

const ANSWER_MS = 3_000; // that a program has to say that it runs
const KEPT_MS = 10_000; // what it said, so that a menu does not wait for it
const OPEN = { docker: "open Docker Desktop, or start its service", podman: "run `podman machine start`", container: "run `container system start`" };
/** @type {Map<string, { at: number, said: Promise<string | undefined> }>} */
const asked = new Map();

async function answers(program) {
  const name = basename(program);
  const proc = Bun.spawn([program, ...(name === "container" ? ["system", "status"] : ["info"])], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
  const timer = setTimeout(() => proc.kill(9), ANSWER_MS);
  const code = await proc.exited;
  clearTimeout(timer);
  return code === 0 ? undefined : `${name} is not running: ${OPEN[name] ?? "open it"}, and try again`;
}

/** Why `program` cannot have containers in this computer, with what to do, or nothing if it can. */
export async function lacks(program) {
  if (!Bun.which(program)) return `${program} is not installed: install Docker, Podman or the container of Apple, and name it in "program" if it is not docker`;
  if (!(Date.now() - asked.get(program)?.at < KEPT_MS)) asked.set(program, { at: Date.now(), said: answers(program) });
  return asked.get(program).said;
}

/** host/containers/missing */
export const missingHere = (_, who) => lacks(settingsOf(who).program);

/** host/containers/status. To run in a container that is on does not count as use of it. */
export async function status({ load }, who) {
  const { program, image, idle_seconds: idle } = settingsOf(who);
  const missing = await lacks(program);
  const places = [{ here: true, missing, facts: [`${program}, image ${image}`, `each one stops after ${Math.round(idle / 60)} min idle`], to: "plugins" }];
  if (!load || missing) return { places };
  const loads = await Promise.all(list(undefined, who).filter(({ state }) => state === "on").map(async ({ bot, channel, person }) => {
    const ran = await ask({ ...who, signal: undefined }, ["exec", nameOf(who.dir, `${bot}/${channel}/${person}`), "/bin/bash", "-c", `${CLEAN}\n${LOAD}`], { seconds: LOAD_MS / 1_000 }).catch(() => ({}));
    return { bot, channel, person, ...loadOf(ran.output) };
  }));
  return { places, loads };
}

const WAITS = [300, 900, 1_800, 3_600, 7_200]; // seconds, that a screen offers

/** GET /containers/settings, in the settings of the owner. */
export function settings(_, who) {
  const { program, image, idle_seconds: idle } = settingsOf(who);
  const field = (name, title, value, help) => ({ name, type: "write", kind: "line", title, value, help, change: { path: "PATCH /containers/settings", field: name } });
  return { options: [
    field("program", "Program", program, "The program that isolates the environments in the computer of the gateway: docker, podman or container"),
    field("image", "Image", image, "The image that the next environment of an agent is made from"),
    {
      name: "idle_seconds", type: "choice", title: "Waiting time of the environments", value: String(idle),
      choices: [...new Set([...WAITS, idle])].sort((a, b) => a - b).map((seconds) => ({ value: String(seconds), title: `${seconds / 60} minutes` })),
      help: "How long the environment of an agent stays on when nobody writes to it, before it stops",
      change: { path: "PATCH /containers/settings", field: "idle_seconds" },
    },
  ] };
}

export async function saveSettings({ program, image, idle_seconds: chosen }, who) {
  const seconds = Number(chosen);
  if (chosen !== undefined && seconds !== settingsOf(who).idle_seconds && !WAITS.includes(seconds)) throw new Fatal(`the waiting time can be ${WAITS.join(", ")} seconds`, 400);
  const values = Object.entries({ program, image, idle_seconds: chosen === undefined ? undefined : seconds }).filter(([, value]) => value !== undefined);
  // An empty one would be taken away, and without any the plugin is off.
  await who.call("config/save", { values: Object.fromEntries(values.map(([name, value]) => [name, value === "" ? SETTINGS[name] : value])) });
  return {};
}

/** What a bot has to know of its container, which is `where`. */
export function describe(where) {
  return [
    `Your commands run in a Linux container of your own, ${where}, only for this channel and the person who asks, in the folder workspace of your home: leave your files there. The files that you or others have in other channels are not in it, and nobody gets the ones of this one: what another agent needs to know has to be in what you write to it, and what others should have, in your answer. It starts with your first command and stops when you have been idle for a while: the programs that you left running end, /tmp is emptied and the rest of its disk stays. You are not root, so apt does not work: install what you need in your home.`,
    "guri itself runs outside of it, where you cannot reach: its code, its data and its settings are not here. Use your other tools for that.",
  ].join("\n\n");
}

/** host/containers/place */
export const place = (_, { bot, settings }) => ({ text: describe(`made from the image ${settingsOf({ settings }).image}`), commands: `in an environment of ${bot}` });

export { openComputer } from "./computer.js";
export { addCode, joinComputer, listFar, noteFar, options, peopleFar, personRemoved, placeFar, remove, reset as resetComputers, results, runFar, statusFar, stream, turnFar } from "./computers.js";
