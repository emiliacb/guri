/**
 * WhatsApp by its Cloud API, the official one of Meta: https://developers.facebook.com/documentation/business-messaging/whatsapp
 *
 * A person is their business-scoped user id, like US.13491208655302741918, and never their phone number: Meta leaves the number out
 * for somebody with a username, and a number can end up being of somebody else.
 *
 * Meta only delivers by calling an address of the internet, so `open` is a server with one route that somebody has to make public. Anybody
 * can call it, and what it accepts can end up running commands: nothing is read before its signature, and without the secret there is no server.
 * What arrives is saved in whatsapp.db before Meta is told that it did, and is given to guri after that.
 */
import { Database } from "bun:sqlite";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { closeSync, existsSync, fsyncSync, openSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { Fatal, cut } from "guri";

/** What "plugins.whatsapp" can change in config.json. */
const SETTINGS = { phone_id: "", port: 4822, url: "https://graph.facebook.com/v27.0" };
const ROUTE = "/whatsapp";
const MAX_BODY = 4_000_000; // bytes. Meta sends 3 MB at most
const MAX_IMAGE = 10_000_000; // bytes
const KEEP_MS = 8 * 24 * 60 * 60_000; // Meta sends again what failed for 7 days
const REQUEST_MS = 30_000;
const TYPING_MS = 20_000; // WhatsApp hides the sign after 25 seconds
const WINDOW_MS = 24 * 60 * 60_000 - 60_000; // since the last message of a person, what WhatsApp lets a business write to them
const CLOSED = 131047; // what it says after that
const MAX_TEXT = 4_096; // characters of one message
const LOST = [100, 130403, 130472, 130497, 131008, 131009, 131021, 131026, 131030, 131051, 131062]; // that message cannot arrive to that person, and trying again would stop the answers to the others. With the rest, like a bad token or no money, it can once somebody fixes it

/** @type {Map<string, number>} by answer, how many of its messages arrived, for when it has to be sent again */
const arrived = new Map();

// ─── The API ─────────────────────────────────────────────────────────────────────────────────────

const settingsOf = ({ settings }) => {
  const all = { ...SETTINGS, ...settings };
  if (!all.phone_id) throw new Fatal('config.json has to say the id of the number, like "plugins": { "whatsapp": { "phone_id": "106540352242922" } }');
  return all;
};

/** @param {string} place what follows the address of the API, or a whole address */
async function ask(who, place, { body, signal } = {}) {
  const { key } = who;
  if (!key) throw new Error("the WhatsApp access token is missing. Open the gateway again with --key, or with it in WHATSAPP_ACCESS_TOKEN");
  const response = await fetch(new URL(place, `${settingsOf(who).url}/`), {
    method: body ? "POST" : "GET",
    redirect: "error", // the token is only for Meta
    signal: AbortSignal.any([AbortSignal.timeout(REQUEST_MS), ...(signal ? [signal] : [])]),
    headers: { authorization: `Bearer ${key}`, ...(!(body instanceof FormData) && { "content-type": "application/json" }) },
    body: body instanceof FormData ? body : body && JSON.stringify({ messaging_product: "whatsapp", ...body }),
  }).catch((error) => { throw new Error(`WhatsApp does not answer: ${error.message}`); });
  if (response.ok) return response;

  const { error = {} } = await response.json().catch(() => ({}));
  const said = String(error.error_data?.details ?? error.message ?? "something I do not understand").replaceAll(key, "[token]");
  throw Object.assign(new (LOST.includes(error.code) ? Fatal : Error)(`WhatsApp: ${cut(said, 300)} (${error.code ?? response.status})`), { code: error.code });
}

/** What the number does: it sends a message, or marks one as read. */
const post = (who, body, signal) => ask(who, `${settingsOf(who).phone_id}/messages`, { body, signal });

// ─── What arrives ────────────────────────────────────────────────────────────────────────────────

/** Runs something with whatsapp.db: the messages of the last days, with their `event` until guri has it, and the answers that wait until the next one. */
function withStore({ dir }, run) {
  const db = new Database(join(dir, "whatsapp.db"), { create: true, strict: true });
  try {
    db.exec(`PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, person TEXT NOT NULL, at INTEGER NOT NULL, event TEXT);
      CREATE TABLE IF NOT EXISTS held (id INTEGER PRIMARY KEY, person TEXT NOT NULL, text TEXT NOT NULL);`);
    return run(db);
  } finally { db.close(); }
}

/** whatsapp/reset: nothing that was waiting arrives, either way. The ids stay, so what Meta sends again is not taken twice. */
export function reset({ copy }, who) {
  if (!existsSync(join(who.dir, "whatsapp.db"))) return;
  withStore(who, (db) => {
    const kept = join(copy, "whatsapp.db");
    db.query("VACUUM INTO ?").run(kept);
    const file = openSync(kept, "r");
    try { fsyncSync(file); } finally { closeSync(file); }
    db.exec("DELETE FROM held; UPDATE messages SET event = NULL");
  });
}

/** In the same time whatever they are. */
const same = (one, other) => timingSafeEqual(...[one, other].map((text) => createHash("sha256").update(text).digest()));

/** whatsapp/subscribe */
export function subscribe({ token }, { key }) {
  if (!key) throw new Error("the verify token of WhatsApp is missing. Open the gateway again with --key, or with it in WHATSAPP_VERIFY_TOKEN");
  return same(token, key);
}

/** Saves the messages of an event. One that was there already stays as it is, because Meta can send it many times. */
function save({ entry = [] }, who) {
  const oldest = Date.now() - KEEP_MS;
  const values = entry.flatMap(({ changes = [] }) => changes).filter(({ field, value }) => field === "messages" && value?.metadata?.phone_number_id === String(settingsOf(who).phone_id)).map(({ value }) => value);

  for (const { errors } of values.flatMap(({ statuses = [] }) => statuses).filter(({ status }) => status === "failed")) console.error(`whatsapp: an answer did not arrive (${errors?.[0]?.code})`);
  withStore(who, (db) => db.transaction(() => {
    db.query("DELETE FROM messages WHERE event IS NULL AND at < ?").run(oldest);
    for (const { messages = [], contacts = [] } of values) {
      for (const message of messages) {
        const { id, from_user_id: person, group_id: group, timestamp } = message;
        const at = Number(timestamp) * 1_000;
        if (!id || !person || group || !(at > oldest)) continue; // in a group others would read the answers. An old one was deleted from here, so it could be a copy
        const name = contacts.find(({ user_id: user }) => user === person)?.profile?.name;
        db.query("INSERT OR IGNORE INTO messages (id, person, at, event) VALUES (?, ?, ?, ?)").run(id, person, at, JSON.stringify({ message, name }));
      }
    }
  })());
}

/** A message as guri takes it, or nothing if it is only news. */
function read({ message: { id, from_user_id: from, type, text, image, sticker, context }, name }) {
  const given = { id, from, name, to: { person: from, message: id } };
  if (["reaction", "system"].includes(type)) return undefined;
  if (context?.forwarded || context?.frequently_forwarded) return { ...given, refuse: "I do not read what you forward, because somebody else can have written it. Copy it in a message of yours." };
  if (type === "text") return { ...given, text: text?.body };
  if (type === "image") return { ...given, text: image.caption, images: [image.id] };
  if (type === "sticker") return { ...given, sticker: { id: sticker.id } };
  return { ...given, refuse: "I can only read text, photos and stickers." };
}

/** Gives guri what is left, in order. */
async function give(who) {
  const next = () => withStore(who, (db) => db.query("SELECT id, event FROM messages WHERE event IS NOT NULL ORDER BY rowid LIMIT 1").get());
  for (let row = next(); row && !who.signal.aborted; row = next()) {
    const message = read(JSON.parse(row.event));
    if (message) await who.call("bridge/receive", { bridge: "whatsapp", ...message });
    withStore(who, (db) => db.query("UPDATE messages SET event = NULL WHERE id = ?").run(row.id));
  }
}

/** bridge/whatsapp/image */
export async function image({ id }, who) {
  const { url, file_size: size } = await (await ask(who, encodeURIComponent(id))).json(); // the address only lasts five minutes, so the one of the webhook can be old
  const { protocol, hostname, origin } = new URL(url);
  if (origin !== new URL(settingsOf(who).url).origin && !(protocol === "https:" && hostname.endsWith(".fbsbx.com"))) throw new Error(`WhatsApp has it in ${hostname}, and the token is only for Meta`);
  if (size > MAX_IMAGE) throw new Error(`it is bigger than ${MAX_IMAGE / 1_000_000} MB`);
  return Buffer.from(await (await ask(who, url)).arrayBuffer()).toString("base64");
}

async function attend(request, who) {
  const { pathname, searchParams } = new URL(request.url);
  const empty = (status) => new Response(null, { status });
  if (pathname !== ROUTE) return empty(404);
  if (request.method === "GET") return await who.call("whatsapp/subscribe", { token: searchParams.get("hub.verify_token") ?? "" }) ? new Response(searchParams.get("hub.challenge")) : empty(403);
  if (request.method !== "POST") return empty(405);

  const body = Buffer.from(await request.arrayBuffer());
  if (!same(request.headers.get("x-hub-signature-256") ?? "", `sha256=${createHmac("sha256", who.key).update(body).digest("hex")}`)) return empty(403);
  save(JSON.parse(body.toString()), who);
  return empty(200);
}

/** bridge/whatsapp/open */
export async function open(_, who) {
  if (!who.key) throw new Fatal("the WhatsApp app secret is missing. Open the gateway again with --key, or with it in WHATSAPP_APP_SECRET");
  const end = Promise.withResolvers();
  let giving = Promise.resolve();
  const giveSoon = () => { giving = giving.then(() => give(who)).catch(end.reject); };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: settingsOf(who).port,
    maxRequestBodySize: MAX_BODY,
    development: false, // an error would show the code to whoever calls
    fetch: (request) => attend(request, who).then((response) => { if (response.ok) giveSoon(); return response; }),
    error(error) {
      console.error(`whatsapp: ${error.message}`);
      return new Response(null, { status: 500 });
    },
  });

  who.signal.addEventListener("abort", end.resolve, { once: true });
  giveSoon();
  try { await end.promise; } finally {
    await server.stop(true);
    await giving;
  }
}

