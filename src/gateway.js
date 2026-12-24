/**
 * What connects the bots with the outside: the screens, through a WebSocket in a file that only the user who started it can
 * open, and the plugins that answer for the bots and that draw the UIs.
 *
 * A screen sends { id, path, input } and gets { id, output } or { id, error }. The events come on their own, as
 * { event, data }: `view/changed`, `channel/move`, `notice/show` and `session/quit`. connect() in ui.js is the other end.
 */
import { Database } from "bun:sqlite";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { WORKING } from "./db.js";
import { BOT, Fatal, Guri, callsOf, cut, decide, label } from "./guri.js";
import { Plugins } from "./plugins.js";
import { connect, connectUi } from "./ui.js";

const SOCKET = "guri.sock"; // in the folder of the data
const LOGIN_TRIES = 3; // in one connection
const MAX_BYTES = 64 * 1024 * 1024; // of a view, or of what waits for a slow screen
const SCREEN_MESSAGES = 500; // how many the screen shows
const RELOAD_MS = 300; // without more changes in the code of the screens
const CHECK_MS = 5_000;
const RETRIES = 20; // half a second each, while the gateway opens again
const IMAGE_MARK = /\[image ([0-9a-f]{16}\.jpg)\]/g; // how the text of a message names an image of the images folder
const IMAGE_SIDE = 1568; // pixels, larger ones are reduced

/** @typedef {(label: string, secret?: boolean) => Promise<string>} Ask */
/** @typedef {{ ask: Ask, close: () => void }} Terminal `ask` ends the process when there is nothing left to read */

// ─── The plugins ──────────────────────────────────────────────────────────────────────────────────

/** A text and the images of the folder that it names, as blocks. */
function withImages(text, folder) {
  const paths = [...new Set([...text.matchAll(IMAGE_MARK)].map((match) => join(folder, match[1])))].filter(existsSync);
  const images = paths.map((path) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: readFileSync(path).toString("base64") } }));
  return images.length ? [{ type: "text", text }, ...images] : text;
}

/**
 * One turn as the messages that a plugin gets.
 * @param {Seen[]} rows
 * @param {boolean} finished then it goes without thinking, which is only valid in the turn that produced it
 * @param {string} images the folder
 * @returns {ChatMessage[]}
 */
export function toChat(rows, finished, images) {
  return rows.flatMap((row) => {
    const { text, blocks, system } = row.content;
    if (!row.own || (text && system)) return { role: "user", content: withImages(label(row), images) };
    if (text) return { role: "assistant", content: text };
    if (!blocks) return [];
    const kept = blocks.filter(({ type }) => !finished || type === "text" || type === "tool_use");
    const results = callsOf(row, rows).map(({ call, row: { content } }) => ({ type: "tool_result", tool_use_id: call.id, content: content.result, is_error: content.failed ?? false }));
    return [{ role: "assistant", content: kept }, { role: "user", content: results }];
  });
}

/**
 * Gets ready the plugins that answer for the bots. One can export the `key` it needs, and an `agent` to add the first time.
 * @param {Guri} guri
 * @param {Ask} ask
 * @param {boolean} changeKey
 */
async function openPlugins(guri, ask, changeKey) {
  for (const plugin of new Set(guri.models.map((model) => model.plugin))) {
    const { key, agent } = await guri.plugins.load(plugin);
    if (key) guri.keys[plugin] = await findKey(key, ask, changeKey);
    if (!agent || guri.agent(agent.name) || guri.exists(agent.name)) continue;

    const bots = [...guri.setting("bots", "/"), agent.name];
    guri.saveAgent({ name: agent.name, model: agent.model, password: null });
    guri.sql("UPDATE agents SET color = ? WHERE name = ?", agent.color, agent.name);
    guri.config.channels["/"] = { ...guri.config.channels["/"], bots };
    guri.saveConfig(guri.config);
  }
}

/**
 * Runs a command of a bot.
 * @param {string} command
 * @param {string} folder where it starts
 * @param {number} seconds
 * @param {number} maxChars
 * @param {string[]} secrets the environment variables that it must not get
 * @returns {Promise<string>}
 */
