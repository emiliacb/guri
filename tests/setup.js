/** A guri with its data in a temporary folder, and a provider that says what each test wants. It never uses a real account, key or port. */
import { existsSync, mkdirSync, readFileSync, writeFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { newFolder } from "./folders.js";
import { setFavorite } from "../src/arranging.js";
import { createJoin } from "../src/client.js";
import { Guri } from "../src/guri.js";
import { lasted } from "../src/jobs.js";
import { runProgram } from "./programs.js";
import { isFixed, servePlugins } from "../src/programs.js";
import { SOCKET, serve } from "../src/server.js";

export const ROOT = join(import.meta.dir, "..");
/** What a draft of wui has at least: its program, with what it imports. */
export const LEAST_OF_WUI = ["address.js", "notice.js", "plugin.json", "push.js", "wui.js"];
const PORTS = 50; // that a process takes at once
let port = 0;
const listenIn = (one) => { try { return Bun.listen({ hostname: "127.0.0.1", port: one, socket: { data() {} } }); } catch {} }; // nothing if somebody has it
/** A port that nothing else uses, not even another run: who listens in the first one of some has all of them, but for what a run that was killed left open. */
export function newPort() {
  for (let i = process.pid; ; i++) {
    for (; port % PORTS; port++) {
      const found = listenIn(port);
      found?.stop(true);
      if (found) return port++;
    }
    if (i - process.pid === 500) throw new Error("no port is free");
    const first = 20_000 + (i % 500) * PORTS;
    const mine = listenIn(first);
    mine?.unref();
    port = mine ? first + 1 : 0;
  }
}
export const PASSWORD = "secret";

/** What the bots were asked, and what they answer next: a text, or calls like [["bash", { command: "ls" }]]. The ones in `at` are of a channel, by its path. Without more answers they say "ok". */
export const provider = { requests: [], answers: [], at: {} };
let calls = 0;
const closed = new WeakSet();
const held = []; // the channel of each request that the test has not answered yet
const guris = new Map(); // the last one of each folder

globalThis.answerForTests = async (request, { signal, channel, dir }) => {
  const guri = guris.get(dir);
  if (closed.has(guri) && !signal?.aborted) return new Promise(() => {}); // a turn that was left in a test that is over: it would take the answers of the next one
  provider.signal = signal;
  provider.requests.push(structuredClone(request));
  let next = provider.at[guri.channelPath(channel)]?.shift() ?? provider.answers.shift() ?? "ok";
  if (next.then) {
    const one = { guri, channel };
    const answered = () => { const at = held.indexOf(one); if (at >= 0) held.splice(at, 1); };
    held.push(one);
    signal?.addEventListener("abort", answered);
    next = await Promise.resolve(next).finally(answered);
  }
  if (next instanceof Error) throw next;
  if (next.content) return next; // as a plugin gives it
  if (typeof next === "string") return { content: [{ type: "text", text: next }], stop: "end_turn" };
  return { content: next.map(([name, input]) => ({ type: "tool_use", id: `call_${++calls}`, name, input })), stop: "tool_use" };
};

export function addPlugin(dir, name, code, manifest) {
  mkdirSync(join(dir, "plugins", name), { recursive: true });
  writeFileSync(join(dir, "plugins", name, `${name}.js`), code);
  writeFileSync(join(dir, "plugins", name, "plugin.json"), JSON.stringify(manifest));
}

/** Puts in a guri that is open a plugin that replaces, with a function that throws, every path of the core that one can, and four that it cannot and the way out needs. @returns the paths that it did replace */
export function addWorst(guri) {
  const replaced = Object.keys(guri.core).filter((path) => !isFixed(guri, path));
  const paths = [...replaced, "POST /sessions", "GET /settings", "GET /messages", "DELETE /plugins/:name"];
  addPlugin(guri.dir, "worst", "export const no = () => { throw new Error('the worst'); };", Object.fromEntries(paths.map((path) => [path, { function: "no", help: "says no" }])));
  guri.readPaths();
  return replaced;
}

/** A folder where the plugin claude is replaced, as anybody can do. */
export function createData() {
  const dir = newFolder();
  addPlugin(dir, "claude", "export const answer = (request, who) => globalThis.answerForTests(request, who); export const readAccount = ({ text }) => { if (!text.startsWith('token-')) throw new Error('that is not a token'); return text.trim(); };", {
    "provider/claude/ask": { function: "answer", help: "answers", models: ["sonnet"], secrets: ["SECRET_FOR_TESTS"] },
    "provider/mine/ask": { function: "answer", help: "answers", models: ["mine"] },
    "provider/mine/account": { function: "readAccount", help: "reads the token", title: "Mine", command: "get a token" },
  });
  return dir;
}

/** For a gateway in a process of its own, which has the plugins as they are: in a Mac a turn would download the machine of the agents and make it. */
export function turnOffMachine(dir) {
  const path = join(dir, "config.json");
  const config = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  writeFileSync(path, JSON.stringify({ ...config, plugins: { ...config.plugins, machine: { enabled: false } } }));
}

/** A plugin with views: one with notes, one that is empty and one that fails. `asked` says who asked for each one, and `done` what the actions did. */
export const views = { asked: [], done: [] };
globalThis.viewsForTests = views;

export function addViews(guri) {
  Object.assign(views, { asked: [], done: [] });
  const facts = (name, view) => ({ function: name, by: "member", help: "it is for the tests", view });
  addPlugin(guri.dir, "notes", `
    const { asked, done } = globalThis.viewsForTests ?? {};
    const notes = [
      { id: "milk", title: "milk\\n<b>now</b>\\x1b[2J", text: "two liters of it", status: "doing", inside: [{ id: 1, title: "the brand" }], actions: [
        { title: "taste", path: "POST /notes/do", input: { what: "taste" } }, { title: "throw away", key: "x", path: "POST /notes/do", input: { what: "throw" }, confirm: "Is it\\x1b[2J over?" }, { title: "fail", path: "POST /notes/gone" }] },
      { id: "sales", title: "go to sales", status: "errands", actions: [{ title: "go", path: "GET /channels/:channel", input: { channel: "sales" } }] },
    ];
    export const list = (_, { person }) => { asked.push(person); return { title: "Notes " + asked.length, rows: notes }; };
    export const act = ({ what }, { person }) => { done.push(person + " " + what); };
    export const none = () => ({ rows: [] });
    export const broken = () => { throw new Error("no notes\\x1b[2J today"); };`, {
    "GET /notes": facts("list", "Notes"),
    "GET /notes/none": facts("none", "Empty"),
    "GET /notes/broken": facts("broken", "A title that does not fit in any sidebar"),
    "POST /notes/do": facts("act"),
  });
  guri.readPaths();
  guri.onChange();
}

/** What an agent writes to open a chat with another one, or with guri. */
export const chatWith = ({ agent = "guri", name, ...more }) => ["call", { path: "POST /channels", input: JSON.stringify({ channel: `@${agent}${name ? `/${name}` : ""}`, ...more }) }];

/** Channels that are chats, with a goal as all of them have, as plain data: `chats` has the `progress` of each one by its path, and `answers` what the person answered or archived. */
export function addChats(guri, chats) {
  const { channelRows } = guri;
  guri.channelRows = () => channelRows().map((row) => chats[row.path] ? { ...row, goal: row.goal || "it is done" } : row);
  const { rowOf } = guri.chats;
  guri.chats.rowOf = (id) => {
    const chat = chats[guri.channelPath(id)];
    return chat ? { waits: [], from: null, column: { working: "in progress", done: "done", archived: undefined, needs: "blocked", todo: "to do", waiting: "blocked", stopped: "blocked" }[chat.state], ...chat } : rowOf(id);
  };
  const answers = globalThis.answersForTests = [];
  addPlugin(guri.dir, "chats", "export const answer = ({ id, answers }) => { globalThis.answersForTests.push({ id, answers }); return { id }; }; export const archive = ({ channel }) => { globalThis.answersForTests.push({ channel: Number(channel) }); return {}; };", {
    "POST /channels/:channel/answers": { function: "answer", by: "member", help: "for the tests" },
    "POST /channels/:channel/archive": { function: "archive", by: "member", help: "for the tests" },
  });
  guri.readPaths();
  return answers;
}

/** The time of the routines comes: what the plugin does each time that it stops waiting. */
export const attendRoutines = (guri) => guri.programs.ask({ ...guri.paths.get("service/routines/open"), function: "attend" }, {}, {}, { dir: guri.dir });
/** A routine of emilia, far from now unless `first` says it. */
export const addRoutine = (guri, input) => guri.call("POST /routines", { first: "2099-01-01T09:00", every: "1d", text: "check the mail", ...input }, { person: "emilia" });

const hash = await Bun.password.hash(PASSWORD, { algorithm: "bcrypt", cost: 4 });

/** A place where the commands really run, in the folder of the data, for the tests that need no other one. */
const nearIn = (dir) => ({
  "host/near/run": { title: "Near computer", help: "for the tests", run: (program, { signal }) => runProgram(program, { signal, folder: join(dir, "workspace"), secrets: ["SECRET_FOR_TESTS"] }) },
  "host/near/place": { help: "for the tests", run: () => ({ text: "Your commands run near.", commands: "near" }) },
});
const { readPaths } = Guri.prototype;
Guri.prototype.readPaths = function () {
  readPaths.call(this);
  if (!this.config.plugins?.machine) for (const path of this.paths.keys()) if (path.startsWith("host/machine/")) this.paths.delete(path); // it is on by itself in a Mac, and it runs things
  for (const [path, one] of Object.entries(nearIn(this.dir))) this.paths.set(path, { ...one, path }); // after the ones of the plugins, which Auto takes first
};

/** Its plugins are asked by HTTP, but in this process, so they reach answerForTests. */
export function openGuri(dir, key) {
  const guri = new Guri(dir, key);
  guris.set(dir, guri);
  let program;
  guri.programs.open = async () => program ??= servePlugins(join(dir, `${newPort()}.sock`));
  // A program of its own would read the files again.
  guri.programs.forget = (name) => {
    for (const path of Object.keys(require.cache)) if (path.includes(`/plugins/${name}/`) && path.startsWith(realpathSync(dir))) delete require.cache[path];
  };
  return guri;
}

/** With emilia, who is the owner, and ana, both in #terminal. */
export function createGuri(dir = createData(), key) {
  Object.assign(provider, { requests: [], answers: [], at: {} });
  const guri = openGuri(dir, key);
  Object.assign(guri, { hasKeychain: true, keepKey: async () => true });
  guri.channelId("terminal");
  for (const name of ["emilia", "ana"]) {
    if (!guri.agent(name)) guri.saveAgent({ name, model: null, password: hash });
    guri.join("terminal", name);
  }
  return guri;
}

export function close(guri) {
  closed.add(guri);
  guri.stopped = true;
  guri.db.close();
  guri.lock.close();
}

/** Opens the file and the port that the screens use: `guri.url` is the address of the port, and `guri.close()` ends both. */
export function createGateway(dir, port = newPort(), key) {
  const guri = createGuri(dir, key);
  guri.saveConfig(guri.config = { ...guri.config, server: { ...guri.config.server, listen: `127.0.0.1:${port}` } });
  guri.close = serve(guri);
  return guri;
}

/**
 * The gateway as a script uses it, with nothing of ui.js: `ask("PATCH /channels/3", { goal })` returns what it answers, or throws the
 * error with its `status`. `events` is what its stream brought since `listen()`, with each row whole, and `came` the same as it was sent.
 * @param {Guri | string} to a guri, by its file, or the address of a port
 */
export function client(to, token) {
  const [base, unix] = typeof to === "string" ? [to] : ["http://guri", join(to.dir, SOCKET)];
  const me = { token, events: [], came: [], of: (event) => me.events.filter((one) => one.event === event).map(({ data }) => data) };

  me.raw = (route, body, headers = {}) => {
    const [method, path] = route.split(" ");
    return fetch(base + path, { unix, method, headers: { ...(me.token && { authorization: `Bearer ${me.token}` }), ...headers }, body: body === undefined || typeof body === "string" ? body : JSON.stringify(body) });
  };
  me.status = async (...request) => (await me.raw(...request)).status;
  me.ask = async (...request) => {
    const response = await me.raw(...request);
    const output = await response.json();
    if (!response.ok) throw Object.assign(new Error(output.error), { status: response.status });
    return output;
  };
  me.login = async (name, password = PASSWORD) => {
    me.token = (await me.ask("POST /sessions", { name, password, device: "a test" })).token;
    return me;
  };
  /** @param {number | string} [after] the id of the last message that it had, maybe with its `at`, as a screen that comes back says it */
  me.listen = async (after) => {
    const stop = new AbortController();
    const response = await fetch(`${base}/events`, { unix, signal: stop.signal, headers: { authorization: `Bearer ${me.token}`, ...(after !== undefined && { "last-event-id": String(after) }) } });
    if (!response.ok) throw Object.assign(new Error((await response.json()).error), { status: response.status });
    const join = createJoin();
    me.ended = (async () => {
      let pending = "";
      try {
        for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
          const parts = (pending + chunk).split("\n\n");
          pending = parts.pop();
          for (const part of parts) {
            const { event, data, id } = Object.fromEntries(part.split("\n").filter((line) => !line.startsWith(":")).map((line) => [line.slice(0, line.indexOf(":")), line.slice(line.indexOf(":") + 2)]));
            if (!event) continue;
            const came = JSON.parse(data);
            me.came.push({ event, data: came });
            me.events.push({ event, data: join(event, came), id: id && Number(id) });
          }
        }
      } catch {} // it was stopped
    })();
    me.stop = () => stop.abort();
    return me;
  };
  return me;
}