// ─── The answers ─────────────────────────────────────────────────────────────────────────────────

/** A long text in several messages, cut at the end of a line or of a word if there is one near. */
function split(text) {
  const parts = [];
  let rest = text.trim();
  while (rest.length > MAX_TEXT) {
    const near = ["\n", " "].map((mark) => rest.lastIndexOf(mark, MAX_TEXT)).find((at) => at > MAX_TEXT / 2);
    const at = near ?? (rest.slice(0, MAX_TEXT).isWellFormed() ? MAX_TEXT : MAX_TEXT - 1); // never in the middle of an emoji
    parts.push(rest.slice(0, at).trimEnd());
    rest = rest.slice(at).trimStart();
  }
  return [...parts, rest].filter(Boolean);
}

/**
 * Sends a text to a person, from the part where it was left if it is not the first time.
 * @returns {Promise<string | undefined>} what is left of it, if WhatsApp does not take more until they write
 */
async function write(person, text, id, who) {
  const parts = split(text);
  for (let i = arrived.get(id) ?? 0; i < parts.length; i++) {
    try {
      await post(who, { recipient_type: "individual", recipient: person, type: "text", text: { body: parts[i] } });
    } catch (error) {
      if (error.code !== CLOSED) throw error;
      arrived.delete(id);
      return parts.slice(i).join("\n");
    }
    if (id) arrived.set(id, i + 1);
  }
  arrived.delete(id);
}

