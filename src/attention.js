/**
 * What each person has seen. There is no list of notifications: a notification is a message that somebody has not seen yet.
 * In schema.sql, the table seen has the last one of each channel, and alerts what each person wants to be told of.
 */
import { LEVELS } from "./alerts.js";
import { Fatal } from "./db.js";

/** @param {import("./guri.js").Guri} guri */
export function createAttention(guri) {
  /** @type {Map<string, { last: number, by: Map<number, number> }>} by person, how many are new in each channel, counted up to `last` */
  const counted = new Map();
  const lastSeen = (person, channel) => guri.sql("SELECT s.message FROM seen s JOIN agents a ON a.id = s.agent WHERE a.name = ? AND s.channel IN (?, 0) ORDER BY s.channel DESC LIMIT 1", person, channel)[0]?.message ?? 0;

  /** Without what nobody has to read: the text of a routine for later, and that there is a subchannel, which would tell it to who cannot see it. */
  const count = (person, after, channel = null) => guri.sql(`
    SELECT m.channel, count(*) AS count FROM messages m JOIN agents a ON a.name = $person
    WHERE m.id > $after AND ($channel IS NULL OR m.channel = $channel) AND m.author <> a.id AND m.content ->> '$.text' <> '' AND m.content ->> '$.child' IS NULL AND m.content ->> '$.first' IS NULL
      AND m.id > (SELECT s.message FROM seen s WHERE s.agent = a.id AND s.channel IN (m.channel, 0) ORDER BY s.channel DESC LIMIT 1)
    GROUP BY m.channel`, { person, after, channel });

  function mark(person, channel, message) {
    guri.sql("INSERT INTO seen (agent, channel, message) SELECT id, ?, ? FROM agents WHERE name = ? ON CONFLICT (agent, channel) DO UPDATE SET message = max(message, excluded.message)", channel, message, person);
    counted.get(person)?.by.delete(channel);
  }

  /** How many messages of others a person has not seen, by channel. It has every channel: who shows it leaves out the ones where they are not. */
  function unseen(person) {
    const known = counted.get(person) ?? { last: 0, by: new Map() };
    for (const { channel, count: more } of count(person, known.last)) known.by.set(channel, more + (known.by.get(channel) ?? 0));
    known.last = guri.lastId();
    counted.set(person, known);
    return known.by;
  }

  const ownLevel = (person, path) => guri.sql("SELECT l.level FROM alerts l JOIN agents a ON a.id = l.agent JOIN channels c ON c.id = l.channel WHERE a.name = ? AND c.path = ?", person, path)[0]?.level;
  const levelOf = (person, path) => ownLevel(person, path) ?? usualOf(person, path);
  /** What a channel has while the person does not say another thing: the one of the channel above. */
  function usualOf(person, path) {
    const above = path.slice(0, path.lastIndexOf("/"));
    if (!guri.pair(path)) return path.includes("/") ? levelOf(person, above) : "mentions";
    return guri.pair(above) ? levelOf(person, above) : "all";
  }

  return {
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
     * @param {{ channel: number, author?: string, asked?: number, routine?: number }} about the bot that says it, or the first one there, and the message that asked for it or the id of the routine
     */
    fail(text, { channel, author = guri.botsIn(guri.channelPath(channel)).find(guri.agent), ...cause }) {
      if (!author) return guri.onNotice(channel, text);
      guri.dispatch({ channel, author, content: { text, system: true, failed: true, sent: true, ...cause } }); // without `sent` it would end the turn that the bot is in
    },

    lastSeen,
    unseen,
    /** One was taken back, so all of them are counted again. */
    forget: () => counted.clear(),

    /** A person has a channel in front of them, up to a message. */
    see(person, channel, message) {
      const upTo = Math.min(Number(message) || 0, guri.lastId());
      if (upTo <= lastSeen(person, channel)) return;
      const known = unseen(person);
      mark(person, channel, upTo);
      const [left] = count(person, upTo, channel);
      if (left) known.set(channel, left.count);
      guri.onChange();
    },
    /** What is already there is not new for a person who has just been created. */
    start: (person) => guri.sql("INSERT OR IGNORE INTO seen (agent, channel, message) SELECT id, 0, ? FROM agents WHERE name = ? AND model IS NULL", guri.lastId(), person),
    /** The same for one who gets into a channel, and into the ones inside it where they were not. */
    join(person, path) {
      for (const one of guri.channelRows()) if (`${one.path}/`.startsWith(`${path}/`) && !guri.isIn(person, one.path)) mark(person, one.id, guri.lastId());
    },
  };
}
