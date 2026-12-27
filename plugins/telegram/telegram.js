/**
 * The bots in Telegram, with the Bot API: https://core.telegram.org/bots/api. It asks for what is new and waits, so the gateway needs
 * no public address.
 *
 * The token goes in the address of each request, so nothing that fetch says of an error can get out of here.
 */
import { setTimeout as sleep } from "node:timers/promises";
import { Fatal } from "guri";

/** What "plugins.telegram" can change in config.json. */
const SETTINGS = { url: "https://api.telegram.org" };
const REQUEST_MS = 30_000;
const POLL_SECONDS = 50;
const TYPING_MS = 4_500; // Telegram shows it for 5 seconds
const MAX_TEXT = 4_096; // in one message
const MAX_FILE = 20_000_000; // bytes that a bot can download

const FOREIGN = ["forward_origin", "via_bot", "sender_chat", "sender_business_bot", "is_automatic_forward", "story"]; // somebody else wrote it, or a program
const NOT_YOURS = "I do not read what is forwarded or comes from another bot, because whoever wrote it could give orders as you. Write it yourself, or copy the part that you need.";
const NOT_TEXT = "I can only read text, photos and stickers here.";

/** @type {Map<string, number>} by answer, how many of its messages arrived before one failed */
const arrived = new Map();

// ─── The API ─────────────────────────────────────────────────────────────────────────────────────

const urlOf = ({ settings }) => settings?.url ?? SETTINGS.url;

/** Not a Fatal, because an answer can wait for a good one. */
const badToken = (text) => Object.assign(new Error(text), { badToken: true });

async function reach({ key }, url, options, ms, signals = []) {
  if (!key) throw badToken("the token is missing. Open the gateway again with --key, or with it in TELEGRAM_BOT_TOKEN");
  try {
    const response = await fetch(url, { ...options, redirect: "error", signal: AbortSignal.any([AbortSignal.timeout(ms), ...signals]) });
    return { status: response.status, body: await response.arrayBuffer() };
  } catch { throw new Error("Telegram does not answer"); }
}

/** @returns {Promise<any>} the `result`. It throws a Fatal if asking again is useless, and an error with `badToken` if it is because of the token */
async function ask(who, method, input, { ms = REQUEST_MS, signals } = {}) {
  const sent = input instanceof FormData ? { body: input } : { headers: { "content-type": "application/json" }, body: JSON.stringify(input) };
  for (;;) {
    const { body, status } = await reach(who, `${urlOf(who)}/bot${who.key}/${method}`, { method: "POST", ...sent }, ms, signals);
    let answer;
    try { answer = JSON.parse(new TextDecoder().decode(body)); } catch { throw new Error(`Telegram answered something that is not JSON (${status})`); }
    if (answer.ok) return answer.result;

    const { error_code: code = status, description = "", parameters: { retry_after: wait } = {} } = answer;
    if (code === 429 && wait) {
      await sleep(wait * 1_000, undefined, { signal: who.signal }).catch(() => { throw new Error("it was closed while Telegram asked to wait"); });
      continue;
    }
    if (code === 401 || code === 404) throw badToken("Telegram rejected the token. Open the gateway again with --key to change it");
    if (code === 409) throw new Error("something else reads this bot: another guri, or a webhook. Only one can");
    throw new (code === 400 || code === 403 ? Fatal : Error)(`Telegram: ${String(description).replaceAll(who.key, "…").slice(0, 300)} (${code})`);
  }
}

/** bridge/telegram/image, in base64 */
export async function image({ id }, who) {
  const { file_path: path } = await ask(who, "getFile", { file_id: id });
  const { status, body } = await reach(who, `${urlOf(who)}/file/bot${who.key}/${path}`, {}, REQUEST_MS);
  if (status !== 200) throw new Error(`Telegram did not give the picture (${status})`);
  return Buffer.from(body).toString("base64");
}

// ─── What arrives ────────────────────────────────────────────────────────────────────────────────