/** @returns {Promise<boolean>} whether WhatsApp took it */
async function sendSticker(person, sticker, who) {
  const form = new FormData();
  form.set("messaging_product", "whatsapp");
  form.set("type", "image/webp");
  form.set("file", new Blob([Buffer.from(sticker, "base64")], { type: "image/webp" }), "sticker.webp");
  try {
    const { id } = await (await ask(who, `${settingsOf(who).phone_id}/media`, { body: form })).json();
    await post(who, { recipient_type: "individual", recipient: person, type: "sticker", sticker: { id } });
  } catch (error) {
    if (error instanceof Fatal || error.code === CLOSED) return false;
    throw error;
  }
  return true;
}

/**
 * bridge/whatsapp/send. What is late waits here and not in guri, where it would stop the answers to everybody else. It goes with the next
 * answer, the one with an `id`, because guri only gives those for somebody who is still linked.
 */
export async function send({ to: { person }, text, id, sticker }, who) {
  const store = (query, ...values) => withStore(who, (db) => db.query(query).all(...values));
  const hold = (rest) => store("INSERT INTO held (person, text) VALUES (?, ?)", person, rest);
  const [{ last }] = store("SELECT max(at) AS last FROM messages WHERE person = ?", person);
  if (last !== null && Date.now() - last > WINDOW_MS) return void hold(text);

  for (const late of id ? store("SELECT id, text FROM held WHERE person = ? ORDER BY id", person) : []) {
    try {
      const rest = await write(person, late.text, `held-${late.id}`, who);
      if (rest) {
        store("UPDATE held SET text = ? WHERE id = ?", rest, late.id);
        return void hold(text);
      }
    } catch (error) {
      if (!(error instanceof Fatal)) throw error;
      console.error(error.message);
    }
    store("DELETE FROM held WHERE id = ?", late.id);
  }
  if (sticker && await sendSticker(person, sticker, who)) return;
  const rest = await write(person, text, id, who);
  if (rest) hold(rest);
}

/** bridge/whatsapp/typing. It also marks the message as read. */
export async function typing({ to: { message } }, who) {
  for (;;) {
    await post(who, { status: "read", message_id: message, typing_indicator: { type: "text" } }, who.signal);
    await wait(TYPING_MS, undefined, { signal: who.signal }); // it throws when the bot answers
  }
}
