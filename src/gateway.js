/**
 * What guri needs from the computer it is on: the terminal, the keychain, the images, and what opens the
 * gateway and a UI. server.js is how the screens reach the gateway.
 */
import { Database } from "bun:sqlite";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, watch, writeFileSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { STEADY_MS, waitOf } from "./bridges.js";
import { UNSAFE, connect, isSafe } from "./client.js";
import { isOff, ownOf, readJson, unknownIn, writeWhole } from "./config.js";
import { saveDownload } from "./downloads.js";
import { BOT, Fatal, Guri, cut, label } from "./guri.js";
import { goOut } from "./out.js";
import { Plugins, SHARED } from "./plugins.js";
import { read, run } from "./rehearsal.js";
import { readMachines } from "./rows.js";
import { SOCKET, serve } from "./server.js";
import { MIN_PASSWORD } from "./sessions.js";
import { callsOf } from "./turns.js";
import { codeKey } from "./sealed.js";
import { unseal } from "./vault.js";
import { serveWeb } from "./web.js";
import { createWorkspaces } from "./workspaces.js";

const NETWORK_MS = 1_000; // between two looks at whether there is a network
const RELOAD_MS = 300; // without more changes in the code of the screens
const CHECK_MS = 5_000;
const ROOMS_MS = 2_000;
export const MAX_IMAGE = 4 * 1024 * 1024; // bytes of one that is already reduced
const IMAGE_MARK = /\[image ([0-9a-f]{16}\.jpg)\]/g; // how the text of a message names an image of the images folder
const IMAGE_SIDE = 1568; // pixels, larger ones are reduced

/** @typedef {(label: string, secret?: boolean) => Promise<string>} Ask */
/**
 * What the path program/run takes and returns.
 * @typedef {object} Program
 * @property {string[]} command and its arguments. Anybody on the machine can read them, so a secret only goes in `env` or `input`
 * @property {Record<string, string>} [env]
 * @property {string} [input]
 * @property {number} [seconds] after them it is stopped, with its children
 * @property {number} [maxChars] how many to keep, from the end
 * @property {string[]} [home] with it the program is not one of the bot, but one that has a secret: it gets nothing else of the environment, and these variables name an empty folder that goes away when it ends. The commands of the bot should not be able to see it
 * @property {(line: string) => void} [heard] gets each line of the output while it runs, instead of keeping it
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

  if (password.length < MIN_PASSWORD) throw new Fatal(`the password needs ${MIN_PASSWORD} characters or more`);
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

/** Where the keychain has the key of the messages. Each folder has its own, or a second guri in this computer would not open. */
export const keyNameOf = (dir) => ({ service: "guri", name: `messages of ${resolve(dir)}` });

/** Keeps the key of the messages of a folder in the keychain. @returns {Promise<boolean>} false if there is none here */
const keepKey = (dir, key) => Bun.secrets.set({ ...keyNameOf(dir), value: key.toString("base64") }).then(() => true, () => false);

/** Takes the key of a folder away from the keychain. @returns {Promise<boolean>} false if it was not there, or if it could not be taken out */
const dropKey = (dir) => Bun.secrets.delete(keyNameOf(dir)).catch(() => false);

/**
 * The key that opens the messages, if the owner encrypted them: the one in the keychain, or the one in GURI_KEY on a server that has
 * none. It is never in the folder, and the commands of the bots do not get it. When both are lost, GURI_CODE with the recovery code of
 * the owner opens the copy of it that their row has.
 * @param {string} dir
 * @returns {Promise<Buffer | undefined>}
 */
export async function messagesKey(dir) {
  const { GURI_KEY: given, GURI_CODE: code } = process.env;
  for (const name of ["GURI_KEY", "GURI_CODE"]) delete process.env[name];
  const saved = given ?? (code ? keyByCode(dir, code) : await Bun.secrets.get(keyNameOf(dir)).catch(() => null));
  if (code && !given) await keepKey(dir, Buffer.from(saved, "base64"));
  return saved ? Buffer.from(saved, "base64") : undefined;
}

