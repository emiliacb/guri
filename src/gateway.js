/**
 * What guri needs from the computer it is on: the programs of the bots, the terminal, the keychain, the images, and what opens the
 * gateway and a UI. server.js is how the screens reach the gateway.
 */
import { Database } from "bun:sqlite";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { connect } from "./client.js";
import { isOff, writeWhole } from "./config.js";
import { BOT, Fatal, Guri, cut, label } from "./guri.js";
import { goOut } from "./out.js";
import { Plugins, SHARED } from "./plugins.js";
import { SOCKET, serve } from "./server.js";
import { MIN_PASSWORD } from "./sessions.js";
import { callsOf } from "./turns.js";
import { serveWeb } from "./web.js";

const RELOAD_MS = 300; // without more changes in the code of the screens
const CHECK_MS = 5_000;
const MAX_IMAGE = 4 * 1024 * 1024; // bytes of one that is already reduced
const IMAGE_MARK = /\[image ([0-9a-f]{16}\.jpg)\]/g; // how the text of a message names an image of the images folder
const IMAGE_SIDE = 1568; // pixels, larger ones are reduced

/** @typedef {(label: string, secret?: boolean) => Promise<string>} Ask */
/**
 * What the path program/run takes and returns.
 * @typedef {object} Program
 * @property {string[]} command and its arguments. Anybody on the machine can read them, so a secret only goes in `env` or `input`
 * @property {Record<string, string>} [env]
 * @property {string} [input]
 * @property {number} seconds after them it is stopped, with its children
 * @property {number} [maxChars] how many to keep, from the end
 * @property {string[]} [home] with it the program is not one of the bot, but one that has a secret: it gets nothing else of the environment, and these variables name an empty folder that goes away when it ends. The commands of the bot should not be able to see it
 */
/** @typedef {{ output: string, errors: string, code?: number, stopped?: number }} Ran `stopped` is after how many seconds, if it did not end */
/** @typedef {{ ask: Ask, close: () => void }} Terminal `ask` ends the process when there is nothing left to read, but not because of `close` */

// ─── The bots ────────────────────────────────────────────────────────────────────────────────────

/** A text and the images of the folder that it names, as blocks, with the sticker that comes with it. */
function withImages(text, folder, sticker) {
  const paths = [...new Set([...[...text.matchAll(IMAGE_MARK)].map((match) => match[1]), ...(sticker ? [sticker] : [])])].map((name) => join(folder, name)).filter(existsSync);
  const images = paths.map((path) => ({ type: "image", source: { type: "base64", media_type: path.endsWith(".webp") ? "image/webp" : "image/jpeg", data: readFileSync(path).toString("base64") } }));
  return images.length ? [{ type: "text", text }, ...images] : text;
}

/**
 * One turn as the messages that a provider gets.
 * @param {Seen[]} rows
 * @param {boolean} finished then it goes without thinking, which is only valid in the turn that produced it
 * @param {string} images the folder
 * @returns {ChatMessage[]}
 */
export function toChat(rows, finished, images) {
  return rows.flatMap((row) => {
    const { text, blocks, system, sticker } = row.content;
    if (!row.own || (text && system)) return { role: "user", content: withImages(label(row), images, sticker) };
    if (text) return { role: "assistant", content: text };
    if (!blocks) return [];
    const kept = blocks.filter(({ type }) => !finished || type === "text" || type === "tool_use");
    const results = callsOf(row, rows).map(({ call, row: { content } }) => ({ type: "tool_result", tool_use_id: call.id, content: content.result, is_error: content.failed ?? false }));
    return [{ role: "assistant", content: kept }, { role: "user", content: results }];
  });
}

/**
 * Runs a program for a bot on this machine. It is what the path program/run does if no plugin says something else.
 * @param {Program} program
 * @param {{ folder: string, secrets: string[], signal?: AbortSignal }} where it starts, the environment variables that it must not get, and what stops it before its time
 * @returns {Promise<Ran>}
 */