export async function settle(guri) {
  for (let i = 0; i < 40; i++) {
    await Promise.all(guri.jobs.values());
    await Bun.sleep(1);
  }
}

const over = new WeakSet(); // the jobs that ended
const watched = new WeakSet();

/** Waits until nothing goes on, but what waits for an answer that the test holds. It does not count time: a slow computer only makes it wait more. */
export async function rest(guri) {
  for (let quiet = 0; quiet < 2;) {
    await Bun.sleep(1); // what an answer or a request starts is there after this
    const free = held.filter((one) => one.guri === guri);
    const busy = [...guri.jobs].filter(([key, job]) => {
      if (!watched.has(job)) {
        watched.add(job);
        const end = () => over.add(job);
        job.then(end, end);
      }
      if (over.has(job)) return false;
      const at = free.findIndex(({ channel }) => channel === guri.states.get(key)?.channel);
      return at < 0 || !free.splice(at, 1);
    });
    quiet = busy.length ? 0 : quiet + 1;
  }
}

/** Writes in a channel and waits for the bots. @returns {Promise<string>} the last message there */
export async function say(guri, text, channel = "terminal", author = "emilia") {
  const id = guri.enter(channel, author);
  guri.send(text, { channel: id, author });
  await settle(guri);
  return guri.find("c.id = ? AND m.content ->> '$.text' IS NOT NULL", id).at(-1).content.text;
}

