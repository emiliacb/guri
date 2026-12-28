/**
 * The computer of the gateway as a place for the agents: one Linux machine for all of them, which keeps this computer apart, and inside of it a
 * place for each agent, channel and person, with a user, a home and a network of its own. guest/ is what runs inside.
 */
import { existsSync, realpathSync, renameSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { Fatal, computerKey, computerOf } from "guri";
import { LINUX, answers, dial } from "./linux.js";

const HOME = "/home/agent";
const MAX_ERRORS = 1_000;
const NAME = /^[A-Za-z_]\w*$/;
const OUTSIDE = "GURI_ENV_"; // the names of the variables until they are inside of nono: with the real ones they could change what runs it
const PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";
const TRIES = 3;
const LOOK_MS = 200;

/** By the key of each agent in a folder of data: how many of its programs run, `ending` while its place closes, and `doing` what is said of it. @type {Map<string, { dir: string, key: string, running: number, ending?: Promise<any>, doing?: { state: string, at: number, text?: string } }>} */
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

const idOf = (key) => new Bun.CryptoHasher("sha256").update(key).digest("hex").slice(0, 12);
const refresh = (who) => who.call("agent/machines/refresh").catch(() => {}); // it runs also if the screens cannot be told

function placeFor(who) {
  const key = computerKey(who);
  const name = `${who.dir} ${key}`;
  if (!places.has(name)) places.set(name, { dir: who.dir, key, running: 0 });
  return places.get(name);
}

/** Asks something to the machine that is open. It throws with `away` if nobody answered there, so nothing began. */
function ask(path, request, { stop, signal, heard } = {}) {
  return new Promise((done, fail) => {
    let answered = false;
    const line = dial(path, (said) => {
      answered = true;
      if (said.error !== undefined) fail(new Error(said.error));
      else if (said.code !== undefined || said.stopped !== undefined) done(said);
      else return heard?.(said);
      line.close(); // the machine stays on while there is one
    }, () => {
      stop?.removeEventListener("abort", end);
      signal?.removeEventListener("abort", cut);
      fail(Object.assign(new Error(answered ? "the machine of the agents stopped in the middle" : "the machine of the agents does not answer"), { away: !answered }));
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

/** The same as ask(), in a machine that is opened if it is not on. */
async function askOpen(who, place, request, more) {
  const path = LINUX.socketOf(who.dir);
  for (let tries = 1; ; tries++) {
    if (!await answers(path)) {
      await say(who, place, "starting");
      try { await LINUX.open(who.dir, (text) => void say(who, place, "starting", text)); } catch ({ message, passing }) {
        await say(who, place, "failed", message);
        throw new (passing ? Error : Fatal)(`nothing ran in ${nameHere()}: ${message}`);
      }
    }
    if (place.doing?.state !== "on") await say(who, place, "on");
    more.signal?.throwIfAborted();
    try { return await ask(path, request, more); } catch (error) {
      if (!error.away || more.signal?.aborted || tries === TRIES) throw error; // it can have been closing
    }
  }
}

/** Runs a program for an agent, and closes its place, with all that it left there, when nothing else runs for it. */
async function runInside(who, { env = {}, ...request }, more) {
  const why = lacks();
  if (why) throw new Fatal(`nothing ran in ${nameHere()}: ${why}`);
  const place = placeFor(who);
  while (place.ending) await place.ending;
  place.running++;
  const id = idOf(place.key);
  const outside = Object.fromEntries(Object.entries(env).map(([name, value]) => [OUTSIDE + name, value]));
  try {
    return await askOpen(who, place, { id, ...request, env: { PATH, HOME, USER: `a${id}`, LANG: "C.UTF-8", GURI_NONO: "ran", ...outside } }, more);
  } finally {
    if (!--place.running) {
      if (place.doing?.state !== "failed") place.doing = undefined;
      place.ending = ask(LINUX.socketOf(who.dir), { id, what: "end" }).catch(() => {}); // with the machine gone there is nothing to close
      await place.ending;
      place.ending = undefined;
      await refresh(who);
    }
  }
}

const inHome = (words) => ["/bin/sh", "-c", 'mkdir -p "$HOME/workspace" && cd "$HOME/workspace" || exit 1; exec "$@"', "sh", ...words];

/** host/machine/run. Without `under` it is a program of guri itself, which writes the answers of a turn. */
export async function run({ command, env, input, seconds, maxChars = Infinity, home, under = [] }, who) {
  if (home) throw new Fatal("a program with a key of its own cannot run in this computer yet");
  const names = Object.keys(env ?? {});
  const wrong = names.find((name) => !NAME.test(name)); // they go in the script
  if (wrong !== undefined) throw new Fatal(`${JSON.stringify(wrong)} cannot be the name of a variable`);
  const restore = names.map((name) => `export ${name}="$${OUTSIDE}${name}"; unset ${OUTSIDE}${name}; `).join("");
  const words = under.length ? [...under, ...inHome(["/bin/bash", "-c", `${restore}exec "$@"`, "bash", ...command])] : command;
  const ran = { output: "", errors: "" };
  const heard = ({ out = "", err = "" }) => {
    ran.output = (ran.output + out).slice(-maxChars);
    ran.errors = (ran.errors + err).slice(-maxChars);
  };
  const ended = await runInside(who, { what: "run", command: words, env, input, seconds }, { heard, signal: who.signal });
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
  const { code } = await runInside(who, { what: "turn", command: inHome(command) }, { heard, stop: who.signal?.stopped ?? who.signal });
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
  await ask(path, { what: "off" }).catch(() => {});
  while (await answers(path)) await Bun.sleep(LOOK_MS);
  renameSync(folder, join(copy, "machine"));
}

/** host/machine/status */
export const status = () => ({ places: [{ here: true, missing: lacks(), facts: ["one Linux machine for all the agents, with a place of its own for each one", "it is off when no agent works"] }] });

/** What an agent has to know of a computer, which is `where`. */
export const describe = (where) => `Your commands run in a Linux machine inside of ${where}, Debian on arm64, in ${HOME}/workspace: leave your files there. Your home is only for you, this channel and the person who asks. You have no sudo: install what you need in your home. Node, Python, git and compilers are there. You can open a server and try it in localhost, and reach the internet by TCP, but not the other programs of that computer, its network or other agents, and what you leave running is ended.`;

/** host/machine/place */
export const place = () => ({ text: describe(`${nameHere()}, where guri is`), commands: `in the machine of the agents in ${nameHere()}, in a place of its own` });

export { openComputer } from "./computer.js";
export { addCode, calledFar, joinComputer, listFar, options, peopleFar, personRemoved, placeFar, remove, reset as resetComputers, results, runFar, statusFar, stream } from "./computers.js";