/** @returns {string} the key of the messages, from the copy that the recovery code of the owner opens */
export function keyByCode(dir, code) {
  const file = new Database(join(dir, "chat.db"), { readonly: true });
  const [{ gate } = {}] = file.query("SELECT key ->> '$.gate' AS gate FROM agents WHERE key ->> '$.gate' IS NOT NULL").all();
  file.close();
  try { return unseal(codeKey(code), "gateway", gate); } catch { throw new Fatal("GURI_CODE is not the recovery code of the owner"); }
}

/** Runs what the plugins do on their own, without waiting for it. One that breaks runs again after a while, and one that says with a Fatal that it cannot run does not. */
export function openServices(guri) {
  const run = async (path) => {
    for (let tries = 0; !guri.stopped;) {
      const began = Date.now();
      try { return await guri.call(path); } catch (error) {
        if (guri.stopped) return;
        if (Date.now() - began > STEADY_MS) tries = 0;
        const wait = waitOf(tries++, error);
        if (!wait) return guri.errors.down(path, error);
        await guri.bridges.pause(wait);
      }
    }
  };
  for (const path of guri.paths.keys()) if (/^service\/[^/]+\/open$/.test(path)) void run(path);
}

/** Starts what was left, once the hosts say how many turns they take. One that does not answer stops nobody. */
export async function startWork(guri, most = ROOMS_MS) {
  await Promise.race([readMachines(guri), Bun.sleep(most)]);
  guri.pump();
}

/** Says something to the owner in their conversation with guri, and in the terminal. */
function tellOwner(guri, text) {
  console.error(text);
  guri.errors.tellOwner(text);
}

/** Says to the owner which plugins of the folder of the data are not used. */
export function tellLeft(guri) {
  const left = Object.entries(guri.plugins.without).map(([name, why]) => `${name} (${why})`);
  if (left.length) tellOwner(guri, `guri opened without these plugins, and with all the rest: ${left.join(", ")}. Take them away or change them in the settings, in Plugins`);
}

/**
 * Says to the owner that this data was open before in another folder: if that one is still there, two guris do the same work. chat.db has
 * the mark of its folder, which goes with a copy, and the mark is made of lock.db, which is never the same file in another folder. One that is only moved in its disk keeps it.
 * @param {Guri} guri
 * @returns {boolean} whether it was
 */
