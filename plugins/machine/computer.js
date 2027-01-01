/**
 * What `guri join <address>` does: it connects this computer to a gateway, and runs the commands of its agents in a Linux machine, each one in its place. The gateway only
 * says the command and whose it is: this computer puts its own nono around all of them, because it does not trust the gateway either. So a whole turn,
 * whose program comes from the gateway and has to be outside of nono, does not run here.
 *
 * When the connection is cut the jobs go on, and what they said is sent again until the gateway has it.
 */
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { Fatal, loadHere, programsOf, readJson, underOf, writeWhole } from "guri";
import { askTools } from "./helper.js";
import { lacks, list, nameHere, run } from "./machine.js";

const BEAT_MS = 15_000;
const SILENT_MS = 45_000; // a stream that says nothing for this long is dead: the gateway says something every 15 s
const REQUEST_MS = 60_000;
const MAX_CHARS = 2_000_000; // of what goes in one request, because the gateway takes 16 MB and a character can be 6 bytes
const MAX_WAIT_MS = 60_000;
const HERE = ["localhost", "127.0.0.1", "[::1]"];
const LEAVE_MS = 5_000;
const ENDING_MS = 10_000; // for the jobs to end

/** One for each gateway, because their channels have the same numbers. */
export const folderOf = ({ url, plugins }) => join(dirname(plugins.own), "computer", new Bun.CryptoHasher("sha256").update(url).digest("hex").slice(0, 12));

/**
 * @param {object} how with `call`, which asks the gateway in the name of the person, it gets its code by itself, and with `isNew` it always does: the token that is here can be of somebody else. `ended` is told when the gateway disconnects it
 * @returns {Promise<(how?: { off?: boolean }) => Promise<void>>} what closes it. With `off` it leaves the gateway too
 */