export async function bash(command, folder, seconds, maxChars, secrets = []) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !secrets.includes(name)));
  let output = "";

  mkdirSync(folder, { recursive: true });
  const proc = Bun.spawn(["/bin/bash", "-c", `exec 2>&1\n${command}`], { cwd: folder, env, stdin: "ignore", stdout: "pipe", detached: true });
  const kill = () => {
    try { process.kill(-proc.pid, "SIGKILL"); } catch {} // the minus sign includes its children, and they can have ended
  };
  const read = async () => {
    for await (const chunk of proc.stdout.pipeThrough(new TextDecoderStream())) output = (output + chunk).slice(-maxChars);
    return await proc.exited ? `[ended with code ${await proc.exited}]` : "";
  };

  process.once("exit", kill);
  const ending = await Promise.race([read(), Bun.sleep(seconds * 1_000)]);
  if (ending === undefined) kill();
  process.off("exit", kill);

  if (output.length === maxChars) output = `[long output: this is only the end]\n${output}`;
  return [output.trimEnd(), ending ?? `[stopped after ${seconds} s]`].filter(Boolean).join("\n") || "(no output)";
}

// ─── The screens ─────────────────────────────────────────────────────────────────────────────────

/**
 * The channels a person is in and their private conversations, with one for each bot even if it is empty, in their order.
 * @returns {{ id: number, path: string, last?: Message }[]} with what each one has, and the last message that has text
 */
function placesOf(guri, person) {
  for (const { name, model } of guri.agents()) if (model) guri.channelId(guri.pathOf(`@${name}`, person));
  const last = "c.id = ? AND m.id = (SELECT max(id) FROM messages WHERE channel = c.id AND json_extract(content, '$.text') <> '')";
  return guri.channelsOf(person).filter(({ path }) => guri.isIn(person, path)).map((row) => ({ ...row, last: guri.find(last, row.id)[0] }));
}

/** How a channel is shown to a person: a private conversation has the name of who it is with. */
function placeName(guri, path, person) {
  const [first, second, ...inside] = path.split("/");
  const other = second && guri.agentIn(`${first}/${second}`, person);
  return other ? `@${[other.name, ...inside].join("/")}` : `#${path}`;
}

/** What the message that opened a channel shows of it, and when it had its last message. */
function cardOf(guri, id, person) {
  const [counted] = guri.sql("SELECT count(*) AS count, max(at) AS last FROM messages WHERE channel = ? AND content ->> '$.text' <> ''", id);
  return { id, name: placeName(guri, guri.channelPath(id), person), ...counted };
}

/** Whether a person can see the channel that a message opened. */
function canSee(guri, id, person) {
  const path = guri.channelPath(id);
  return Boolean(path) && guri.isIn(person, path);
}

/**
 * @param {Guri} guri
 * @param {number | null} channel one the person is in, or none
 * @param {string} person
 */
function viewOf(guri, channel, person) {
  const colors = Object.fromEntries(guri.agents().map(({ name, color }) => [name, color ?? undefined]));
  const message = ({ content: { text, system, child }, channel: _, path: _path, ...row }) => ({ ...row, content: { text, system, child: child && cardOf(guri, child, person) }, color: colors[row.author] });
  const rows = guri.find("c.id = ? AND json_extract(m.content, '$.text') IS NOT NULL", channel).slice(-SCREEN_MESSAGES);
  const waiting = new Set([...guri.states].flatMap(([bot, state]) => state.waiting.filter(({ asks, id }) => asks && id > (guri.reading.get(bot) ?? 0))).map(({ id }) => id));
  const works = [...guri.states].map(([bot, state]) => ({ bot, ...decide(state) }));
  const work = works.find((found) => found.channel === channel && found.type);
  const busy = new Set(works.filter(({ type }) => type && type !== "command").map((found) => found.channel));

  return {
    channel,
    name: channel === null ? "" : placeName(guri, guri.channelPath(channel), person),
    messages: rows.filter(({ content: { child } }) => !child || canSee(guri, child, person)).map((row) => ({ ...message(row), waiting: waiting.has(row.id) })),
    work: work && { bot: work.bot, type: work.type, color: colors[work.bot], open: work.open && { call: { name: work.open.call.name } } },
    places: placesOf(guri, person).map(({ last, ...row }) => ({ ...row, ...(busy.has(row.id) && { status: WORKING }), name: placeName(guri, row.path, person), last: last && message({ ...last, content: { ...last.content, child: undefined } }) })),
    statuses: guri.statuses(),
    master: guri.master(),
    accounts: guri.accountsFor(person),
    commands: guri.usable("person").map(({ name, params, help }) => ({ name, params, help })),
  };
}

