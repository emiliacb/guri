/** How a bot reads a message. */
import { cut } from "./guri.js";

const QUOTED = 300; // characters of a message that another one answers, when a bot reads a channel
const BREAK = /\r\n|[\n\r\v\f\x85\u2028\u2029]/g;
/** What somebody wrote, for a bot. Only its first line can begin where the ones of guri do, so nothing in it passes for the head of another message. */
export const indented = (text) => text.replace(BREAK, "\n  ");
const headOf = ({ id, author, path, at, content, edited }, named) => [`${content.system ? "system" : author} in ${path}`, content.from && `sent from the channel ${content.from}`, new Date(at).toLocaleString("sv"), edited && edited.author !== author && `changed by ${edited.author}`, named && `message ${id}`, named && edited && `version ${edited.versions}`].filter(Boolean).join(", ");
/** What a bot reads of the message that another one answers. */
const quotedIn = ({ quoted }, named) => quoted ? `[It answers this message of ${headOf(quoted, named)}]\n${(named ? cut(quoted.content.text, QUOTED) : quoted.content.text).replace(/^/, "> ").replace(BREAK, "\n> ")}` : "[It answers a message that is not available]";
/** What was answered to the task that an agent offered on a message. */
const offeredIn = ({ content: { offer } }) => offer?.offered && offer.answer ? `\n[${offer.offered} offered ${offer.to} a task here: ${offer.answer.accepted ? "accepted" : "dismissed"}]` : "";
/** A message as a bot reads it. With `named` it also says its id, to change it. */
export const label = (message, named = false) => `[${headOf(message, named)}] ${message.content.sticker ? "sent a sticker, " : ""}${indented(message.content.text)}${message.content.quote ? `\n${quotedIn(message, named)}` : ""}${offeredIn(message)}${message.content.added ? `\n[Added by guri: ${message.content.added}]` : ""}`;