export async function runProgram({ command, env, input, seconds, maxChars = Infinity, home }, { folder, secrets, signal }) {
  if (!Bun.which(command[0])) throw new Fatal(`${command[0]} is not installed where the gateway runs`);
  const { USER, TMPDIR, LANG, PATH } = process.env;
  const empty = home && mkdtempSync(join(tmpdir(), "guri-home-"));
  const given = home ? { USER, TMPDIR, LANG, PATH, ...Object.fromEntries(home.map((name) => [name, empty])) } : Object.fromEntries(Object.entries(process.env).filter(([name]) => !secrets.includes(name)));

  mkdirSync(folder, { recursive: true });
  const proc = Bun.spawn(command, { cwd: empty ?? folder, env: { ...given, ...env }, stdin: input === undefined ? "ignore" : new Blob([input]), stdout: "pipe", stderr: "pipe", detached: true });
  const kill = () => {
    try { process.kill(-proc.pid, "SIGKILL"); } catch {} // the minus sign includes its children, and they can have ended
    if (empty) rmSync(empty, { recursive: true, force: true });
  };
  const ran = { output: "", errors: "" };
  const read = async (stream, name) => { for await (const chunk of stream.pipeThrough(new TextDecoderStream())) ran[name] = (ran[name] + chunk).slice(-maxChars); };

  process.once("exit", kill);
  signal?.addEventListener("abort", kill);
  if (signal?.aborted) kill();
  try {
    const ended = await Promise.race([Promise.all([proc.exited, read(proc.stdout, "output"), read(proc.stderr, "errors")]), Bun.sleep(seconds * 1_000)]);
    if (!ended) kill();
    return { ...ran, ...(ended ? { code: ended[0] } : { stopped: seconds }) };
  } finally {
    process.off("exit", kill);
    signal?.removeEventListener("abort", kill);
    if (empty) rmSync(empty, { recursive: true, force: true });
  }
}

// ─── Opening it ──────────────────────────────────────────────────────────────────────────────────

/** @returns {Terminal} */
function openTerminal() {
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const output = process.stdin.isTTY ? process.stdout : silent;
  /** @type {any} */
  const input = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
  const lines = input[Symbol.asyncIterator]();
  let closed = false;

  async function ask(label, secret = false) {
    input.setPrompt(label);
    if (process.stdin.isTTY) input.prompt(); // a pipe can have ended already, with lines left to read
    if (secret) input.output = silent;
    const { value, done } = await lines.next();
    input.output = output;
    if (secret) output.write("\n");
    if (secret) input.history?.shift(); // otherwise the up arrow shows the password
    if (done && closed) return new Promise(() => {}); // what was asked for does not matter anymore
    if (done) process.exit(0);
    return value;
  }

  return { ask, close: () => { closed = true; input.close(); } };
}

/**
 * Creates the first person, the only one who can log in.
 * @param {Guri} guri
 * @param {Ask} ask
 * @returns {Promise<string>} their name
 */
async function signUp(guri, ask, given) {
  if (!given) console.log("This is the first time. Choose your username and password.");
  const name = given?.name ?? (await ask("Username: ")).trim();
  const password = given ? given.password ?? "" : await ask("Password: ", true);

  if (!password) throw new Fatal("the password cannot be empty");
  if (given && password.length < MIN_PASSWORD) throw new Fatal(`the password needs ${MIN_PASSWORD} characters or more`);
  if (!given && password !== await ask("Again: ", true)) throw new Fatal("the passwords do not match");
  guri.saveAgent({ name, model: null, password: await Bun.password.hash(password) });
  return name;
}

/**
 * The API key that a path says it needs: the one saved in the keychain, the one that the person writes, which is saved, or the one in
 * the environment. A server can have no keychain, and then only the environment keeps it.
 * @param {{ name: string, title: string, url: string, env?: string }} wanted
 * @param {Ask} ask
 * @param {boolean} change ask even if there is one saved
 * @returns {Promise<string>} empty if there is none; the commands still work without it
 */
export async function findKey({ name, title, url, env = "" }, ask, change) {
  const place = { service: "guri", name };
  const given = process.env[env] ?? "";
  let keychain = true;
  let saved;
  try { saved = await Bun.secrets.get(place); } catch { keychain = false; }

  if (saved && !change) return saved;
  if (!process.stdin.isTTY || (given && !keychain)) return given;
  console.log(`Paste your ${title}. Create one at ${url}`);
  const key = (await ask(`Key (Enter to ${given ? `use the one in ${env}` : "leave it for later"}): `, true)).trim();
  if (!key) return given;
  try {
    await Bun.secrets.set({ ...place, value: key });
  } catch { console.log(`There is no keychain here, so guri forgets it when the gateway closes.${env && ` To keep it, open the gateway with it in ${env}`}`); }
  return key;
}

/** Runs what the plugins do on their own, without waiting for it. */
export function openServices(guri) {
  for (const path of guri.paths.keys()) if (/^service\/[^/]+\/open$/.test(path)) Promise.resolve().then(() => guri.call(path)).catch(({ message }) => console.error(`${path}: ${message}`));
}

