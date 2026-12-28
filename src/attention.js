/**
 * What each person has seen. There is no list of notifications: a notification is a message that somebody has not seen yet.
 * In schema.sql, the table seen has the last one of each channel, and what each person wants to be told of there.
 */
import { LEVELS } from "./alerts.js";
import { createAway } from "./away.js";
import { Fatal, opens } from "./db.js";
import { ACK, mentionsOf } from "./guri.js";

export const MAX_CHAIN = 20; // times that agents wake each other, by a chat, a message or an @, before they ask the person

/** @param {import("./guri.js").Guri} guri */
export function createAttention(guri) {
  /** @type {Map<string, { last: number, by: Map<number, { count: number, last: number, unseen: number, failed: number }> }>} by person, what countsOf() found up to `last` */
  const counted = new Map();
  const lastSeen = (person, channel) => guri.sql("SELECT message FROM seen WHERE agent = ? AND channel IN (?, 0) AND message IS NOT NULL ORDER BY channel DESC LIMIT 1", person, channel)[0]?.message ?? 0;

  /**
   * What is said after a message in each channel, or in one. Of a text for later and of a subchannel nobody has to read anything, so they are not new.
   */
  const count = (person, after, channel = null) => guri.sql(`
    WITH said AS (SELECT m.channel, m.at, m.content ->> '$.failed' IS NOT NULL AND m.content ->> '$.by' IS NOT $person AS failed,
        m.author <> $person AND m.content ->> '$.child' IS NULL AND m.content ->> '$.first' IS NULL AND m.id > (SELECT s.message FROM seen s WHERE s.agent = $person AND s.channel IN (m.channel, 0) AND s.message IS NOT NULL ORDER BY s.channel DESC LIMIT 1) AS new
      FROM messages m WHERE m.id > $after AND ($channel IS NULL OR m.channel = $channel) AND m.content ->> '$.text' <> '')
    SELECT channel, count(*) AS count, max(at) AS last, count(*) FILTER (WHERE new) AS unseen, count(*) FILTER (WHERE new AND failed) AS failed FROM said GROUP BY channel`, { person, after, channel });

  /** How many messages each channel has, when the last one was, how many of others a person has not seen, and how many of those are failures. Only the new ones are counted each time. They have every channel: who shows it leaves out the ones where they are not. */
  function countsOf(person) {
    const { last: after, by } = counted.get(person) ?? { last: 0, by: new Map() };
    for (const { channel, last, ...more } of count(person, after)) {
      const had = by.get(channel) ?? { count: 0, unseen: 0, failed: 0 };
      by.set(channel, { last, count: had.count + more.count, unseen: had.unseen + more.unseen, failed: had.failed + more.failed });
    }
    counted.set(person, { last: guri.lastId(), by });
    return by;
  }

  /** They have seen a channel up to a message, so only what comes after it is new. */
  function mark(person, channel, message) {
    const known = countsOf(person).get(channel);
    guri.sql("INSERT INTO seen (agent, channel, message) VALUES (?, ?, ?) ON CONFLICT (agent, channel) DO UPDATE SET message = max(coalesce(message, 0), excluded.message)", person, channel, message);
    const [{ unseen, failed } = { unseen: 0, failed: 0 }] = count(person, message, channel);
    if (known) Object.assign(known, { unseen, failed });
  }

  /** What a bot gets of a channel, and the `since` of all: the closest channel that says it, in seen or in the bots of config.json. What a private one has comes from no other. */
  function subscriptionOf(bot, path) {
    const [own] = guri.sql("SELECT level, message AS since FROM seen JOIN channels c ON c.id = channel WHERE agent = ? AND c.path = ? AND level IS NOT NULL", bot, path);
    if (own) return own.level === "all" && guri.modelOf(bot)?.account ? { level: "mentions" } : own;
    const { bots, private: isPrivate } = guri.config.channels[path] ?? {};
    if (bots || isPrivate || !path.includes("/")) return { level: guri.setting("bots", path).includes(bot) ? "mentions" : "nothing" };
    return subscriptionOf(bot, path.slice(0, path.lastIndexOf("/")));
  }

  const ownLevel = (person, path) => guri.sql("SELECT level FROM seen JOIN channels c ON c.id = channel WHERE agent = ? AND c.path = ?", person, path)[0]?.level ?? undefined;
  const levelOf = (person, path) => ownLevel(person, path) ?? usualOf(person, path);
  /** What a channel has while the person does not say another thing: the one of the channel above. */
  function usualOf(person, path) {
    const above = path.slice(0, path.lastIndexOf("/"));
    if (!guri.pair(path)) return path.includes("/") ? levelOf(person, above) : "mentions";
    return guri.pair(above) ? levelOf(person, above) : "all";
  }

  /** The messages that led to one, each one to the one before it in the list, up to the one of a person. */
  function* causesOf({ content, read }) {
    const [message] = guri.find("m.id = ?", content.asked ?? read);
    if (!message) return;
    yield message;
    if (!message.person) yield* causesOf(message);
  }
  /** Who asked for what a bot wrote: a person, also when the bots gave each other parts of it. */
  function askedBy(message) {
    let left = MAX_CHAIN + 2; // so the notice of a chain that was too long still finds who asked for it
    for (const { person, author } of causesOf(message)) {
      if (person) return author;
      if (!--left) return undefined;
    }
  }
  /** Whether a bot wrote it for another one, or for itself in another channel. */
  const isAsked = (message) => !message.person && !message.content.system && guri.botsIn(message.path).some((bot) => (bot !== message.author || message.content.sent) && guri.asks(bot, message, true));
  /** Whether a bot wrote it only because it gets all that the others say, so it answers no person. */
  function isAside(message) {
    const [cause] = message.person ? [] : causesOf(message);
    return Boolean(cause) && !cause.person && !guri.asks(message.author, cause, true);
  }

  /** What a message says to a person of how a chat is, if it says something that they have to know. */
  function newsOf(person, { channel, content }) {
    const { end = {} } = content;
    if (opens({ content }) || end.reopened) return opens(guri.chats.openingOf(channel))?.to === person ? "asked" : undefined;
    return Object.entries({ done: "done", failed: "refused", questions: "question", came: "time" }).find(([is]) => end[is] !== undefined)?.[1];
  }

  /**
   * The only rule of what notifies a person, for the screens and for when none is open. It does not say if they have seen it already.
   * @param {string} person
   * @param {import("./guri.js").Message} message
   * @returns {"answer" | "failed" | "mention" | "new" | "asked" | "done" | "refused" | "question" | "time" | "added" | undefined} why it does, as alerts.js says it, or nothing
   */
  function reasonFor(person, message) {
    const { author, path, content: { text = "", system, failed, sent, child, first, asked, by, end, added } } = message;
    if (!guri.isIn(person, path) || author === person || by === person) return undefined;
    if (!text.trim() || (text.trim() === ACK && !end) || child || first || (message.person && asked)) return undefined;
    const level = levelOf(person, path);
    if (added === person && level !== "nothing") return "added";
    const named = !system && mentionsOf(text).includes(person);
    if (level === "nothing" || (isAsked(message) && !named) || guri.bridges.takes(message, person)) return undefined;
    const news = newsOf(person, message);
    if (message.person && news) return news;
    if (!message.person && (failed || (!sent && !isAside(message))) && askedBy(message) === person) return failed ? "failed" : news ?? "answer";
    if (named) return "mention";
    return level === "all" && !system ? "new" : undefined;
  }

  const api = {
    away: createAway(guri),
    /** Whether a screen of a person has a channel in front of them. */
    isLooking: (person, channel) => guri.screens(person).some(({ looking }) => looking === channel),
    reasonFor, causesOf,
    /** Whether agents led to a message so many times, without a person in between, that it wakes nobody. */
    isTooLong: (message) => [...causesOf(message).filter(({ person }) => !person).take(MAX_CHAIN)].length === MAX_CHAIN,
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
    /** The level of each bot in a channel, by its name. In a private conversation there is nothing to choose. */
    agentsIn: (path) => guri.pair(path) ? undefined : Object.fromEntries(guri.agents().filter(({ model }) => model).map(({ name }) => [name, subscriptionOf(name, path).level])),
    /** What says for a path whether each person is in it, by their name, as isIn(). Of a private one it only has the ones who are, because nobody can add another. */
    members() {
      const joined = Map.groupBy(guri.sql("SELECT agent, c.path FROM seen JOIN channels c ON c.id = channel WHERE joined"), ({ path }) => path);
      const people = guri.agents().filter(({ model }) => !model);
      const isIn = (name, path) => Boolean(joined.get(path)?.some(({ agent }) => agent === name)) || (path.includes("/") && !guri.fenced(path) && isIn(name, path.slice(0, path.lastIndexOf("/"))));
      return (path) => guri.pair(path) ? undefined : Object.fromEntries(people.map(({ name }) => [name, isIn(name, path)]).filter(([, is]) => is || !guri.isPrivate(path)));
    },
    /** Somebody who is in a channel adds another person, who could get into it alone. */
    add(channel, name, { by, isBot }) {
      const path = guri.channelPath(channel);
      const agent = guri.agent(name);
      if (!agent) throw new Fatal(`there is nobody called ${name}`, 404);
      if (agent.model) throw new Fatal(`${name} is an agent: choose what it gets there`, 400);
      if (guri.isPrivate(path)) throw new Fatal(`#${path} is private. Only the owner of guri can open it to others, in config.json`, 403);
      if (guri.isIn(name, path)) return `${name} is in ${path} already.`;
      guri.addMember(path, name);
      guri.dispatch({ channel, author: by, content: { text: `${by} added ${name}.`, system: true, added: name, ...(isBot && { sent: true }) } });
      return `Added ${name} to ${path}.`;
    },
    /** The bots that somebody subscribed to any channel. */
    subscribed: () => guri.sql("SELECT DISTINCT agent FROM seen JOIN agents ON name = agent WHERE level IS NOT NULL AND model IS NOT NULL").map(({ agent }) => agent),
    gets: (bot, path) => subscriptionOf(bot, path).level !== "nothing",
    /** The message after which a bot gets also the ones that do not name it. */
    allSince(bot, path) {
      const { level, since } = subscriptionOf(bot, path);
      return level === "all" ? since : Infinity;
    },
    /**
     * @param {string} name a person or a bot
     * @param {string} level one of LEVELS, or nothing to have the usual one
     */
    setLevel(name, channel, level) {
      if (level && !Object.hasOwn(LEVELS, level)) throw new Fatal(`it can be ${Object.keys(LEVELS).join(", ")}, or empty for the usual one`);
      const isBot = Boolean(guri.agent(name).model);
      if (isBot && level === "all" && guri.modelOf(name)?.account) throw new Fatal(`@${name} answers with the account of who asks, so in a channel it only gets the messages that name it`);
      // For a bot what is already there is not new, or it would answer it when guri opens again.
      guri.sql("INSERT INTO seen (agent, channel, level, message) VALUES (?, ?, ?, ?) ON CONFLICT (agent, channel) DO UPDATE SET level = excluded.level, message = coalesce(excluded.message, message)", name, channel, level || null, isBot ? guri.lastId() : null);
      if (guri.sealed) guri.locks.settle(); // a bot can read another channel now, or not anymore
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

    /** Says it once for each thing that a person asked, because several agents get there at the same time. */
    endChain(message) {
      const { id, channel, author } = message;
      const chain = [...causesOf(message)].at(-1).id;
      if (!guri.find("c.id = ? AND m.content ->> '$.chain' = ?", channel, chain).length) api.fail(`${MAX_CHAIN} turns of agents led to this one. Write to them if they have to go on`, { channel, author, asked: id, chain });
    },

    lastSeen,
    countsOf,
    unseen: (person) => new Map([...countsOf(person)].map(([channel, { unseen }]) => [channel, unseen])),
    /** One was taken back, so all of them are counted again. */
    forget: () => counted.clear(),

    /** A person has a channel in front of them, up to a message. */
    see(person, channel, message) {
      const upTo = Math.min(Number(message) || 0, guri.lastId());
      if (upTo <= lastSeen(person, channel)) return;
      mark(person, channel, upTo);
      guri.onChange();
    },
    /** What is already there is not new for a person who has just been created. */
    start: (person) => guri.sql("INSERT OR IGNORE INTO seen (agent, channel, message) SELECT name, 0, ? FROM agents WHERE name = ? AND model IS NULL", guri.lastId(), person),
    /** The same for one who gets into a channel, and into the ones inside it where they were not. */
    join(person, path) {
      for (const one of guri.channelRows()) if (`${one.path}/`.startsWith(`${path}/`) && !guri.isIn(person, one.path)) mark(person, one.id, guri.lastId());
    },
  };
  return api;
}
