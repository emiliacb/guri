/**
 * Talk with the bots by email, from any provider with IMAP and SMTP.
 *
 * The gateway asks for the mail, so nobody has to reach it. It only looks at one folder and changes nothing there: what it has read is
 * in email.json, in the folder of the data, and the core ignores an id that it already saved. proof.js says who wrote each one.
 */
import { join } from "node:path";
import { Fatal, readJson, writeWhole } from "guri";
import { addressFor, isAddress } from "./address.js";
import { openFolder } from "./imap.js";
import { decodeHeader, headerOf, idsOf, ownText, readContent, split, writeEmail } from "./mime.js";
import { check } from "./proof.js";
import { sendEmail } from "./smtp.js";

/** What "plugins.email" can change in config.json, besides "address", "imap", "smtp" and "authserv", which it needs. "user" is the address if it does not say it. */
const SETTINGS = { folder: "INBOX", seconds: 20, imap_port: 993, smtp_port: 465 };
const MAX_REFERENCES = 20;
const OWN = "<guri."; // how the ids of the answers start
const ANSWER = /^\s*(re|r|aw|antw|sv|vs|ref|res|rif|odp|ynt|fwd?|fw|wg|tr|rv|enc|i|vl|pd|回复|答复|回覆|转发|轉寄)\s*[::]/i; // the subject is of somebody else
const ALONE = /^(\/|guri-|[@#]\S+$)/i; // a command, a code or a place: guri reads them only with nothing around

function settingsOf(settings, key) {
  const missing = ["address", "imap", "smtp", "authserv"].filter((name) => !settings[name]?.length);
  if (missing.length) throw new Fatal(`Email needs ${missing.join(", ")}: write them in its page of the settings`);
  if (!key) throw new Fatal("the password of the mailbox is missing. Open the gateway again with --key, or with it in EMAIL_PASSWORD");
  const address = settings.address.toLowerCase();
  if (!isAddress(address)) throw new Fatal(`"${address}" is not an address`);
  return { ...SETTINGS, user: address, ...settings, address };
}

/** What an email says, as the core takes it. */
function messageOf(raw, whole, { from, id, place, refuse }) {
  const { headers } = split(raw);
  const { text: all, images, skipped } = readContent(raw, whole);
  const { text, cut } = ownText(all);
  const subject = decodeHeader(headerOf(headers, "subject") ?? "");
  const [answered = ""] = idsOf(headerOf(headers, "in-reply-to"));
  const thread = idsOf(headerOf(headers, "references"));
  const left = [
    cut && !answered.startsWith(OWN) && "what it quotes or forwards, which others can have written",
    skipped > 0 && `${skipped} ${skipped === 1 ? "attachment" : "attachments"}`,
    !whole && "its end, because it is too big",
  ].filter(Boolean);
  const alone = ALONE.test(text);
  const parts = alone ? [text] : [!answered && !ANSWER.test(subject) && subject, text, left.length && `[guri left out of this email ${left.join(", and ")}]`];

  return {
    id, from, name: from, place, refuse,
    text: parts.filter(Boolean).join("\n\n"),
    images: alone ? [] : images,
    to: { address: from, place, subject, references: [...(thread.length ? thread : [answered].filter(Boolean)), id].slice(-MAX_REFERENCES) },
  };
}

/** What bridge/email/image gives, while the email that has it is given to guri. */
const waiting = new Map();
export const image = ({ id }) => waiting.get(id).toString("base64");

/** bridge/email/open */
export async function open(_, { key, settings, dir, call, signal }) {
  const wanted = settingsOf(settings, key);
  const path = join(dir, "email.json");
  const place = [wanted.user, wanted.imap, wanted.folder].join(" ");
  let state = readJson(path);
  const save = (changes) => {
    state = { ...state, ...changes };
    writeWhole(path, JSON.stringify(state), 0o600);
  };
  const folder = await openFolder(wanted, key);

  /** @param {number} [since] what arrived before was attended already */
  async function attend(uid, since = 0) {
    const top = await folder.headers(uid);
    if (!top || top.arrived < since) return;
    const checked = check(top.raw, top.arrived, wanted);
    if ("refused" in checked) return console.error(`email: guri ignored one: ${checked.refused}`);
    const { raw, whole } = await folder.whole(uid) ?? {};
    if (raw) {
      const message = messageOf(raw, whole, checked);
      const images = message.images.map((_, i) => `${uid}/${i}`);
      images.forEach((id, i) => waiting.set(id, message.images[i]));
      await call("bridge/receive", { bridge: "email", ...message, images }).finally(() => images.forEach((id) => waiting.delete(id)));
    }
    return top.arrived;
  }

  signal.addEventListener("abort", folder.close);
  try {
    const last = folder.next - 1;
    if (state.place !== place) save({ place, validity: folder.validity, uid: last, at: Math.floor(Date.now() / 1_000) * 1_000 }); // the server says when one arrived in seconds
    if (state.validity !== folder.validity) {
      for (const uid of await folder.since(state.at)) if (uid <= last) await attend(uid, state.at);
      save({ validity: folder.validity, uid: last });
    }
    while (!signal.aborted) {
      for (const uid of await folder.after(state.uid)) save({ at: Math.max(state.at, await attend(uid) ?? 0), uid });
      await Bun.sleep(wanted.seconds * 1_000);
    }
  } finally { folder.close(); }
}

/** bridge/email/send. The same answer has always the same id, so a mailbox can tell that it is not a new one. */
export async function send({ to: { address: to, place, subject, references }, text, id = crypto.randomUUID() }, { key, settings }) {
  const wanted = settingsOf(settings, key);
  if (!isAddress(to)) throw new Fatal("email: that is not an address");
  const own = new Bun.CryptoHasher("sha256").update(`${references.at(-1)} ${id}`).digest("hex").slice(0, 32);
  await sendEmail(wanted, key, to, writeEmail({
    from: wanted.address, to, text, references,
    replyTo: place === undefined ? undefined : addressFor(wanted.address, place), // the From cannot be it: some servers change it, and others refuse the email
    id: `${OWN}${own}@${wanted.address.split("@")[1]}>`,
    subject: /^\s*re\s*:/i.test(subject) ? subject : `Re: ${subject}`,
  }));
}

/** GET /email/addresses */
export function addresses(_, { settings }) {
  return { options: settings.address ? [{
    name: "addresses", title: "Write to a channel", type: "text", value: addressFor(settings.address.toLowerCase(), "terminal"),
    help: "This one writes in #terminal. After the + goes the name of a channel or an agent, with a dot for each space, and another + before what is inside",
  }] : [] };
}