export function tellCopied(guri) {
  const { ino, birthtimeMs } = statSync(join(guri.dir, "lock.db"));
  const mark = Bun.hash.crc32(`${ino} ${birthtimeMs}`) >>> 1 || 1; // SQLite keeps 31 bits and the sign, and 0 is of one with no mark
  const [{ application_id: before }] = guri.sql("PRAGMA application_id");
  if (before === mark) return false;
  if (before) {
    const text = `This guri opened with a copy of data that was in another folder or computer, now in ${resolve(guri.dir)}. If the other one is open too, both do your routines and answer in the services that you linked, and what is said in one is not in the other. Leave only one open`;
    tellOwner(guri, text);
  }
  guri.db.exec(`PRAGMA application_id = ${mark}`); // after it was said, so closing in the middle says it again
  return Boolean(before);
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
  guri.keepKey = (key) => keepKey(guri.dir, key);
  guri.dropKey = () => dropKey(guri.dir);
  guri.hasKey = async ({ name, env = "" }) => Boolean(guri.keys[name] || process.env[env] || await Bun.secrets.get({ service: "guri", name }).catch(() => null));
  guri.setKey = async ({ name, env = "" }, value) => {
    const place = { service: "guri", name };
    try { await (value ? Bun.secrets.set({ ...place, value }) : Bun.secrets.delete(place)); } catch { return false; }
    guri.keys[name] = value || (process.env[env] ?? "");
    return true;
  };
  if (!guri.sealed) console.log("The messages are not encrypted. The owner can do it in the settings, under Encryption.");
  guri.opened = guri.config;
  tellCopied(guri);
  tellLeft(guri);
  // Or a message that arrives before it is known what cannot be used would be told that it can.
  await Promise.race([guri.hosts.readPeople().catch(console.error), Bun.sleep(ROOMS_MS)]);
  serve(guri);
  await startWork(guri);
  guri.bridges.open();
  guri.attention.away.open();
  openServices(guri);
  if (!guri.owner()) {
    guri.sql("DELETE FROM invites"); // only the last one that was printed is good
    const { code } = guri.sessions.invite();
    console.log(`There is no owner yet: it is who opens this first, and chooses any username and a password. It works once and for a day. Opening the gateway again gives another. ${guri.url ? `${guri.url}/#invite=${code}` : `the code ${code}, in guri tui with no password`}`);
  }
  const unknown = unknownIn(guri.config, guri);
  if (unknown.length) console.log(`config.json has names that nothing uses now: ${unknown.join(", ")}`);
  console.log(`The gateway is running. Leave it open, and in another terminal: guri tui${guri.url ? `. Or open ${guri.url}. If a plugin breaks that page, open ${guri.url}/safe` : ""}`);
  return guri;
}

/**
 * Checks that this code works, with a copy of the data and without asking anything to a provider. It throws if it does not.
 * @param {string} dir
 * @param {Buffer} [key] the one of its messages, if they are encrypted
 * @param {string} [plugin] the folder of a plugin to use there too, on even if config.json says something else
 * @param {boolean} [runs] whether its code can run. Without it nothing of it does
 * @returns {Promise<string | undefined>} what was not checked of the plugin
 */
export async function tryOut(dir, key, plugin, runs) {
  const copy = mkdtempSync(join(tmpdir(), "guri-check-"));
  const clean = () => rmSync(copy, { recursive: true, force: true });
  process.on("exit", clean); // a signal does not go through the finally
  try {
    if (existsSync(join(dir, "plugins"))) cpSync(join(dir, "plugins"), join(copy, "plugins"), { recursive: true });
    if (existsSync(join(dir, "config.json"))) copyFileSync(join(dir, "config.json"), join(copy, "config.json")); // cpSync would copy a link, and then this would write the real one
    if (existsSync(join(dir, "chat.db")) && (!plugin || runs)) {
      const real = new Database(join(dir, "chat.db"), { readwrite: true }); // only to copy it: a readonly one cannot be opened while no guri is using it
      real.query("VACUUM INTO ?").run(join(copy, "chat.db"));
      real.close();
    }
    const name = plugin && basename(plugin);
    if (name) {
      const config = readJson(join(copy, "config.json"));
      const whens = Object.values(readJson(join(plugin, "plugin.json"))).flatMap((one) => one?.when ?? []);
      const on = Object.fromEntries([name, ...whens].map((one) => [one, { ...ownOf(one, config), enabled: true }]));
      writeWhole(join(copy, "config.json"), JSON.stringify({ ...config, plugins: { ...config.plugins, ...on } }));
      rmSync(join(copy, "plugins", name), { recursive: true, force: true });
      cpSync(plugin, join(copy, "plugins", name), { recursive: true });
    }
    const guri = new Guri(copy, key);
    guri.pump = () => {}; // the copy has the work that is pending in the real one, and would ask the models and run commands again
    for (const [name, why] of Object.entries(guri.plugins.without)) console.error(`guri opens without the plugin ${name}: ${why}`);
    if (name) await read(guri, name);
    if (name && !runs) return;
    const [person, password] = [`check-${Date.now()}`, crypto.randomUUID()];
    for (const { plugin, function: run } of new Set(guri.models.map(({ path }) => guri.paths.get(path)))) {
      const exported = run && await guri.programs.check(plugin, guri.plugins.fileOf(plugin)).catch(({ message, stack }) => { throw Object.assign(new Fatal(`the plugin ${plugin}: ${message}`), { stack }); });
      if (run && !exported.includes(run)) throw new Fatal(`the plugin ${plugin} does not export ${run}`);
    }
    guri.saveAgent({ name: person, model: null, password: await Bun.password.hash(password, { algorithm: "bcrypt", cost: 4 }) });
    guri.config = { ...guri.config, server: name ? { listen: `127.0.0.1:${freePort()}` } : { ...guri.config.server, web: false, listen: undefined } }; // never the port of the gateway that is running
    for (const name of ["GURI_LISTEN", "GURI_URL"]) delete process.env[name];
    const close = serve(guri);
    try {
      const gateway = connect({ unix: join(copy, SOCKET) });
      const late = Bun.sleep(CHECK_MS).then(() => { throw new Error("the screens get nothing"); });
      await Promise.race([late, gateway.call("POST /sessions", { name: person, password })]);
      await Promise.race([late, new Promise((resolve, reject) => { gateway.listen((event) => event === "hello" ? resolve() : reject(new Error("the screens get nothing"))).catch(reject); })]);
      await Promise.race([late, gateway.call("GET /paths")]);
      gateway.close();
      const { failed, text } = await guri.run("person", "help", [], { rows: [], channel: null }, BOT);
      if (failed) throw new Error(text);
      return name && await run(guri, name, person, password);
    } finally { close(); }
  } finally {
    process.off("exit", clean);
    clean();
  }
}

/** One of this computer that nobody uses. */
function freePort() {
  const taken = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const { port } = taken;
  void taken.stop(true);
  return port;
}

/**
 * @param {string[]} command
 * @returns {string} what it printed
 */
function runSync(command) {
  const { success, stdout, stderr } = Bun.spawnSync(command, { timeout: 10_000 });
  if (!success) throw new Fatal(cut(stderr.toString().trim(), 200) || `${command[0]} failed`);
  return stdout.toString();
}

/**
 * A reduced copy of an image, as JPEG, with the tools of macOS. It is synchronous so that Enter cannot get ahead of it.
 * @param {string} [path] the clipboard if there is none
 * @param {Buffer} [given] the image itself, instead of a path
 * @returns {Buffer}
 */
function reduce(path, given) {
  const base = join(tmpdir(), `guri-${crypto.randomUUID()}`);
  const [copied, reduced] = [`${base}.png`, `${base}.jpg`];
  const source = path ?? copied;

  try {
    if (!Bun.which("sips")) throw new Fatal(path || given ? "this computer cannot reduce an image: send a JPEG that is not large" : "there is no image in the clipboard");
    if (given) writeFileSync(copied, given, { mode: 0o600 });
    else if (!path) {
      try {
        runSync(["osascript", "-e", "set picture to the clipboard as «class PNGf»", "-e", `set f to open for access POSIX file "${copied}" with write permission`, "-e", "write picture to f", "-e", "close access f"]);
      } catch {
        throw new Fatal("there is no image in the clipboard");
      }
    }
    const sides = [...runSync(["sips", "-g", "pixelWidth", "-g", "pixelHeight", source]).matchAll(/pixel\w+: (\d+)/g)].map((match) => Number(match[1]));
    if (sides.length < 2) throw new Fatal("that file is not an image");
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

const BODY = Buffer.from([0xff, 0xda, 0, 8, 1, 1, 0, 0, 0x3f, 0]); // where what a JPEG shows begins. Without it Bun does not say the size of one that was cut

/** How large a JPEG is seen, in pixels, or nothing if it does not say it. Only its first bytes are read, so the answer is there at once. */
function sizeOf(bytes) {
  const read = new Bun.Image(Buffer.concat([bytes, BODY])).metadata();
  read.catch(() => {});
  const { width, height } = Bun.peek(read);
  return width && [width, height];
}

/** The names of the images that a text has. */
export const imagesIn = (text) => [...text.matchAll(IMAGE_MARK)].map(([, name]) => name);

const sizes = new Map(); // by path. The name of an image is of what it has, so it never changes

/** @returns {Record<string, [number, number]>} the width and the height of the images of the folder that a text names, for a screen to keep their place while they arrive */
export function sizesIn(text, folder) {
  const found = {};
  for (const name of imagesIn(text)) {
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

/** Finds, checks and loads the function that opens a program, which a plugin does in <name>/ui/open. */
async function programOf(plugins, config, name) {
  const page = plugins.paths().findLast(({ path }) => path === `${name}/ui/open`);
  if (!page) throw new Error(`there is no UI called ${name}: no plugin does ${name}/ui/open`);
  if (isOff(page.plugin, config)) throw new Error(`${page.plugin} is off. Turn it on in the settings of another screen, or take "enabled": false out of "plugins.${page.plugin}" in config.json`);
  const { [page.function]: open } = await plugins.load(page.plugin);
  if (typeof open !== "function") throw new Error(`${name}/ui/open needs ${page.function}, and the plugin ${page.plugin} does not export it`);
  return { page, open };
}

/** The programs that a screen can have open beside it. A gateway says their name, so only the ones that say `here` in this computer are opened. */
export function programsHere(plugins, config) {
  const find = (name) => plugins.paths().findLast(({ path, plugin }) => path === `${name}/ui/open` && !isOff(plugin, config))?.here;
  return {
    find,
    async open(name, how) {
      if (!find(name)) throw new Error(`${name} cannot be opened from a screen`);
      const { open } = await programOf(plugins, config, name);
      return open({ ...how, plugins });
    },
  };
}

/** Says as a browser does, for client.js and ui.js, whether there is a network besides the one inside this computer. An address with a scope only reaches the next one. */
function followNetwork() {
  const look = () => Object.values(networkInterfaces()).flat().some(({ internal, scopeid }) => !internal && !scopeid);
  let onLine = look();
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => onLine });
  setInterval(() => {
    if (look() === onLine) return;
    onLine = !onLine;
    dispatchEvent(new Event(onLine ? "online" : "offline"));
  }, NETWORK_MS).unref();
}

/**
 * Opens a UI, and again each time that a plugin or what the screens share changes.
 * @param {string} name the one of the path <name>/ui/open, which a plugin does
 * @param {string} dir
 * @param {string} [url] of a gateway on another computer, like https://guri.example.com. Without it, the one of this folder, by its file
 * @param {typeof Bun.secrets} [secrets] where the sessions of the screens are kept
 */
export async function openUi(name, dir, url, secrets = Bun.secrets) {
  if (url && !isSafe(url)) throw new Fatal(`${url} ${UNSAFE}, and use that address`);
  followNetwork();
  const plugins = new Plugins(dir);
  const config = readJson(join(dir, "config.json"));
  /** An image as POST /images takes it: reduced here when this computer can, and whole if not, for the gateway to do it. */
  const image = (path) => (path && (!Bun.which("sips") || !statSync(path).size) ? readFileSync(path) : reduce(path)).toString("base64");
  const workspaces = createWorkspaces(dir, secrets, name);
  // `state` is what the plugin keeps when it is loaded again, and `saved` when it is closed too, if it gives it to `save`.
  const host = { plugins, url: url?.replace(/\/$/, "") ?? "http://guri", unix: url ? undefined : join(dir, SOCKET), settings: ownOf(name, config) ?? {}, image, saveDownload, goOut, serveWeb, openTerminal, workspaces, programs: programsHere(plugins, config), reopen: () => changed(), state: {}, ...savedIn(join(dir, `${name}.json`)) };
  let timer;

  /** The first time, one of the folder of the data that does not load leaves its place to the included one. Then what was open stays. */
  async function prepare(isFirst) {
    try {
      const { page, open } = await programOf(plugins, config, name);
      return () => open({ ...host, page });
    } catch (error) {
      const plugin = plugins.paths().findLast(({ path }) => path === `${name}/ui/open`)?.plugin;
      if (!isFirst || !plugin || isOff(plugin, config) || !plugins.isOwn(plugin) || !plugins.isIncluded(plugin)) throw error;
      console.error(`The ${plugin} of ${plugins.own} does not open, so this is the one that comes with guri: ${error.message}`);
      plugins.leave(plugin, error);
      return prepare(isFirst);
    }
  }

  if (url || !workspaces.front()) await connect(host).call("GET /health"); // one that is away does not stop the others
  let open = await prepare(true);
  let stop = await open();

  async function reload() {
    try { await connect(host).call("GET /health"); } catch { return changed(); } // the screen stays as it is until there is a gateway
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
