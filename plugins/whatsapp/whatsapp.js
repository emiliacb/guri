/**
 * WhatsApp by its Cloud API, the official one of Meta: https://developers.facebook.com/documentation/business-messaging/whatsapp
 *
 * A person is their business-scoped user id, like US.13491208655302741918, and never their phone number: Meta leaves the number out
 * for somebody with a username, and a number can end up being of somebody else.
 */
import { Fatal, cut } from "guri";

/** What "whatsapp" can change in config.json. */
const SETTINGS = { phone_id: "", url: "https://graph.facebook.com/v27.0" };
const REQUEST_MS = 30_000;
const MAX_TEXT = 4_096; // characters of one message
const LOST = [100, 130403, 130472, 131008, 131009, 131021, 131026, 131051]; // that message can never arrive. With the rest, like a bad token or no money, it can once somebody fixes it

/** @type {Map<string, number>} by answer, how many of its messages arrived, for when it has to be sent again */
const arrived = new Map();

// ─── The API ─────────────────────────────────────────────────────────────────────────────────────

const settingsOf = ({ settings }) => {
  const all = { ...SETTINGS, ...settings };
  if (!all.phone_id) throw new Fatal('config.json has to say the id of the number, like "whatsapp": { "phone_id": "106540352242922" }');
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
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: body && JSON.stringify({ messaging_product: "whatsapp", ...body }),
  }).catch((error) => { throw new Error(`WhatsApp does not answer: ${error.message}`); });
  if (response.ok) return response;

  const { error = {} } = await response.json().catch(() => ({}));
  const said = String(error.error_data?.details ?? error.message ?? "something I do not understand").replaceAll(key, "[token]");
  throw Object.assign(new (LOST.includes(error.code) ? Fatal : Error)(`WhatsApp: ${cut(said, 300)} (${error.code ?? response.status})`), { code: error.code });
}

/** What the number does: it sends a message, or marks one as read. */
const post = (who, body, signal) => ask(who, `${settingsOf(who).phone_id}/messages`, { body, signal });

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

/** bridge/whatsapp/send */
export async function send({ to: { person }, text, id }, who) {
  const parts = split(text);
  for (let i = arrived.get(id) ?? 0; i < parts.length; i++) {
    await post(who, { recipient_type: "individual", recipient: person, type: "text", text: { body: parts[i] } });
    if (id) arrived.set(id, i + 1);
  }
  arrived.delete(id);
}