/**
 * What guri offers to a UI, by path. serve() adds the ones about the connection: `ui/list`, `session/open` and `view/open`.
 * A channel can be its id or its path. The ones that return a channel return its id, and the screen that asked goes there.
 * Who asks comes from the connection and never from the input, and each one checks what that person can do.
 */
const API = {
  "message/send": (guri, person, { channel, text }) => guri.send(text, { channel, author: person }),
  "channel/enter": (guri, person, { target }) => {
    guri.needAccounts(person, [String(target).replace(/^@/, "")]);
    return guri.enter(target, person);
  },
  "channel/join": (guri, person, { target }) => guri.join(target, person),
  "channel/create": (guri, person, { target }) => guri.create(target, person),
  "channel/edit": (guri, person, { target, before, ...changes }) => guri.editChannel(guri.enter(target, person), { ...changes, before: before && guri.enter(before, person) }, person),
  "channel/rename": (guri, person, { target, name }) => guri.rename(guri.enter(target, person), name),
  "account/connect": (guri, person, { model, secret }) => guri.connect(person, model, secret),
  "status/edit": (guri, person, { name, ...changes }) => guri.editStatus(name, changes),
};

/**
 * @param {Guri} guri the only one working on its folder, so a socket file already there is from one that died
 * @param {string} path of the socket
 */
export function serve(guri, path) {
  const sockets = new Set(); // the ones that logged in
  let queued;

  const send = (socket, message) => socket.send(JSON.stringify(message));
  const emit = (socket, event, data = {}) => send(socket, { event, data });

  function show(socket, channel = socket.data.channel) {
    const { person } = socket.data;
    try {
      const id = channel === null ? null : guri.enter(channel, person);
      if (channel === socket.data.channel) socket.data.channel = id; // it can be a path
      emit(socket, "view/changed", viewOf(guri, id, person));
    } catch (error) {
      if (channel !== null) {
        socket.data.channel = null;
        emit(socket, "channel/move", { channel: null });
      }
      emit(socket, "notice/show", { text: error.message });
    }
  }

  async function login({ name, password }, socket) {
    const { data } = socket;
    const hash = guri.agent(name)?.password;

    if (++data.tries > LOGIN_TRIES) return socket.close();
    if (!hash || !password || !await Bun.password.verify(password, hash)) throw new Error("Wrong username or password.");
    await guri.unlock(name, password);
    data.person = name;
    sockets.add(socket);
    show(socket);
    return { person: name };
  }

  async function attend(path, input, socket) {
    const { person } = socket.data;

    if (path === "ui/list") return guri.plugins.rowsOf(input.ui, guri.sql("SELECT ui, feature, plugin, function FROM ui WHERE ui = ?", input.ui));
    if (path === "session/open" && !person) return login(input, socket);
    if (!person) return socket.close();
    if (path === "view/open") {
      socket.data.channel = input.channel;
      return show(socket);
    }
    if (!Object.hasOwn(API, path)) throw new Error(`there is no ${path}`);
    guri.readConfig(); // it may have been edited by hand
    const target = await API[path](guri, person, input);
    show(socket, target ?? input.channel); // before the answer, so whoever waits for it already has the view
    return target;
  }

  async function receive(socket, data) {
    let id;
    try {
      const message = JSON.parse(data);
      id = message.id;
      send(socket, { id, output: await attend(message.path, message.input ?? {}, socket) });
    } catch (error) {
      send(socket, { id, error: error.message, account: error.account });
    }
  }

  guri.onChange = () => {
    queued ??= setImmediate(() => {
      queued = undefined;
      for (const socket of sockets) show(socket);
    });
  };
  guri.onNotice = (channel, text) => {
    console.error(text);
    for (const socket of sockets) if (channel === undefined || socket.data.channel === channel) emit(socket, "notice/show", { text });
  };
  guri.screens = (person, channel) => [...sockets].filter(({ data }) => data.person === person && data.channel === channel).map((socket) => ({
    join: (target) => emit(socket, "channel/move", { channel: target }),
    quit: () => emit(socket, "session/quit"),
  }));

  rmSync(path, { force: true });
  const mask = process.umask(0o177); // the file is created already closed to everybody else
  Bun.serve({
    unix: path,
    fetch: (request, server) => server.upgrade(request, { data: { tries: 0, channel: null } }) ? undefined : new Response("guri", { status: 426 }),
    websocket: { message: receive, close: (socket) => void sockets.delete(socket), idleTimeout: 0, maxPayloadLength: MAX_BYTES, backpressureLimit: MAX_BYTES },
  });
  process.umask(mask);
}

