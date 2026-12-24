/**
 * One Linux machine of boat.dev for each agent, for its programs. It starts when somebody asks the agent something, and boat stops it
 * by itself after an hour. Its disk stays for the next time.
 *
 * Nothing here runs anything on the machine of the gateway: if boat fails, the bot gets the error.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Fatal, cut } from "guri";

/** What "boat" can change in config.json. */
const SETTINGS = { url: "https://boat.dev/api/v1", type: "small" };
const HOUR = 3_600; // seconds
const START_MS = 180_000;
const REQUEST_MS = 60_000;
const POLL_MS = 500;
const UP = ["ready", "idle", "running"];
const PASSING = ["machine_not_running", "sandbox_not_ready", "sandbox_stopping", "sandbox_resuming"]; // nothing was done, and it can be once the machine is there

/**
 * What this process knows of the machine of each agent, by the folder of the data and its name. `last` ends when nothing is starting
 * it, so two messages at once do not make two.
 * @type {Map<string, { last: Promise<any>, expired?: string }>}
 */
const machines = new Map();
const settingsOf = ({ settings }) => ({ ...SETTINGS, ...settings });

function machineOf({ dir, bot }) {
  const name = `${dir} ${bot}`;
  if (!machines.has(name)) machines.set(name, { last: Promise.resolve() });
  return machines.get(name);
}

/** What is saved in the folder of the data: the id of this guri, which tells its machines from the ones of others with the same key, and the id of the machine of each agent. */
function memoryOf(dir) {
  const path = join(dir, "boat.json");
  if (!existsSync(path)) writeFileSync(path, JSON.stringify({ guri: crypto.randomUUID(), machines: {} }));
  return JSON.parse(readFileSync(path, "utf8"));
}

function remember({ dir, bot }, id) {
  const memory = memoryOf(dir);
  if (memory.machines[bot] !== id) writeFileSync(join(dir, "boat.json"), JSON.stringify({ ...memory, machines: { ...memory.machines, [bot]: id } }));
}

// ─── The API ─────────────────────────────────────────────────────────────────────────────────────

/** @returns {Error} with `passing` if nothing was done and it can be sent again, after `wait` milliseconds */
function problem({ status, code, message, retryable, after }) {
  if (status === 401) return new Fatal("boat rejected the API key. Open the gateway again with --key to change it");
  const passing = Boolean(retryable) || status === 429 || PASSING.includes(code); // 429: too many machines, or too many starts for the plan
  const text = `boat: ${cut(String(message ?? "something I do not understand"), 300)} (${code ?? status})`;
  return Object.assign(new (passing || status >= 500 ? Error : Fatal)(text), { code, passing, wait: after ? after * 1_000 : undefined });
}

/** @returns {Promise<Response>} one that is not an error */
async function send(who, method, path, body, { headers = {}, ms = REQUEST_MS } = {}) {
  if (!who.key) throw new Fatal("the boat API key is missing. Open the gateway again with --key, or with it in BOAT_API_KEY");
  const response = await fetch(settingsOf(who).url + path, {
    method,
    redirect: "error", // the key is only for boat
    timeout: false, // Bun cuts at five minutes by default
    signal: AbortSignal.timeout(ms),
    headers: { authorization: `Bearer ${who.key}`, "content-type": "application/json", ...headers },
    body: body && JSON.stringify(body),
  }).catch((error) => { throw Object.assign(new Error(`boat does not answer: ${error.message}`), { lost: true }); });
  if (response.ok) return response;

  const { error = {} } = await response.json().catch(() => ({}));
  throw problem({ status: response.status, code: error.code, message: error.message, retryable: error.details?.retryable, after: Number(response.headers.get("retry-after")) });
}

const ask = async (...request) => (await send(...request)).json();

// ─── The machines ────────────────────────────────────────────────────────────────────────────────

/** The machine of an agent as boat has it, or nothing if there is none. */
async function find(who, machine) {
  const { machines: { [who.bot]: id }, guri } = memoryOf(who.dir);
  if (id) {
    try {
      return (await ask(who, "GET", `/sandboxes/${id}`)).sandbox;
    } catch (error) {
      if (error.code !== "not_found") throw error;
    }
  }
  const labels = Object.entries({ guri, agent: who.bot }); // the answer that had the id can have been lost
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
  let box;
  let state;
  let lost = 0;

  for (let resumes = 0, wait = POLL_MS; ; wait = POLL_MS) {
    try {
      box = await find(who, machine);
      state = box?.state;
      if (box && UP.includes(state)) {
        await send(who, "PATCH", `/sandboxes/${box.id}`, { ttlSeconds });
        return box.id;
      }
      if (!box) {
        const wanted = { name: `guri ${who.bot}`, type: settingsOf(who).type, labels: { guri: memoryOf(who.dir).guri, agent: who.bot }, ttlSeconds, noEnv: true, monitoring: false }; // nothing of the account goes in, and boat keeps no commands
        remember(who, (await ask(who, "POST", "/sandboxes", wanted, once)).sandbox.id);
      } else if (state === "archived" || state === "error") {
        if (++resumes > 3) throw new Fatal(`the machine of ${who.bot} does not start: ${box.error ?? state}`);
        await send(who, "POST", `/sandboxes/${box.id}/resume`, { ttlSeconds });
      } else if (state === "cancelled") {
        remember(who, undefined);
        throw new Fatal(`boat could not give ${who.bot} a machine: ${box.error ?? state}`);
      }
    } catch (error) {
      if (error.code === "snapshot_data_expired") { // it goes on with a new one
        machine.expired = box.id;
        remember(who, undefined);
      } else if (error.lost ? ++lost > 2 : !error.passing) throw error;
      else state = error.message;
      wait = error.wait ?? wait;
    }
    if (Date.now() + wait > end) throw new Error(`the machine of ${who.bot} did not start: ${state}${wait > POLL_MS ? `. It can be tried again in ${Math.ceil(wait / 1_000)} s` : ` after ${START_MS / 1_000} s`}`);
    await Bun.sleep(wait);
  }
}

/** The machine of an agent, ready to run something. */
function up(who) {
  const machine = machineOf(who);
  const next = () => start(who, machine, HOUR);
  machine.last = machine.last.then(next, next);
  return machine.last;
}

// ─── The paths ───────────────────────────────────────────────────────────────────────────────────

/** agent/wake */
export async function wake(_, who) {
  await up(who);
}

/** program/run */
export function run() {
  throw new Fatal("the machines of boat cannot run anything yet");
}
