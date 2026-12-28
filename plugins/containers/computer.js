/**
 * What `guri join <address>` does: it connects this computer to a gateway, and does what it says in a container for each agent. The gateway only
 * says the program and whose it is. The image, the program of containers and the rest are the ones of "join" in the config.json of this computer.
 *
 * When the connection is cut the jobs go on, and what they said is sent again until the gateway has it.
 */
import { mkdirSync, renameSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { Fatal, loadHere, readJson, writeWhole } from "guri";
import { list, run, stopAll, turn } from "./containers.js";
import { allow, programOf, ready } from "./programs.js";

const BEAT_MS = 15_000;
const SILENT_MS = 45_000; // a stream that says nothing for this long is dead: the gateway says something every 15 s
const REQUEST_MS = 60_000;
const MAX_CHARS = 2_000_000; // of what goes in one request, because the gateway takes 16 MB and a character can be 6 bytes
const MAX_WAIT_MS = 60_000;
const HERE = ["localhost", "127.0.0.1", "[::1]"];
const ENDING_MS = 10_000; // for the jobs to end before their containers are turned off

/** join/ui/open. @returns {Promise<() => void>} what closes it */
export async function openComputer({ url, unix, settings, plugins, openTerminal, print = console.log }) {
  const { protocol, hostname: name } = new URL(url);
  if (!unix && protocol !== "https:" && !HERE.includes(name)) throw new Error("the gateway needs an address with https, because what the agents do goes through it");
  const dir = join(dirname(plugins.own), "computer", new Bun.CryptoHasher("sha256").update(url).digest("hex").slice(0, 12)); // one for each gateway, because their channels have the same numbers
  mkdirSync(dir, { recursive: true });
  const program = await programOf({ dir, settings });
  if (program) allow({ dir, settings }, program); // who runs this said yes to it
  await ready({ dir, settings }, (doing) => print(`${doing[0].toUpperCase()}${doing.slice(1)}`));
  const saved = join(dir, "token.json");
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

  async function enter() {
    const terminal = openTerminal();
    const code = await terminal.ask("The code, from the computers of your settings in guri: ");
    terminal.close();
    const { token } = await (await ask("/computers", { code, name: hostname().replace(/\.local$/, "") })).json();
    writeWhole(saved, JSON.stringify({ token }), 0o600);
    return token;
  }
  const token = readJson(saved).token ?? await enter();

  const whoOf = ({ bot, channel, person, removed } = {}, signal) => ({ dir, settings, bot, channel, person, removed, signal, call: async () => void send() });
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
      for (const id of unknown) if (jobs.has(id)) jobs.get(id).muted = true; // of a gateway that closed: a turn goes on, and the next one finds it
      return events.length;
    })().catch(() => 0).then((left) => { // one that failed goes again with the next thing to say, with the next beat or when it connects
      sending = undefined;
      if (left) send();
    });
    return sending;
  }

  async function work({ job: id, isTurn, program, ...whose }) {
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
      say({ ran: await (isTurn ? turn({ command: program.command, ran: program.ran, heard: (line) => say({ line }) }, who) : run(program, who)) });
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
    print("Connected. Your agents can run in this computer while this is open.");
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

  async function stay() {
    for (let tries = 0; !closed.signal.aborted; tries++) {
      const began = Date.now();
      const error = await listen().then(() => new Error("the gateway closed the connection"), (failed) => failed);
      if (closed.signal.aborted) return;
      if (error.status === 401) {
        renameSync(saved, `${saved}.old`);
        for (const { stop } of jobs.values()) stop.abort(error);
        await Promise.race([Promise.allSettled(working), Bun.sleep(ENDING_MS)]);
        const left = await stopAll(whoOf()).then(() => "The environments of the agents here are turned off, with their files.", ({ message }) => `Turn off the environments of the agents here yourself: ${message}`);
        return print(`This computer was disconnected in the settings of guri. ${left} To add it again, run this with a new code.`);
      }
      if (Date.now() - began > MAX_WAIT_MS) tries = 0;
      const wait = Math.min(1_000 * 2 ** tries, MAX_WAIT_MS);
      print(`Not connected, trying again in ${wait / 1_000} s: ${error.message}`);
      await Bun.sleep(wait);
    }
  }

  machines(); // the ones that were on when this closed stop after their time
  const beat = setInterval(send, BEAT_MS);
  void stay().finally(() => clearInterval(beat));
  return () => {
    clearInterval(beat);
    closed.abort();
  };
}