export async function openComputer({ url, unix, plugins, openTerminal, print = console.log, call, isNew, ended = () => {} }) {
  const { protocol, hostname: name } = new URL(url);
  if (!unix && protocol !== "https:" && !HERE.includes(name)) throw new Error("the gateway needs an address with https, because what the agents do goes through it");
  const missing = lacks();
  if (missing) throw new Error(`this computer cannot be used: ${missing}`);
  if (process.platform === "darwin") await askTools(print); // now that the person is in front of it
  const under = underOf({ plugins });
  const dir = folderOf({ url, plugins });
  const saved = join(dir, call ? "window.json" : "token.json");
  const closed = new AbortController();
  const open = crypto.randomUUID();
  /** @type {Map<string, { stop: AbortController, n: number, muted?: boolean }>} */
  const jobs = new Map();
  const working = new Set();
  let events = []; // that the gateway does not have yet
  let sending;

  async function ask(path, input, signal = AbortSignal.timeout(REQUEST_MS)) {
    const response = await fetch(url + path, { unix, method: "POST", redirect: "error", headers: { "content-type": "application/json" }, body: JSON.stringify(input), signal: AbortSignal.any([signal, closed.signal]) }); // the token is only for this gateway
    if (response.ok) return response;
    const { error } = await response.json().catch(() => ({}));
    throw Object.assign(new Error(error ?? `the gateway answered ${response.status}`), { status: response.status });
  }

  async function askCode() {
    const terminal = openTerminal();
    const code = await terminal.ask("The code, from the computers of your settings in guri: ");
    terminal.close();
    return code;
  }

  async function enter() {
    const code = call ? (await call("POST /computers/codes")).code : await askCode();
    const { token } = await (await ask("/computers", { code, name: nameHere() })).json();
    mkdirSync(dir, { recursive: true });
    writeWhole(saved, JSON.stringify({ token }), 0o600);
    return token;
  }
  const token = (!isNew && readJson(saved).token) || await enter();

  const whoOf = ({ bot, channel, person, removed } = {}, signal) => ({ dir, bot, channel, person, removed, signal, call: async (path) => path === "agent/programs" ? programsOf({ plugins }) : void send() });
  const machines = () => list(undefined, whoOf());

  /** Sends what the gateway does not have, one request at a time. It is also what says that this computer is here. */
  function send() {
    sending ??= (async () => {
      await Bun.sleep(0); // so what is said at once goes together
      let size = 0;
      const last = events.findIndex((one, i) => (size += JSON.stringify(one).length) > MAX_CHARS && i);
      const now = events.slice(0, last < 0 ? undefined : last); // a copy, because more can be said while it goes
      const { unknown } = await (await ask("/computers/results", { token, events: now, machines: machines(), load: await loadHere() })).json();
      events = events.slice(now.length);
      for (const id of unknown) if (jobs.has(id)) jobs.get(id).muted = true; // of a gateway that closed
      return events.length;
    })().catch(() => 0).then((left) => { // one that failed goes again with the next thing to say, with the next beat or when it connects
      sending = undefined;
      if (left) send();
    });
    return sending;
  }

  async function work({ job: id, program, ...whose }) {
    if (jobs.has(id)) return;
    const job = { stop: new AbortController(), n: 0 };
    jobs.set(id, job);
    const say = (what) => {
      if (job.muted) return;
      const isLong = Buffer.byteLength(JSON.stringify(what)) > 4 * MAX_CHARS;
      events.push({ job: id, n: ++job.n, ...(isLong ? { error: { message: "it said more at once than the gateway takes", fatal: true } } : what) });
      send();
      if (!isLong) return;
      job.muted = true;
      job.stop.abort(new Error("it said too much"));
    };
    const who = whoOf(whose, job.stop.signal);
    try {
      say({ ran: await run({ ...program, under }, who) });
    } catch (error) {
      say({ error: { message: error.message, fatal: error instanceof Fatal } });
    }
    jobs.delete(id);
  }

  /** Listens to what the gateway wants until the connection is cut. */
  async function listen() {
    const silent = new AbortController();
    const waiting = new Set([...jobs.keys(), ...events.map(({ job }) => job)]);
    const response = await ask("/computers/stream", { token, open, jobs: [...waiting], machines: machines(), load: await loadHere() }, silent.signal);
    let timer;
    const heard = () => {
      clearTimeout(timer);
      timer = setTimeout(() => silent.abort(new Error("the gateway went silent")), SILENT_MS);
    };
    heard();
    print("Connected. Agents can run commands in this computer while this is open.");
    send();
    try {
      let rest = "";
      for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
        heard();
        const parts = (rest + chunk).split("\n\n");
        rest = parts.pop();
        for (const part of parts.filter((one) => one.startsWith("data: "))) {
          const order = JSON.parse(part.slice(6));
          if (order.load) send();
          else if (order.stop) jobs.get(order.stop)?.stop.abort(new Error("it was stopped"));
          else {
            const done = work(order).finally(() => working.delete(done));
            working.add(done);
          }
        }
      }
    } finally { clearTimeout(timer); }
  }

  async function endJobs(why) {
    for (const { stop } of jobs.values()) stop.abort(why);
    await Promise.race([Promise.allSettled(working), Bun.sleep(ENDING_MS)]);
  }

  async function stay() {
    for (let tries = 0; !closed.signal.aborted; tries++) {
      const began = Date.now();
      const error = await listen().then(() => new Error("the gateway closed the connection"), (failed) => failed);
      if (closed.signal.aborted) return;
      if (error.status === 401) {
        rmSync(saved, { force: true });
        await endJobs(error);
        print(`This computer was disconnected in the settings of guri. Nothing of the agents runs here now, and their files stay in ${dir}. To add it again, ${call ? "turn it on again" : "run this with a new code"}.`);
        return ended();
      }
      if (Date.now() - began > MAX_WAIT_MS) tries = 0;
      const wait = Math.min(1_000 * 2 ** tries, MAX_WAIT_MS);
      print(`Not connected, trying again in ${wait / 1_000} s: ${error.message}`);
      await Bun.sleep(wait);
    }
  }

  const beat = setInterval(send, BEAT_MS);
  void stay().finally(() => clearInterval(beat));
  return async ({ off } = {}) => {
    clearInterval(beat);
    closed.abort();
    if (off) {
      rmSync(saved, { force: true });
      await fetch(`${url}/computers`, { unix, method: "DELETE", redirect: "error", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }), signal: AbortSignal.timeout(LEAVE_MS) }).catch(() => {}); // a gateway that does not answer keeps it as away
    }
    await endJobs(new Error("this computer was closed"));
  };
}