// ─── Opening it ──────────────────────────────────────────────────────────────────────────────────

/** @returns {Terminal} */
function openTerminal() {
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const output = process.stdin.isTTY ? process.stdout : silent;
  /** @type {any} */
  const input = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
  const lines = input[Symbol.asyncIterator]();

  async function ask(label, secret = false) {
    input.setPrompt(label);
    if (process.stdin.isTTY) input.prompt(); // a pipe can have ended already, with lines left to read
    if (secret) input.output = silent;
    const { value, done } = await lines.next();
    input.output = output;
    if (secret) output.write("\n");
    if (secret) input.history?.shift(); // otherwise the up arrow shows the password
    if (done) process.exit(0);
    return value;
  }

  return { ask, close: () => input.close() };
}

/**
 * Creates the first person, the only one who can log in.
 * @param {Guri} guri
 * @param {Ask} ask
 * @returns {Promise<string>} their name
 */
async function signUp(guri, ask) {
  if (!process.stdin.isTTY) throw new Fatal("there are no users yet. Open guri in a terminal to create yours");
  console.log("This is the first time. Choose your username and password.");
  const name = (await ask("Username: ")).trim();
  const password = await ask("Password: ", true);

  if (!password) throw new Fatal("the password cannot be empty");
  if (password !== await ask("Again: ", true)) throw new Fatal("the passwords do not match");
  guri.saveAgent({ name, model: null, password: await Bun.password.hash(password) });
  return name;
}

/**
 * The API key of a plugin, saved in the keychain. If there is none, asks for it and saves it.
 * @param {{ name: string, title: string, url: string }} wanted
 * @param {Ask} ask
 * @param {boolean} change ask even if there is one saved
 * @returns {Promise<string>} empty if there is none; the commands still work without it
 */
async function findKey({ name, title, url }, ask, change) {
  const place = { service: "guri", name };
  let key = change ? "" : await Bun.secrets.get(place) ?? "";

  if (key || !process.stdin.isTTY) return key;
  console.log(`Paste your ${title}. Create one at ${url}`);
  key = (await ask("Key (Enter to leave it for later): ", true)).trim();
  if (key) await Bun.secrets.set({ ...place, value: key });
  return key;
}

/**
 * @param {Guri} guri
 * @param {boolean} changeKey
 */
export async function openGateway(guri, changeKey) {
  const terminal = openTerminal();

  if (!guri.owner()) await signUp(guri, terminal.ask);
  await openPlugins(guri, terminal.ask, changeKey);
  terminal.close();
  serve(guri, join(guri.dir, SOCKET));
  guri.pump();
  console.log(`The gateway is running. Leave it open, and in another terminal: guri tui`);
  return guri;
}

/**
 * Checks that this code works, with a copy of the data and without asking anything to a model. It throws if it does not.
 * @param {string} dir
 */
export async function tryOut(dir) {
  const copy = mkdtempSync(join(tmpdir(), "guri-check-"));
  try {
    for (const name of ["config.json", "plugins"]) if (existsSync(join(dir, name))) cpSync(join(dir, name), join(copy, name), { recursive: true });
    if (existsSync(join(dir, "chat.db"))) {
      const real = new Database(join(dir, "chat.db"), { readwrite: true }); // only to copy it: a readonly one cannot be opened while no guri is using it
      real.query("VACUUM INTO ?").run(join(copy, "chat.db"));
      real.close();
    }
    const guri = new Guri(copy);
    const person = `check-${Date.now()}`;
    for (const { plugin, function: run } of guri.models) {
      if (typeof (await guri.plugins.load(plugin))[run] !== "function") throw new Error(`the plugin ${plugin} does not export ${run}`);
    }
    guri.saveAgent({ name: person, model: null, password: await Bun.password.hash(person, { algorithm: "bcrypt", cost: 4 }) });
    serve(guri, join(copy, SOCKET));

    const seen = Promise.withResolvers();
    const { call } = await connect(`ws+unix://${join(copy, SOCKET)}`, (event, data) => { if (event === "view/changed") seen.resolve(data); });
    await call("session/open", { name: person, password: person });
    await Promise.race([seen.promise, Bun.sleep(CHECK_MS).then(() => { throw new Error("the screens get nothing"); })]);
    for (const { ui } of guri.plugins.manifests()) for (const name of Object.keys(ui ?? {})) await call("ui/list", { ui: name });
    const { failed, text } = await guri.run("person", "help", [], { rows: [], channel: guri.channelId(guri.pathOf(`@${BOT}`, person)) }, BOT);
    if (failed) throw new Error(text);
  } finally { rmSync(copy, { recursive: true, force: true }); }
}