/**
 * @param {Guri} guri
 * @param {boolean} changeKey
 */
export async function openGateway(guri, changeKey) {
  const terminal = openTerminal();
  const { GURI_NAME: name, GURI_PASSWORD: password } = process.env;

  delete process.env.GURI_PASSWORD; // the commands of the bots get the environment
  if (!guri.owner() && (name || process.stdin.isTTY)) await signUp(guri, terminal.ask, name && { name, password });
  for (const { key } of guri.paths.values()) if (key) guri.keys[key.name] ??= await findKey(key, terminal.ask, changeKey);
  terminal.close();
  guri.opened = guri.config;
  serve(guri);
  guri.pump();
  guri.bridges.open();
  guri.attention.away.open();
  openServices(guri);
  if (!guri.owner()) {
    guri.sql("DELETE FROM invites"); // only the last one that was printed is good
    const { code } = guri.sessions.invite();
    console.log(`There is no owner yet: it is who opens this first, and chooses any username and a password. It works once and for a day. Opening the gateway again gives another. ${guri.url ? `${guri.url}/#invite=${code}` : `the code ${code}, in guri tui with no password`}`);
  }
  console.log(`The gateway is running. Leave it open, and in another terminal: guri tui${guri.url ? `. Or open ${guri.url}` : ""}`);
  return guri;
}

/**
 * Checks that this code works, with a copy of the data and without asking anything to a provider. It throws if it does not.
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
    for (const { plugin, function: run } of new Set(guri.models.map(({ path }) => guri.paths.get(path)))) {
      if (typeof (await guri.plugins.load(plugin))[run] !== "function") throw new Error(`the plugin ${plugin} does not export ${run}`);
    }
    guri.saveAgent({ name: person, model: null, password: await Bun.password.hash(person, { algorithm: "bcrypt", cost: 4 }) });
    guri.config = { ...guri.config, web: false, listen: undefined }; // only its file: the port is of the gateway that is running
    delete process.env.GURI_LISTEN;
    const close = serve(guri);
    try {
      const ask = async (path, options) => {
        const response = await fetch(`http://guri${path}`, { unix: join(copy, SOCKET), signal: AbortSignal.timeout(CHECK_MS), ...options });
        if (!response.ok) throw new Error(`${path}: ${(await response.json()).error}`);
        return response;
      };
      const { token } = await (await ask("/sessions", { method: "POST", body: JSON.stringify({ name: person, password: person }) })).json();
      const headers = { authorization: `Bearer ${token}` };
      const events = (await ask("/events", { headers })).body.getReader();
      if (!new TextDecoder().decode((await events.read()).value).startsWith("event: hello")) throw new Error("the screens get nothing");
      await events.cancel();
      await ask("/paths", { headers });
      const { failed, text } = await guri.run("person", "help", [], { rows: [], channel: null }, BOT);
      if (failed) throw new Error(text);
    } finally { close(); }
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
 * A reduced copy of an image, as JPEG, with the tools of macOS. It is synchronous so that Enter cannot get ahead of it.
 * @param {string} [path] the clipboard if there is none
 * @param {Buffer} [given] the image itself, instead of a path
 * @returns {Buffer}
 */
export function reduce(path, given) {
  const base = join(tmpdir(), `guri-${crypto.randomUUID()}`);
  const [copied, reduced] = [`${base}.png`, `${base}.jpg`];
  const source = path ?? copied;

  try {
    if (!Bun.which("sips")) throw new Error(path || given ? "this computer cannot reduce an image: send a JPEG that is not large" : "there is no image in the clipboard");
    if (given) writeFileSync(copied, given, { mode: 0o600 });
    else if (!path) {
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
    return readFileSync(reduced);
  } finally {
    for (const file of [copied, reduced]) rmSync(file, { force: true });
  }
}

/**
 * Saves an image that a request brings. Where it was attached reduces it when it can, and otherwise it is done here.
 * @param {string} folder where the images are
 * @param {string} data in base64
 * @returns {string} the mark that names it in a message
 */
export function keep(folder, data) {
  const given = Buffer.from(String(data), "base64");
  const bytes = given.length <= MAX_IMAGE && given.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? given : reduce(undefined, given);
  return `[image ${saveImage(folder, bytes, "jpg")}]`;
}

/** @returns {string} the name of its file, which is of what it has, so the same image is only there once */
export function saveImage(folder, bytes, kind) {
  const name = `${new Bun.CryptoHasher("sha256").update(bytes).digest("hex").slice(0, 16)}.${kind}`;
  mkdirSync(folder, { recursive: true });
  if (!existsSync(join(folder, name))) writeFileSync(join(folder, name), bytes);
  return name;
}

/** Whether what a camera wrote in a JPEG says that it is on its side. @param {Buffer} exif from its order of bytes on. What it has not is a 0, and not an error */
function isOnItsSide(exif) {
  const little = exif[0] === 0x49 ? 1 : 0;
  const read = (at) => (exif[at + little] << 8) | exif[at + 1 - little];
  const first = read(little ? 4 : 6);
  for (let at = first + 2; at < first + 2 + Math.min(read(first), 64) * 12; at += 12) if (read(at) === 0x0112) return read(at + 8) >= 5;
  return false;
}

/** How large a JPEG is seen, in pixels, as its first frame says. */
function sizeOf(bytes) {
  let turned = false;
  for (let at = 2; at + 9 <= bytes.length; at += 2 + bytes.readUInt16BE(at + 2)) {
    const kind = bytes[at + 1];
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) {
      const [height, width] = [bytes.readUInt16BE(at + 5), bytes.readUInt16BE(at + 7)];
      return turned ? [height, width] : [width, height];
    }
    if (kind === 0xe1 && bytes.toString("latin1", at + 4, at + 8) === "Exif") turned = isOnItsSide(bytes.subarray(at + 10));
  }
}

const sizes = new Map(); // by path. The name of an image is of what it has, so it never changes

/** @returns {Record<string, [number, number]>} the width and the height of the images of the folder that a text names, for a screen to keep their place while they arrive */
export function sizesIn(text, folder) {
  const found = {};
  for (const [, name] of text.matchAll(IMAGE_MARK)) {
    const path = join(folder, name);
    if (!sizes.has(path) && existsSync(path)) sizes.set(path, sizeOf(readFileSync(path)));
    if (sizes.get(path)) found[name] = sizes.get(path);
  }
  return found;
}

/** What a screen has on this computer for the next time that it opens. */
function savedIn(path) {
  let saved = {};
  try { saved = JSON.parse(readFileSync(path, "utf8")); } catch {} // the first time there is nothing
  return {
    saved,
    save(changes) {
      try {
        mkdirSync(dirname(path), { recursive: true });
        writeWhole(path, `${JSON.stringify(Object.assign(saved, changes))}\n`);
      } catch (error) { console.error(`could not save ${path}: ${error.message}`); }
    },
  };
}

/**
 * Opens a UI, and again each time that a plugin or what the screens share changes.
 * @param {string} name the one of the path <name>/ui/open, which a plugin does
 * @param {string} dir
 * @param {string} [url] of a gateway on another computer, like http://server:4821. Without it, the one of this folder, by its file
 */
export async function openUi(name, dir, url) {
  const plugins = new Plugins(dir);
  const config = existsSync(join(dir, "config.json")) ? JSON.parse(readFileSync(join(dir, "config.json"), "utf8")) : {};
  /** An image as POST /images takes it: reduced here when this computer can, and whole if not, for the gateway to do it. */
  const image = (path) => (path && !Bun.which("sips") ? readFileSync(path) : reduce(path)).toString("base64");
  // `state` is what the plugin keeps when it is loaded again, and `saved` when it is closed too, if it gives it to `save`.
  const host = { plugins, url: url?.replace(/\/$/, "") ?? "http://guri", unix: url ? undefined : join(dir, SOCKET), settings: config[name] ?? {}, image, goOut, serveWeb, openTerminal, state: {}, ...savedIn(join(dir, `${name}.json`)) };
  let timer;

  async function prepare() {
    const page = plugins.paths().findLast(({ path }) => path === `${name}/ui/open`);
    if (!page) throw new Error(`there is no UI called ${name}: no plugin does ${name}/ui/open`);
    if (isOff(page.plugin, config)) throw new Error(`${page.plugin} is off. Turn it on in the settings of another screen, or take it out of "off" in config.json`);
    const { [page.function]: open } = await plugins.load(page.plugin);
    if (typeof open !== "function") throw new Error(`${name}/ui/open needs ${page.function}, and the plugin ${page.plugin} does not export it`);
    return () => open({ ...host, page });
  }

  await connect(host).call("GET /health");
  let open = await prepare();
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
  if (!plugins.packed) watch(import.meta.dir, (_, name) => { if (SHARED.includes(name)) changed(); });
}
