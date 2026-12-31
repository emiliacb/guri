/** How a bot reads a message. */
import { cut } from "./guri.js";

const QUOTED = 300; // characters of a message that another one answers, when a bot reads a channel
const BREAK = /\r\n|[\n\r\v\f\x85\u2028\u2029]/g;
/** What somebody wrote, for a bot. Only its first line can begin where the ones of guri do, so nothing in it passes for the head of another message. */
export const indented = (text) => text.replace(BREAK, "\n  ");
const headOf = ({ id, author, path, at, content, edited }, named) => [`${content.system ? "system" : author} in ${path}`, content.outside && `through ${content.outside}`, content.from && `sent from the channel ${content.from}`, new Date(at).toLocaleString("sv"), edited && edited.author !== author && `changed by ${edited.author}`, named && `message ${id}`, named && edited && `version ${edited.versions}`].filter(Boolean).join(", ");
/** What a bot reads of the message that another one answers. */
const quotedIn = ({ quoted }, named) => quoted ? `[It answers this message of ${headOf(quoted, named)}]\n${(named ? cut(quoted.content.text, QUOTED) : quoted.content.text).replace(/^/, "> ").replace(BREAK, "\n> ")}` : "[It answers a message that is not available]";
/** What was answered to the task that an agent offered on a message. */
const offeredIn = ({ content: { offer } }) => offer?.offered && offer.answer ? `\n[${offer.offered} offered ${offer.to} a task here: ${offer.answer.accepted ? "accepted" : "dismissed"}]` : "";
/** A message as a bot reads it. With `named` it also says its id, to change it. */
export const label = (message, named = false) => `[${headOf(message, named)}] ${message.content.sticker ? "sent a sticker, " : ""}${indented(message.content.text)}${message.content.quote ? `\n${quotedIn(message, named)}` : ""}${offeredIn(message)}${message.content.added ? `\n[Added by guri: ${message.content.added}]` : ""}`;

const SHORT = 12; // characters. The words of a shorter text can be anywhere, so it is only a copy when it has the whole line
/** A text without others that were copied into it, as they were written or as label() writes them. */
export function cutOut(text, others) {
  const forms = new Set(others.toSorted((a, b) => b.length - a.length).flatMap((one) => [one, indented(one), one.replace(BREAK, "\n> ")].map((form) => form.trim())).filter(Boolean));
  const copyOf = (form) => form.length < SHORT ? `(?<=^(?:\\[[^\\]\\n]*\\] |> |  )?)${RegExp.escape(form)}(?=[ \\t]*$)` : `(?<![\\p{L}\\p{N}])${RegExp.escape(form)}(?![\\p{L}\\p{N}])`;
  return [...forms].reduce((rest, form) => rest.replace(new RegExp(copyOf(form), "gmu"), "[deleted]"), text);
}

/** What compacted a conversation, without some texts: the summary, and the answer and the tool that say it too. The rest stays as it is. */
export function cutIn(content, others) {
  const { start = content.after?.start, text, result } = content;
  if (!start) return content;
  const cut = (one) => cutOut(one, others);
  return { ...content, ...(content.start && { start: cut(content.start) }), ...(text && { text: cut(text) }), ...(result && { result: cut(result) }), ...(content.after && { after: { ...content.after, start: cut(start) } }) };
}