/**
 * @param {string[]} command
 * @returns {string} what it printed
 */
function runSync(command) {
  const { success, stdout, stderr } = Bun.spawnSync(command, { timeout: 10_000 });
  if (!success) throw new Error(cut(stderr.toString().trim(), 200) || `${command[0]} failed`);
  return stdout.toString();
}

/**
 * Saves a reduced copy of an image, with the tools of macOS. It is synchronous so that Enter cannot get ahead of it.
 * @param {string} [path] the clipboard if there is none
 * @param {string} folder where the images are
 * @returns {string} the mark that names it in a message
 */
function attach(path, folder) {
  const base = join(tmpdir(), `guri-${crypto.randomUUID()}`);
  const [copied, reduced] = [`${base}.png`, `${base}.jpg`];
  const source = path ?? copied;

  try {
    if (!path) {
      try {
        runSync(["osascript", "-e", "set picture to the clipboard as «class PNGf»", "-e", `set f to open for access POSIX file "${copied}" with write permission`, "-e", "write picture to f", "-e", "close access f"]);
      } catch {
        throw new Error("there is no image in the clipboard");
      }
    }
    const sides = [...runSync(["sips", "-g", "pixelWidth", "-g", "pixelHeight", source]).matchAll(/pixel\w+: (\d+)/g)].map((match) => Number(match[1]));
    if (sides.length < 2) throw new Error("that file is not an image");
    const resize = Math.max(...sides) > IMAGE_SIDE ? ["-Z", String(IMAGE_SIDE)] : []; // -Z would also enlarge
    runSync(["sips", "-s", "format", "jpeg", "-s", "formatOptions", "85", ...resize, source, "--out", reduced]);

    const bytes = readFileSync(reduced);
    const name = `${new Bun.CryptoHasher("sha256").update(bytes).digest("hex").slice(0, 16)}.jpg`;
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, name), bytes);
    return `[image ${name}]`;
  } finally {
    for (const file of [copied, reduced]) rmSync(file, { force: true });
  }
}

/** The gateway opens again when its code changes, so it can be away for a moment. */
async function connectSoon(url) {
  for (let i = 1; ; i++) {
    try {
      return await connect(url);
    } catch (error) {
      if (i === RETRIES) throw error;
      await Bun.sleep(500);
    }
  }
}

/**
 * Opens a UI, and again each time that a plugin or ui.js changes.
 * @param {string} name as it is in the plugin.json that does it
 * @param {string} dir
 */
export async function openUi(name, dir) {
  const plugins = new Plugins(dir);
  const host = { plugins, url: `ws+unix://${join(dir, SOCKET)}`, attach: (path) => attach(path, join(dir, "images")), openTerminal, state: {} }; // `state` is what the plugin keeps when it is loaded again
  let timer;

  async function prepare(open = connectSoon) {
    const loaded = new Map(); // so a version that worked can start again after its files changed
    const load = (plugin) => loaded.get(plugin) ?? loaded.set(plugin, plugins.load(plugin)).get(plugin);
    const { call, close } = await open(host.url);
    const rows = await call("ui/list", { ui: name }).finally(close);

    if (!rows.length) throw new Error(`there is no UI called ${name}: no plugin does it`);
    // Only that one: the others can be newer than the ui.js that this process opened with.
    const { "ui/open": start } = await connectUi(rows.filter(({ feature }) => feature === "ui/open"), load, ["ui/open"]);
    return () => start({ ...host, rows, load });
  }

  let open = await prepare(connect);
  let stop = await open();

  async function reload() {
    try {
      await plugins.forget();
      const next = await prepare();
      await stop();
      stop = await next();
      open = next;
    } catch (error) {
      await stop();
      stop = await open();
      console.error(`plugins: ${error.message}`);
    }
  }

  const changed = () => {
    clearTimeout(timer);
    timer = setTimeout(reload, RELOAD_MS);
  };
  for (const folder of [plugins.own, plugins.included].filter(existsSync)) watch(folder, { recursive: true }, changed);
  if (!plugins.packed) watch(import.meta.dir, (_, name) => { if (name === "ui.js") changed(); });
}
