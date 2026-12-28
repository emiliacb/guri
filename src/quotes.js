/**
 * The messages that answer another one. Only its id is kept, in `quote`, so what is shown of it is always what it says now, and only to
 * who can read it. What quotes a message of another channel is the start of a thread: the subchannel where that message is answered.
 */
import { Fatal } from "./db.js";
import { pathFrom } from "./chats.js";

const SHOWN = 300; // characters of it that a screen gets

/** @param {import("./guri.js").Guri} guri */
export function createQuotes(guri) {
  const find = (id) => guri.find("m.id = ? AND m.content ->> '$.text' <> ''", Number(id))[0];
  /** @type {Map<number, number>} the message that each thread starts from, by its channel */
  const sources = new Map(guri.sql("SELECT m.channel, q.id FROM messages m JOIN messages q ON q.id = m.content ->> '$.quote' WHERE q.channel <> m.channel").map(({ channel, id }) => [channel, id]));

  /** Throws if a message of that channel cannot be quoted by that person. @returns {number} its id */
  function check(id, channel, person) {
    const message = find(id);
    if (message?.channel !== channel || message.content.child || message.at < guri.sessions.sinceOf(message.path, person)) throw new Fatal("there is no message with that id in this channel", 404);
    return message.id;
  }

  /** Whether everybody who reads a message can read the one that it quotes, because a bot can repeat there what it says. A guest only gets into the channels where they are. */
  function isForAll({ path, at }, { path: where, at: when }) {
    const since = guri.sessions.sinceOf(path);
    if (at < since && when >= since) return false;
    return path === where || guri.agents().every(({ name, model }) => model || !(guri.isPrivate(path) || guri.people.isGuest(name)) || !guri.isIn(name, where) || guri.isIn(name, path));
  }

  return {
    check,
    authorOf: (id) => find(id)?.author,
    /** A message with the one that it answers in `quoted`, for a bot. */
    whole(message) {
      if (!message.content.quote) return message;
      const quoted = find(message.content.quote);
      return { ...message, quoted: quoted && isForAll(quoted, message) ? quoted : undefined };
    },
    /** What a person sees of it, if it is one that `isSeen` says that they can read. Without it nobody knows whether it is gone or not theirs. */
    shown(id, isSeen) {
      const message = find(id);
      return message && isSeen(message) ? { id, channel: message.channel, author: message.author, at: message.at, text: message.content.text.slice(0, SHOWN) } : { id };
    },
    /** The messages that quote any of those. */
    of: (messages) => messages.length ? guri.sql("SELECT id, channel FROM messages WHERE content ->> '$.quote' IN (SELECT value FROM json_each(?))", JSON.stringify(messages.map(({ id }) => id))) : [],
    sourceOf: (channel) => sources.get(channel),
    /** Writes in the thread of a message of a channel, which is made with its first answer. In a private conversation it is a chat, and that answer is its goal. @returns {number} its channel */
    thread(text, { channel, author, quote, host, once }) {
      if (guri.people.isGuest(author)) throw new Fatal("a guest cannot start a thread: answer in the channel", 403);
      const id = check(quote, channel, author);
      const [known] = [...sources].find(([thread, source]) => source === id && guri.isIn(author, guri.channelPath(thread))) ?? [];
      const said = text.replace(/^\//, " /"); // it is not a command
      if (known) return guri.send(said, { channel: known, author, host, once }).channel;

      const above = guri.channelPath(channel);
      const words = text.replace(/\[image [^\]]*\]/g, "").trim();
      const place = { id: channel, path: above };
      if (guri.pair(above)) {
        guri.needAccounts(author, guri.botsIn(above));
        return guri.chats.ask(pathFrom(guri, above.split("/").slice(0, 2).join("/"), words), author, words || "Look at the image", { text: said, from: channel, quote: id, host, once, place });
      }
      const path = pathFrom(guri, above, words, "thread");
      const woken = guri.wakes(said, path, author, id);
      guri.needAccounts(author, woken);
      const made = guri.db.transaction(() => {
        const message = guri.dispatch({ channel: guri.create(path, author), author, content: { text: said, quote: id, once, host: guri.hosts.choose(host, author, place) } });
        guri.hosts.explain(message, author, host, woken[0]);
        return message.channel;
      })();
      guri.pump();
      return made;
    },
    /** A message was saved. */
    saved({ channel, content: { quote } }) {
      if (quote && find(quote)?.channel !== channel) sources.set(channel, quote);
    },
  };
}
