/**
 * What each person has seen. There is no list of notifications: a notification is a message that somebody has not seen yet.
 * In schema.sql, the table seen has the last one of each channel, and alerts what each person wants to be told of.
 */
import { LEVELS } from "./alerts.js";
import { createAway } from "./away.js";
import { Fatal } from "./db.js";
import { ACK, mentionsOf } from "./guri.js";

const MAX_CHAIN = 50; // messages between what a person asked for and its answer

/** @param {import("./guri.js").Guri} guri */
export function createAttention(guri) {
  let counted = 0; // the last message that is in the table said
  const lastSeen = (person, channel) => guri.sql("SELECT s.message FROM seen s JOIN agents a ON a.id = s.agent WHERE a.name = ? AND s.channel IN (?, 0) ORDER BY s.channel DESC LIMIT 1", person, channel)[0]?.message ?? 0;

  /**
   * What is said in each channel, for one person: how many messages, when the last one was, how many of others they have not seen, and how
   * many of those say that something failed. Not seen is not said of a text for later or of a subchannel, which nobody has to read. They
   * have every channel: who shows it leaves out the ones where the person is not.
   */
  function countsOf(person) {
    const last = guri.lastId();
    guri.sql("INSERT OR REPLACE INTO said SELECT * FROM saying WHERE id > ?", counted);
    counted = last;
    return guri.sql(`
    WITH mine AS MATERIALIZED (SELECT c.id AS channel, a.id AS me, a.name, (SELECT message FROM seen WHERE agent = a.id AND channel IN (c.id, 0) ORDER BY channel DESC LIMIT 1) AS last FROM channels c JOIN agents a ON a.name = $person)
    SELECT channel AS id, count(*) AS count, max(at) AS last, sum(NOT quiet AND author <> me AND id > mine.last) AS unseen, sum(NOT quiet AND author <> me AND id > mine.last AND failed AND stopped IS NOT name) AS failed
    FROM said JOIN mine USING (channel) GROUP BY channel`, { person });
  }

  const mark = (person, channel, message) => guri.sql("INSERT INTO seen (agent, channel, message) SELECT id, ?, ? FROM agents WHERE name = ? ON CONFLICT (agent, channel) DO UPDATE SET message = max(message, excluded.message)", channel, message, person);

  const ownLevel = (person, path) => guri.sql("SELECT l.level FROM alerts l JOIN agents a ON a.id = l.agent JOIN channels c ON c.id = l.channel WHERE a.name = ? AND c.path = ?", person, path)[0]?.level;
  const levelOf = (person, path) => ownLevel(person, path) ?? usualOf(person, path);
  /** What a channel has while the person does not say another thing: the one of the channel above. */
  function usualOf(person, path) {
    const above = path.slice(0, path.lastIndexOf("/"));
    if (!guri.pair(path)) return path.includes("/") ? levelOf(person, above) : "mentions";
    return guri.pair(above) ? levelOf(person, above) : "all";
  }

  /** The messages that led to one, each one to the one before it in the list, up to the one of a person. */
  function causesOf({ content, read }) {
    const [message] = guri.find("m.id = ?", content.asked ?? read);
    return message ? [message, ...(message.person ? [] : causesOf(message))] : [];
  }
  /** Who asked for what a bot wrote: a person, also when the bots gave each other parts of it. */
  const askedBy = (message) => causesOf(message).slice(0, MAX_CHAIN).find(({ person }) => person)?.author;
  /** Whether a bot wrote it for another one, or for itself in another channel. */
  const isTask = (message) => !message.person && !message.content.system && guri.botsIn(message.path).some((bot) => (bot !== message.author || message.content.sent) && guri.asks(bot, message));

  /**
   * The only rule of what notifies a person, for the screens and for when none is open. It does not say if they have seen it already.
   * @param {string} person
   * @param {import("./guri.js").Message} message
   * @returns {"answer" | "failed" | "mention" | "new" | undefined} why it does, as alerts.js says it, or nothing
   */
  function reasonFor(person, message) {
    const { author, path, content: { text = "", system, failed, sent, child, first, asked, by, ended } } = message;
    if (!guri.isIn(person, path) || author === person || by === person) return undefined;
    if (!text.trim() || text.trim() === ACK || child || first || ended || (message.person && asked)) return undefined;
    const level = levelOf(person, path);
    const named = !system && mentionsOf(text).includes(person);
    if (level === "nothing" || (isTask(message) && !named) || guri.bridges.takes(message, person)) return undefined;
    if (!message.person && (!sent || failed) && askedBy(message) === person) return failed ? "failed" : "answer";
    if (named) return "mention";
    return level === "all" && !system ? "new" : undefined;
  }

  const api = {
    away: createAway(guri),
    /** Whether a screen of a person has a channel in front of them. */
    isLooking: (person, channel) => guri.screens(person).some(({ looking }) => looking === channel),
    reasonFor,
    causesOf,
    /** The person who asked for the first of the things that led to a message. */
    starterOf: (message) => message.person ? message.author : askedBy(message),
    /** Why the screens of a person have to tell them of a message, if they do: not of what they have seen or are looking at. */
    tell(person, id) {
      const [message] = guri.find("m.id = ?", id);
      return id > lastSeen(person, message.channel) && !api.isLooking(person, message.channel) ? reasonFor(person, message) : undefined;
    },

    levelOf,
    /** What a person chose for a channel, if they did, and what it has without that. */
    levels: (person, path) => ({ alerts: ownLevel(person, path), usual: usualOf(person, path) }),
    /** @param {string} level one of LEVELS, or nothing to have the usual one */
    setLevel(person, channel, level) {
      if (level && !Object.hasOwn(LEVELS, level)) throw new Fatal(`it can be ${Object.keys(LEVELS).join(", ")}, or empty for the usual one`);
      if (level) guri.sql("INSERT INTO alerts (agent, channel, level) SELECT id, ?, ? FROM agents WHERE name = ? ON CONFLICT (agent, channel) DO UPDATE SET level = excluded.level", channel, level, person);
      else guri.sql("DELETE FROM alerts WHERE channel = ? AND agent = (SELECT id FROM agents WHERE name = ?)", channel, person);
      guri.onChange();
    },

    /**
     * Saves in its channel that something that a person asked for did not end well, and nothing will try it again. A notice is lost when nobody looks.
     * @param {string} text
     * @param {{ channel: number, author?: string, asked?: number, [field: string]: any }} about the bot that says it, or the first one there, the message that asked for it, and the fields of a plugin
     */
    fail(text, { channel, author = guri.botsIn(guri.channelPath(channel)).find(guri.agent), ...cause }) {
      if (!author) return guri.onNotice(channel, text);
      guri.dispatch({ channel, author, content: { text, system: true, failed: true, sent: true, ...cause } }); // without `sent` it would end the turn that the bot is in
    },

    lastSeen,
    countsOf,
    unseen: (person) => new Map(countsOf(person).map(({ id, unseen }) => [id, unseen])),

    /** A person has a channel in front of them, up to a message. */
    see(person, channel, message) {
      const upTo = Math.min(Number(message) || 0, guri.lastId());
      if (upTo <= lastSeen(person, channel)) return;
      mark(person, channel, upTo);
      guri.onChange();
    },
    /** What is already there is not new for a person who has just been created. */
    start: (person) => guri.sql("INSERT OR IGNORE INTO seen (agent, channel, message) SELECT id, 0, ? FROM agents WHERE name = ? AND model IS NULL", guri.lastId(), person),
    /** The same for one who gets into a channel, and into the ones inside it where they were not. */
    join(person, path) {
      for (const one of guri.channelRows()) if (`${one.path}/`.startsWith(`${path}/`) && !guri.isIn(person, one.path)) mark(person, one.id, guri.lastId());
    },
  };
  return api;
}
