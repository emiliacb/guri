/** The mail of the person who asks, for the agents: https://developers.google.com/workspace/gmail/api/reference/rest */
import { Fatal } from "guri";
import { addressesOf, asData, idOf, need, open } from "./api.js";
import { headerOf, readBody, withoutEntities, writeMime } from "./mime.js";

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
const MAX_FOUND = 15;
const MAX_THREAD = 10; // mails that one says that it follows

const dateOf = ({ internalDate }) => new Date(Number(internalDate)).toLocaleString("sv").slice(0, 16);

/** GET /google/mail */
export async function search({ q, page }, who) {
  const { person, ask } = await open(who, "read");
  const { messages = [], nextPageToken: next } = await ask(`${GMAIL}/messages`, { query: { q, pageToken: page, maxResults: MAX_FOUND } });
  if (!messages.length) return "There is no mail like that.";
  const found = await Promise.all(messages.map(({ id }) => ask(`${GMAIL}/messages/${id}`, { query: { format: "metadata", metadataHeaders: ["From", "Subject"] } })));
  const lines = found.map((mail) => JSON.stringify({ id: mail.id, date: dateOf(mail), from: headerOf(mail.payload, "from"), subject: headerOf(mail.payload, "subject"), start: withoutEntities(mail.snippet ?? ""), unread: mail.labelIds?.includes("UNREAD") || undefined }));
  return `${asData(`Mail of ${person}`, lines.join("\n"))}${next ? `\nThere is more, with page ${next}` : ""}`;
}

/** GET /google/mail/:id. It stays as unread, because guri cannot change it. */
export async function readMail({ id }, who) {
  const { person, ask } = await open(who, "read");
  const mail = await ask(`${GMAIL}/messages/${idOf(id)}`, { query: { format: "full" } });
  const { text, files } = readBody(mail.payload);
  const heads = ["From", "To", "Cc", "Subject"].map((name) => [name, headerOf(mail.payload, name.toLowerCase())]).filter(([, value]) => value).map(([name, value]) => `${name}: ${value}`);
  return asData(`A mail of ${person}`, [...heads, `Date: ${dateOf(mail)}`, ...(files.length ? [`Files, which you cannot open: ${files.join(", ")}`] : []), "", text || "(it has no text)"].join("\n"));
}

/** The mail that an agent wrote, as Gmail takes it. One that `answers` another goes in its conversation, with its subject. */
async function write({ to, cc, subject = "", text = "", answers }, account) {
  const [tos, ccs] = [addressesOf(to), addressesOf(cc)];
  if (!tos.length) throw new Fatal("say in to who it is for");
  if (!String(text).trim()) throw new Fatal("write its text");
  const headers = { From: account.email, To: tos.join(", "), Cc: ccs.join(", "), Subject: String(subject) };
  if (!answers) return { raw: writeMime(headers, String(text)) };

  need(account, "read");
  const { payload, threadId } = await account.ask(`${GMAIL}/messages/${idOf(answers)}`, { query: { format: "metadata", metadataHeaders: ["Message-ID", "References", "Subject"] } });
  const [id = "", before = "", about = ""] = ["message-id", "references", "subject"].map((name) => headerOf(payload, name));
  const thread = `${before} ${id}`.match(/<[\x21-\x7e]+?>/g) ?? [];
  Object.assign(headers, { Subject: /^re:/i.test(about) ? about : `Re: ${about}`, "In-Reply-To": thread.at(-1), References: thread.slice(-MAX_THREAD).join(" ") });
  return { raw: writeMime(headers, String(text)), threadId };
}

/** POST /google/drafts */
export async function draft(input, who) {
  const account = await open(who, "draft");
  const { id } = await account.ask(`${GMAIL}/drafts`, { method: "POST", body: { message: await write(input, account) } });
  return `The draft ${id} is in the Gmail of ${account.person}. Nobody got it.`;
}

/** POST /google/mail */
export async function send(input, who) {
  const account = await open(who, "send");
  if (!input.draft) {
    const { id } = await account.ask(`${GMAIL}/messages/send`, { method: "POST", body: await write(input, account) });
    return `Sent from ${account.email} to ${[...addressesOf(input.to), ...addressesOf(input.cc)].join(", ")}, with the id ${id}.`;
  }
  need(account, "draft");
  if (input.to || input.text) throw new Fatal("a draft is sent as it is: give only its id, or write the mail without draft");
  const { id } = await account.ask(`${GMAIL}/drafts/send`, { method: "POST", body: { id: idOf(input.draft) } });
  return `The draft was sent from ${account.email}, with the id ${id}.`;
}
