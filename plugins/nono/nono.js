/**
 * The computer of the gateway as a place for the agents: each one has a folder for each channel and person, which is its home, and nono, with the
 * settings of src/nono.js, closes the rest. There is no way here to run a program of an agent without it.
 */
import { existsSync, lstatSync, mkdirSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { Fatal, RELEASE, computerKey, computerOf, getRelease, hasRelease, quote, runProgram } from "guri";
import { endAll, endLeft, endMark, isEnding, keeperOf, keyIn, markOf, marked } from "./left.js";

const MAX_ERRORS = 1_000;
const NAME = /^[A-Za-z_]\w*$/;
const OUTSIDE = "GURI_ENV_"; // the names of the variables until they are inside of nono: with the real ones they could change what runs it
const NOWHERE = "/var/empty"; // the home of what runs outside of nono: the one of the agent has settings that the agent writes
const GETTING = "getting what keeps each agent apart, only this once";
/** How long a turn goes on with no gateway. */
export const ALONE = { ms: 60_000 };

/** By the folder of each agent: how many of its programs run, `ending` while what they left is ended, `stopping` from when one was stopped until then, and `doing` what is said of it. @type {Map<string, { key: string, running: number, ending?: Promise<void>, stopping?: PromiseWithResolvers<void>, doing?: { state: string, at: number, text?: string } }>} */
const homes = new Map();
const watched = new Map(); // by the folder of the data, the program that ends what is left if this one is killed

const allOf = (dir) => join(realpathSync(dir), "agents-here");

/** Why no agent can run in this computer, or nothing if they can. */
export function lacks() {
  if (process.platform !== "darwin") return "it cannot run agents yet: for now only a computer with macOS can";
  if (process.getuid() === 0) return "guri runs as root here: run it as another user";
  if (!Bun.which("node")) return "it needs node: install it";
}

/** The name that the person gave to this computer. */
export function nameHere() {
  const said = process.platform === "darwin" && Bun.spawnSync(["/usr/sbin/scutil", "--get", "ComputerName"]).stdout.toString().trim();
  return said || hostname().replace(/\.local$/, "");
}

const nodes = new Map(); // by the PATH
/** The file of node. What `node` runs can be a script of a manager of versions, which looks for its settings in the home and in the folder where it is. */
function nodeHere() {
  const { PATH } = process.env;
  if (!nodes.has(PATH)) {
    const { stdout, success } = Bun.spawnSync(["node", "-p", "process.execPath"], { cwd: "/", stderr: "ignore" });
    if (!success) throw new Fatal(`nothing ran in ${nameHere()}: its node does not start`);
    nodes.set(PATH, realpathSync(stdout.toString().trim()));
  }
  return nodes.get(PATH);
}

function homeOf(home, key) {
  if (!homes.has(home)) homes.set(home, { key, running: 0 });
  return homes.get(home);
}

/** Ends what an agent left. What runs for it after waits for this. */
function endHere(home, dir, ended) {
  const one = homes.get(home);
  return one.ending ??= endAll(home, realpathSync(dir), ended).finally(() => { one.ending = undefined; });
}

function endOthers(left, dir) {
  for (const home of left) {
    if (homeOf(home, keyIn(home)).running) continue;
    endHere(home, dir).catch(({ message }) => console.error(`nono: ${message}`));
  }
}

/** Ends later what was left by a gateway that closed, if none of its turns goes on in this one. */
export function takeOver(dir) {
  const all = allOf(dir);
  if (watched.has(all) || lacks()) return;
  const id = crypto.randomUUID();
  watched.set(all, { id });
  if (!existsSync(all)) return;
  writeFileSync(keeperOf(all), id);
  if (!marked(all).length) return;
  watch(dir);
  endOthers(marked(all).filter(isEnding), dir);
  setTimeout(() => endOthers(marked(all), dir), ALONE.ms).unref();
}

function watch(dir) {
  const all = allOf(dir);
  takeOver(dir);
  const mine = watched.get(all);
  if (mine.program) return;
  writeFileSync(keeperOf(all), mine.id);
  // A binary of guri runs a script only with BUN_BE_BUN. Its own session keeps it out of a Ctrl+C.
  mine.program = Bun.spawn([process.execPath, join(import.meta.dir, "watch.js"), all, realpathSync(dir), mine.id, String(ALONE.ms)], { env: { BUN_BE_BUN: "1" }, stdin: "pipe", stdout: "ignore", stderr: "ignore", detached: true });
  mine.program.unref();
}

/** host/nono/missing, which is asked as soon as the gateway opens. */
export function missing(_, { dir }) {
  takeOver(dir);
  return lacks();
}

const refresh = (who) => who.call("agent/machines/refresh").catch(() => {}); // it runs also if the screens cannot be told

async function say(who, home, state, text) {
  homes.get(home).doing = { state, at: Date.now(), text };
  await refresh(who);
}

function folderOf(who) {
  const home = join(allOf(who.dir), new Bun.CryptoHasher("sha256").update(computerKey(who)).digest("hex").slice(0, 24));
  mkdirSync(home, { recursive: true, mode: 0o700 });
  if (!lstatSync(home).isDirectory() || realpathSync(home) !== home) throw new Fatal(`nothing ran in ${nameHere()}: the folder of the agent is not where it was`);
  homeOf(home, computerKey(who));
  return home;
}

async function get(who, home) {
  await say(who, home, "starting", GETTING);
  try { await getRelease(RELEASE); } catch ({ message, passing }) {
    await say(who, home, "failed", message);
    throw new (passing ? Error : Fatal)(`nothing ran in ${nameHere()}: ${message}`);
  }
}

/** Runs a program for an agent, and ends all that it left when nothing else runs for it. `stop` ends a turn. */
async function runHere(who, words, { env = {}, stop, ...more }) {
  const why = lacks();
  if (why) throw new Fatal(`nothing ran in ${nameHere()}: ${why}`);
  const home = folderOf(who);
  const one = homes.get(home);
  // One that is being stopped has no mark anymore, and what began now would end with it.
  while (one.ending || one.stopping) await (one.ending ?? one.stopping.promise);
  watch(who.dir);
  const over = () => {
    one.stopping ??= Promise.withResolvers();
    endMark(home);
  };
  if (!one.running++) writeFileSync(markOf(home), computerKey(who));
  const { PATH, LANG, USER } = process.env;
  try {
    if (!hasRelease(RELEASE)) await get(who, home);
    if (one.doing?.state !== "on") await say(who, home, "on");
    stop?.addEventListener("abort", over);
    if (stop?.aborted) over();
    // None of the variables of the gateway go in but these.
    const given = { PATH, LANG, USER, HOME: NOWHERE, GURI_HOME: home, GURI_NODE: nodeHere(), ...Object.fromEntries(Object.entries(env).map(([name, value]) => [OUTSIDE + name, value])), GURI_NONO: "ran", ...(stop && { GURI_WHILE: markOf(home) }) };
    // It starts outside of what the agent can write, where a link of it could take this. nono goes to its folder from inside.
    return await runProgram({ command: ["/bin/bash", "-c", `exec ${words.map(quote).join(" ")}`], env: given, ...more }, { folder: "/", secrets: Object.keys(process.env), signal: stop ? undefined : who.signal });
  } finally {
    stop?.removeEventListener("abort", over);
    if (!--one.running) {
      if (one.doing?.state === "on") one.doing = undefined;
      try { await endHere(home, who.dir, true); } finally {
        one.stopping?.resolve();
        one.stopping = undefined;
      }
      await refresh(who);
    }
  }
}

/** host/nono/run. Without `under` it is a program of guri itself, which writes the answers of a turn. */
export function run({ command, env, input, seconds, maxChars, home, under = [] }, who) {
  if (home) throw new Fatal("a program with a key of its own cannot run in this computer yet");
  const names = Object.keys(env ?? {});
  const wrong = names.find((name) => !NAME.test(name)); // they go in the script
  if (wrong !== undefined) throw new Fatal(`${JSON.stringify(wrong)} cannot be the name of a variable`);
  const restore = names.map((name) => `export ${name}="$${OUTSIDE}${name}"; unset ${OUTSIDE}${name}; `).join("");
  return runHere(who, [...under, "/bin/bash", "-c", `${restore}exec "$@"`, "bash", ...command], { env, input, seconds, maxChars });
}

/** host/nono/turn. It goes on while the gateway is closed, and the next one finds it. */
export async function turn({ command, listener }, who) {
  let sent = Promise.resolve();
  const heard = (line) => { sent = sent.then(() => who.call("agent/heard", { listener, line })).catch(() => {}); }; // the program asks again what gets lost
  const ran = await runHere(who, command, { heard, maxChars: MAX_ERRORS, stop: who.signal?.stopped ?? who.signal ?? new AbortController().signal });
  await sent;
  return ran;
}

/** host/nono/list. What a gateway that closed left is on, because its turn can go on. */
export function list(_, { dir }) {
  const all = allOf(dir);
  const keys = new Map(marked(all).map((home) => [home, keyIn(home)]));
  for (const [home, { key, doing }] of homes) if (doing?.state === "failed" && home.startsWith(all)) keys.set(home, key);
  return [...keys].map(([home, key]) => ({ ...computerOf(key), state: "on", ...homes.get(home)?.doing }));
}

/** nono/reset. The channels of before are gone, and the copy has the files of their agents. */
export async function reset({ copy }, { dir }) {
  const all = allOf(dir);
  if (!existsSync(all)) return;
  await endLeft(all, realpathSync(dir));
  renameSync(all, join(copy, "agents-here"));
}

/** host/nono/status */
export const status = () => ({ places: [{ here: true, missing: lacks(), facts: ["each agent only uses a folder of its own"] }] });

/** What an agent has to know of a computer, which is `where`. */
export const describe = (where) => `Your commands run in ${where}, a computer with macOS, in the folder workspace of your home, which is only for you, this channel and the person who asks: leave your files there, and temporary ones in $TMPDIR. You cannot read or write anything else of the computer, nor reach its other programs, nor listen in a port, and what you leave running is ended. Install what you need in your home.`;

/** host/nono/place */
export const place = () => ({ text: describe(`${nameHere()}, where guri is`), commands: `in ${nameHere()}, in a folder of its own` });

export { openComputer } from "./computer.js";
export { addCode, calledFar, joinComputer, listFar, options, peopleFar, personRemoved, placeFar, remove, reset as resetComputers, results, runFar, statusFar, stream } from "./computers.js";
