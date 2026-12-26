/**
 * The messages that answer another one. Only its id is kept, in `quote`, so what is shown of it is always what it says now, and only to
 * who can read it.
 */
import { Fatal } from "./db.js";

const SHOWN = 300; // characters of it that a screen gets

/** @param {import("./guri.js").Guri} guri */
export function createQuotes(guri) {
  const find = (id) => guri.find("m.id = ? AND m.content ->> '$.text' <> ''", Number(id))[0];

  return {
    /** Throws if a message of that channel cannot be quoted. @returns {number} its id */
    check(id, channel) {
      const message = find(id);
      if (message?.channel !== channel || message.content.child || message.content.ended) throw new Fatal("there is no message with that id in this channel", 404);
      return message.id;
    },
    authorOf: (id) => find(id)?.author,
    /** A message with the one that it answers in `quoted`, for a bot. */
    whole: (message) => message.content.quote ? { ...message, quoted: find(message.content.quote) } : message,
    /** What a person sees of it, if they can read the channels that `reads` says. Without it nobody knows whether it is gone or not theirs. */
    shown(id, reads) {
      const message = find(id);
      return message && reads(message.channel) ? { id, channel: message.channel, author: message.author, text: message.content.text.slice(0, SHOWN) } : { id };
    },
    /** The messages that quote any of those. */
    of: (messages) => messages.length ? guri.sql("SELECT id, channel FROM messages WHERE content ->> '$.quote' IN (SELECT value FROM json_each(?))", JSON.stringify(messages.map(({ id }) => id))) : [],
  };
}