/** @returns {import("../../src/bridges.js").Received | undefined} nothing for what is not from one person alone with the bot: others would read the answers */
function read(update, message) {
  const { chat, from, text, caption = "", photo, sticker } = message;
  if (chat.type !== "private" || !from || from.is_bot || from.id !== chat.id) return undefined;
  const received = { id: `${update}/${message.message_id}`, from: String(from.id), name: [from.first_name, from.last_name].filter(Boolean).join(" ") };

  if (FOREIGN.some((field) => message[field])) return { ...received, refuse: NOT_YOURS };
  if (text !== undefined) return { ...received, text: text.replace(/^\/start\b/, "") }; // what the button to begin writes
  const still = sticker?.is_animated || sticker?.is_video ? sticker.thumbnail : sticker; // one that moves is another kind of file
  if (still) return { ...received, sticker: { name: sticker.emoji, id: still.file_id } };
  const best = photo?.filter(({ file_size: size = 0 }) => size <= MAX_FILE).sort((a, b) => b.width * b.height - a.width * a.height)[0];
  return best ? { ...received, text: caption, images: [best.file_id] } : { ...received, refuse: NOT_TEXT };
}

/** bridge/telegram/open */
export async function open(_, who) {
  const { signal, call } = who;
  let offset; // Telegram forgets what comes before it

  while (!signal.aborted) {
    const updates = await ask(who, "getUpdates", { offset, timeout: POLL_SECONDS, allowed_updates: ["message"] }, { ms: POLL_SECONDS * 1_000 + REQUEST_MS, signals: [signal] })
      .catch((error) => { throw error.badToken ? new Fatal(error.message) : error; });
    for (const { update_id: update, message } of updates) {
      const received = message && read(update, message); // an edited one is not a message: the bot has already read it as it was
      if (received) await call("bridge/receive", { bridge: "telegram", ...received });
      if (signal.aborted) return;
      offset = update + 1;
    }
  }
}

// ─── The answers ─────────────────────────────────────────────────────────────────────────────────

/** Cuts a text in parts that fit in a message, at the end of a line or of a word if there is one near. */
export function split(text) {
  const parts = [];
  let rest = text;
  while (rest.length > MAX_TEXT) {
    const start = rest.slice(0, MAX_TEXT);
    const near = [start.lastIndexOf("\n"), start.lastIndexOf(" ")].find((at) => at > MAX_TEXT / 2);
    const end = near ?? (rest.codePointAt(MAX_TEXT - 1) > 0xffff ? MAX_TEXT - 1 : MAX_TEXT); // not in the middle of an emoji
    parts.push(rest.slice(0, end));
    rest = rest.slice(near === undefined ? end : end + 1);
  }
  return [...parts, rest].filter((part) => part.trim());
}

/** The code and the bold of a text as Telegram takes them, apart from it: so no character can break the format. */
export function format(text) {
  const entities = [];
  let plain = "";
  let last = 0;
  for (const { 0: whole, 1: block, 2: code, 3: bold, index } of text.matchAll(/```[\w-]*\n([\s\S]+?)\n?```|`([^`\n]+)`|\*\*(\S(?:[^*\n]*\S)?)\*\*/g)) {
    const inside = block ?? code ?? bold;
    if (!inside.trim()) continue;
    plain += text.slice(last, index);
    entities.push({ type: block ? "pre" : code ? "code" : "bold", offset: plain.length, length: inside.length });
    plain += inside;
    last = index + whole.length;
  }
  return { text: plain + text.slice(last), entities };
}

/** @returns {Promise<boolean>} whether Telegram took it */
async function sendSticker(to, sticker, who) {
  const form = new FormData();
  form.set("chat_id", String(to));
  form.set("sticker", new Blob([Buffer.from(sticker, "base64")], { type: "image/webp" }), "sticker.webp");
  try { await ask(who, "sendSticker", form); } catch (error) {
    if (error instanceof Fatal) return false;
    throw error;
  }
  return true;
}

/** bridge/telegram/send */
export async function send({ to, text, id, sticker }, who) {
  if (sticker && await sendSticker(to, sticker, who)) return;
  const parts = split(text);
  for (let i = arrived.get(id) ?? 0; i < parts.length; i++) {
    const write = (message) => ask(who, "sendMessage", { chat_id: to, link_preview_options: { is_disabled: true }, ...message }); // a preview would open an address that the bot wrote
    const formatted = format(parts[i]);
    await write(formatted).catch((error) => {
      if (!(error instanceof Fatal) || !formatted.entities.length) throw error;
      return write({ text: parts[i] });
    });
    if (id) arrived.set(id, i + 1);
  }
  arrived.delete(id);
}

/** bridge/telegram/typing */
export async function typing({ to }, who) {
  while (!who.signal.aborted) {
    await ask(who, "sendChatAction", { chat_id: to, action: "typing" });
    await sleep(TYPING_MS, undefined, { signal: who.signal });
  }
}