/** What a path answers to a person who asks for it from a channel, as a text. */
export async function ask(guri, path, input = {}, channel = "terminal", person = "emilia") {
  try {
    const answer = await guri.call(path, input, { person, channel: guri.enter(channel, person) });
    return typeof answer === "string" ? answer : answer?.text ?? JSON.stringify(answer);
  } catch (error) { return `Error: ${error.message}`; }
}

/** What the settings give to who asks for a code. @returns {Promise<string>} the code, to send it from the service */
export async function codeFor(guri, bridge, channel = "guri/emilia", person = "emilia") {
  return (await guri.call("POST /links", { bridge, channel }, { person })).code;
}

/** What the provider got in its last request. */
/** Puts a view below the lists of the left sidebar, where what it has is seen. */
export const listView = (guri, path = "GET /wiki") => guri.call("PATCH /sidebars", { part: path, side: "left", before: null }, { person: "emilia" });
/** Puts a channel, or a row of a view, in the favorites, or takes it out. */
export const putFavorite = (guri, favorite, isOne = true) => setFavorite(guri, "emilia", favorite, isOne);
export const lastRead = () => JSON.stringify(provider.requests.at(-1).messages);

/** Waits until what is drawn has the time since a moment, which a busy computer draws some seconds late. */
export const showsSince = (since, shown) => until(async () => { const text = await shown(); return [0, 1, 2, 3].some((late) => text?.includes(lasted(Date.now() - since - late * 1_000))); }, "the time");

/** @returns {Promise<any>} what check returns, when it is not false anymore */
export async function until(check, what = String(check), ms = 10_000) {
  for (const end = performance.now() + ms; performance.now() < end; await Bun.sleep(20)) {
    const found = await check();
    if (found) return found;
  }
  throw new Error(`it did not happen: ${typeof what === "function" ? what() : what}`);
}
