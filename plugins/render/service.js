/** The free service of each person: how it is made, woken and asked for things. `render.json`, in the folder of the data, has the id, the address and the token of each one. */
import { join } from "node:path";
import { Fatal, RELEASE, readJson, writeWhole } from "guri";
import { IMAGE, START, create, find, remove } from "./api.js";

const SLEEPS_MS = 15 * 60_000; // after the last request that it got
const SPARE_MS = 60_000;
const NEW_MS = 600_000; // Render has to bring an image of 440 MB
const WAKE_MS = 300_000; // also what the first command of an agent takes to have nono
const HELLO_MS = 100_000;
const PING_MS = 5 * 60_000; // Render counts what comes in, and the answer of a long command does not
export const POLL_MS = 4_000;
const SUSPENDED = "Render stopped its free services, maybe because the 750 hours of the month ended. The owner can see why at https://dashboard.render.com/billing";

/** By the folder of the data and whose it is: `last` ends when nothing is opening it, and `until` is when it sleeps. @type {Map<string, { last: Promise<any>, until: number }>} */
const services = new Map();

const fileOf = (dir) => join(dir, "render.json");
/** @returns {{ services: Record<string, { name: string, token: string, version: string, id?: string, url?: string }> }} */
const memoryOf = (dir) => readJson(fileOf(dir), { services: {} });
const remember = (dir, all) => writeWhole(fileOf(dir), JSON.stringify({ services: all }), 0o600);
const save = (dir, whose, one) => remember(dir, { ...memoryOf(dir).services, [whose]: one });

/** By the folder of the data, "" once an agent was kept apart there since the gateway opened, or why none could be. */
export const apart = new Map();

/** Whose a service is. Who gets the name of a person who was removed is somebody else. */
const whoseOf = ({ holder, removed }) => [holder, removed].filter(Boolean).join("/");

export function serviceOf(who) {
  const name = `${who.dir} ${whoseOf(who)}`;
  if (!services.has(name)) services.set(name, { last: Promise.resolve(), until: 0 });
  return services.get(name);
}

export const sha256 = (text) => new Bun.CryptoHasher("sha256").update(text).digest("hex");

/** What goes into a service. With another version it is made again. */
async function contents(who) {
  const { code } = await who.call("agent/nono");
  const read = (name) => Bun.file(new URL(`service/${name}`, import.meta.url)).text();
  const files = { "main.js": await read("main.js"), "serve.js": await read("serve.js"), "nono.js": code, "nono.json": JSON.stringify(RELEASE) };
  return { files, version: sha256(JSON.stringify([IMAGE, START, files])) };
}

/** Asks something to a service. Nothing else is told its token. */
function request(who, { url, token }, method, path, ms, body) {
  serviceOf(who).until = Date.now() + SLEEPS_MS;
  return fetch(url + path, { method, redirect: "error", timeout: false, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body, signal: AbortSignal.any([AbortSignal.timeout(ms)]) }); // with the one of timeout() alone, Bun can leave the answer without an end
}

const hello = (who, saved, ms) => request(who, saved, "GET", "/hello", ms).then((response) => response.json()).then(({ guri }) => guri === true, () => false);

/** The service of a person, awake. @param {(state: "starting" | "waking") => Promise<any>} say */
async function open(who, say) {
  const [whose, one] = [whoseOf(who), serviceOf(who)];
  let saved = memoryOf(who.dir).services[whose];
  if (saved?.id && one.until > Date.now() + SPARE_MS) return saved;
  const { files, version } = await contents(who);
  let there = saved && await find(who, saved);
  if (there && saved.version !== version) {
    await remove(who, there);
    there = undefined;
  }
  if (there?.suspended) throw new Fatal(SUSPENDED);
  await say(there ? "waking" : "starting");
  const end = Date.now() + (there ? WAKE_MS : NEW_MS);
  if (!there) {
    // Its address is public, so its name says of whom it is to nobody. It is saved before, so the one of an answer that is lost is found.
    saved = { name: `guri-${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`, token: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url"), version };
    save(who.dir, whose, saved);
    there = await create(who, { name: saved.name, hash: sha256(`Bearer ${saved.token}`), files });
  }
  saved = { ...saved, id: there.id, url: there.url };
  save(who.dir, whose, saved);
  while (!await hello(who, saved, HELLO_MS)) {
    one.until = 0;
    who.signal?.throwIfAborted();
    if (Date.now() > end) throw new Error("Render took too long to open it. Try again, or look at its logs in the dashboard of Render");
    await Bun.sleep(POLL_MS);
  }
  return saved;
}

/** Runs a program in the service of a person, which is asked for something now and then while it runs, so it does not sleep. */
export async function runThere(who, program, say) {
  const one = serviceOf(who);
  const next = () => open(who, say);
  one.last = one.last.then(next, next); // two commands at once do not make two
  const saved = await one.last;
  who.signal?.throwIfAborted();

  const path = `/run/${crypto.randomUUID()}`;
  let ended = false;
  const ping = setInterval(() => void hello(who, saved, HELLO_MS), PING_MS);
  const stop = async () => { for (; !ended; await Bun.sleep(1_000)) await request(who, saved, "DELETE", path, HELLO_MS).catch(() => {}); }; // again, because it can be about to start
  who.signal?.addEventListener("abort", stop);
  try {
    const response = await request(who, saved, "POST", path, program.seconds * 1_000 + WAKE_MS, JSON.stringify(program));
    return await response.json();
  } catch {
    one.until = 0; // the next one looks at what happened to it
    throw Object.assign(new Error("Render cut the connection before the command ended. It may have been done: check it before you do it again"), { cut: true });
  } finally {
    ended = true;
    clearInterval(ping);
    who.signal?.removeEventListener("abort", stop);
  }
}

/** Forgets the services that `isGone` says, before Render is asked for anything, so none of them is used again. @returns {{ id?: string, name: string }[]} */
export function forget(dir, isGone) {
  const [gone, kept] = [[], []];
  for (const one of Object.entries(memoryOf(dir).services)) (isGone(one[0]) ? gone : kept).push(one);
  remember(dir, Object.fromEntries(kept));
  for (const [whose] of gone) services.delete(`${dir} ${whose}`);
  return gone.map(([, { id, name }]) => ({ id, name }));
}

/** render/clear. @returns {Promise<{ stayed: string[] }>} the names of the ones that Render did not delete */
export async function clear({ services: all }, who) {
  const stayed = await Promise.all(all.map(async (one) => {
    try {
      const there = one.id ? one : await find(who, one);
      if (there) await remove(who, there);
    } catch { return one.name; }
  }));
  return { stayed: stayed.filter(Boolean) };
}
