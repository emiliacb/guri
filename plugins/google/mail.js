/** The mail of the person who asks, for the agents: https://developers.google.com/workspace/gmail/api/reference/rest */
import { asData, idOf, open } from "./api.js";
import { headerOf, readBody, withoutEntities } from "./mime.js";

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
const MAX_FOUND = 15;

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
