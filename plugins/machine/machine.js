/**
 * The computer of the gateway as a place for the agents: one Linux machine for all of them, which keeps this computer apart, and inside of it a
 * place for each agent, channel and person, with a user, a home and a network of its own. guest/ is what runs inside.
 */
import { existsSync, realpathSync, renameSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { Fatal, computerKey, computerOf } from "guri";
import { LINUX, answers, dial, keep } from "./linux.js";

const HOME = "/home/agent";
const MAX_ERRORS = 1_000;
const NAME = /^[A-Za-z_]\w*$/;
const OUTSIDE = "GURI_ENV_"; // the names of the variables until they are inside of nono: with the real ones they could change what runs it
const PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";
const TRIES = 3;
const LOOK_MS = 200;
const CLOSING_MS = 3_000;

/** By the key of each agent in a folder of data: how many of its programs run, and `doing` what is said of it. @type {Map<string, { dir: string, key: string, running: number, doing?: { state: string, at: number, text?: string } }>} */
const places = new Map();

export { LINUX };
export const lacks = () => LINUX.lacks();

/** host/machine/missing */
export const missing = () => lacks();

/** The name that the person gave to this computer. */
export function nameHere() {
  const said = process.platform === "darwin" && Bun.spawnSync(["/usr/sbin/scutil", "--get", "ComputerName"]).stdout.toString().trim();
  return said || hostname().replace(/\.local$/, "");
}

/** The names are of people, so with fewer characters one could be looked for with the id of another. */
export const idOf = (...parts) => new Bun.CryptoHasher("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 24);
const refresh = (who) => who.call("agent/machines/refresh").catch(() => {}); // it runs also if the screens cannot be told

function placeFor(who) {
  const key = computerKey(who);
  const name = `${who.dir} ${key}`;
  if (!places.has(name)) places.set(name, { dir: who.dir, key, running: 0 });
  return places.get(name);
}

/** Asks something to the machine that is open. It throws with `away` if nothing began, so it can be asked again. */
function ask(path, request, { stop, signal, heard } = {}) {
  return new Promise((done, fail) => {
    let began = false;
    const line = dial(path, (said) => {
      if (said.ready) {
        began = true;
        return line.say({ go: true });
      }
      if (said.error !== undefined) fail(new Error(said.error));
      else if (said.code !== undefined || said.stopped !== undefined) done(said);
      else return heard?.(said);
      line.close(); // the machine stays on while there is one
    }, () => {
      stop?.removeEventListener("abort", end);
      signal?.removeEventListener("abort", cut);
      fail(Object.assign(new Error(began ? "the machine of the agents stopped in the middle" : "the machine of the agents does not answer"), { away: !began }));
    });
    const end = () => line.say({ stop: true });
    const cut = () => line.close();
    line.say(request);
    stop?.addEventListener("abort", end);
    signal?.addEventListener("abort", cut);
    if (stop?.aborted) end();
    if (signal?.aborted) cut();
  });
}

async function say(who, place, state, text) {
  place.doing = { state, at: place.doing?.state === state ? place.doing.at : Date.now(), text };
  await refresh(who);
}

/** Fails when the gateway closes, which waits for its turns: the machine can take long to be made, and its next one goes on. */
async function untilClosing(who, over) {
  while (!over.aborted) {
    if ((await refresh(who))?.closing) throw Object.assign(new Error("guri was opening again. Try again"), { passing: true });
    await Bun.sleep(CLOSING_MS);
  }
}

async function open(who, place) {
  await say(who, place, "starting");
  const over = new AbortController();
  try {
    const opened = LINUX.open(who.dir, (text) => void say(who, place, "starting", text), await who.call("agent/programs"));
    await Promise.race([opened.finally(() => over.abort()), untilClosing(who, over.signal)]);
  } catch ({ message, passing }) {
    await say(who, place, "failed", message);
    throw new (passing ? Error : Fatal)(`nothing ran in ${nameHere()}: ${message}`);
  }
}

/** Does something of the place of an agent, and what is said of it ends with the last one. */
async function using(who, act) {
  const place = placeFor(who);
  place.running++;
  try { return await act(place); } finally {
    if (!--place.running) {
      if (place.doing?.state !== "failed") place.doing = undefined;
      await refresh(who);
    }
  }
}

/** The same as ask(), in a machine that is opened if it is not on. */
async function askOpen(who, place, request, more) {
  const path = LINUX.socketOf(who.dir);
  for (let tries = 1; ; tries++) {
    const found = await answers(path);
    if (found) keep(who.dir, found);
    else await open(who, place);
    if (place.doing?.state !== "on") await say(who, place, "on");
    more.signal?.throwIfAborted();
    try { return await ask(path, request, more); } catch (error) {
      if (!error.away || more.signal?.aborted || tries === TRIES) throw error; // it can have been closing
    }
  }
}

/** Runs a program for an agent. Its place closes, with all that it left there, when nothing else runs for it. One with a key has a place of its own: in the same one, what the agent left could read it. */
async function runInside(who, { env = {}, isKeyed, ...request }, more) {
  const why = lacks();
  if (why) throw new Fatal(`nothing ran in ${nameHere()}: ${why}`);
  const outside = Object.fromEntries(Object.entries(env).map(([name, value]) => [OUTSIDE + name, value]));
  return using(who, (place) => {
    const id = idOf(place.key, ...(isKeyed ? ["keyed"] : []));
    return askOpen(who, place, { id, ...request, env: { PATH, HOME, USER: `a${id}`, LANG: "C.UTF-8", GURI_NONO: "ran", ...outside } }, more);
  });
}

/** host/machine/made */
export const made = async (_, who) => LINUX.isMade(who.dir, await who.call("agent/programs"));

/** host/machine/wake. A turn that begins before its Linux is made does not wait for it, so it is made meanwhile. */
export async function wake(_, who) {
  if (!lacks() && !await made(_, who)) await using(who, (place) => open(who, place));
}

/** With an empty folder in the variables of `names`. */
const inEmpty = (names, words) => ["/bin/sh", "-c", `empty=$(mktemp -d) && cd "$empty" || exit 1; export ${names.map((name) => `${name}="$empty"`).join(" ")}; exec "$@"`, "sh", ...words];
const inHome = (words) => ["/bin/sh", "-c", 'mkdir -p "$HOME/workspace" && cd "$HOME/workspace" || exit 1; exec "$@"', "sh", ...words];

/** host/machine/run. Without `under` it is a program of guri itself, which writes the answers of a turn. */
export async function run({ command, env, input, seconds, maxChars = Infinity, home, under = [] }, who) {
  const names = Object.keys(env ?? {});
  const wrong = [...names, ...(home ?? [])].find((name) => !NAME.test(name)); // they go in the script
  if (wrong !== undefined) throw new Fatal(`${JSON.stringify(wrong)} cannot be the name of a variable`);
  const restore = names.map((name) => `export ${name}="$${OUTSIDE}${name}"; unset ${OUTSIDE}${name}; `).join("");
  const within = home ? (words) => inEmpty(home, words) : inHome;
  const words = under.length ? [...under, ...within(["/bin/bash", "-c", `${restore}exec "$@"`, "bash", ...command])] : command;
  const ran = { output: "", errors: "" };
  const heard = ({ out = "", err = "" }) => {
    ran.output = (ran.output + out).slice(-maxChars);
    ran.errors = (ran.errors + err).slice(-maxChars);
  };
  const ended = await runInside(who, { what: "run", command: words, env, input, seconds, isKeyed: Boolean(home) }, { heard, signal: who.signal });
  return { ...ran, ...ended };
}

/** host/machine/turn. It goes on while the gateway is closed, and the next one finds it. */
export async function turn({ command, listener }, who) {
  let [sent, rest, errors] = [Promise.resolve(), "", ""];
  const heard = ({ out = "", err = "" }) => {
    errors = (errors + err).slice(-MAX_ERRORS);
    const lines = (rest + out).split("\n");
    rest = lines.pop();
    for (const line of lines) sent = sent.then(() => who.call("agent/heard", { listener, line })).catch(() => {}); // the program asks again what gets lost
  };
  const { code } = await runInside(who, { what: "turn", command: inHome(command), waitSeconds: LINUX.waitSeconds }, { heard, stop: who.signal?.stopped ?? who.signal });
  await sent;
  return { code, errors };
}

/** host/machine/list */
export const list = (_, { dir }) => [...places.values()].filter((one) => one.dir === dir && one.doing).map(({ key, doing }) => ({ ...computerOf(key), ...doing }));

/** machine/reset. The channels of before are gone, and the copy has the disks with the files of their agents. */
export async function reset({ copy }, { dir }) {
  const folder = join(realpathSync(dir), "machine");
  if (!existsSync(folder)) return;
  const path = LINUX.socketOf(dir);
  await ask(path, { what: "off", now: true }).catch(() => {});
  while (await answers(path)) await Bun.sleep(LOOK_MS);
  renameSync(folder, join(copy, "machine"));
}

/** host/machine/status */
export const status = () => ({ places: [{ here: true, missing: lacks(), facts: ["one Linux machine for all the agents, with a place of its own for each one", "it is off when no agent works"] }] });

/** What an agent has to know of a computer, which is `where`. */
export const describe = (where) => `Your commands run in a Linux machine inside of ${where}, Debian on arm64, in ${HOME}/workspace: leave your files there. Your home is only for you, this channel and the person who asks. You have no sudo: install what you need in your home. Node, Python, git and compilers are there. You can open a server and try it in localhost, in the same command that opens it, and reach the internet by TCP, but not the other programs of that computer, its network or other agents, and what a command leaves running can be ended as soon as it ends.`;

/** host/machine/place */
export const place = () => ({ text: describe(`${nameHere()}, where guri is`), commands: `in the machine of the agents in ${nameHere()}, in a place of its own` });

export { openComputer } from "./computer.js";
export { addCode, calledFar, joinComputer, listFar, options, peopleFar, personRemoved, placeFar, remove, reset as resetComputers, results, runFar, statusFar, stream } from "./computers.js";
