/**
 * What a plugin reads and writes of the channels for who asks. In the channel of its view, the one that its plugin.json has, and in the ones
 * inside it, each one can have one kept text: a message that is saved whole over what was read, with in `upto` the last message that it has.
 */
import { Fatal } from "./db.js";
import { sizesIn } from "./gateway.js";

/** @param {import("./guri.js").Guri} guri @returns {string} the one of a plugin, if no other one said it before */
export function channelOf(guri, plugin) {
  const paths = guri.plugins.paths().filter(({ channel }) => channel);
  const mine = paths.find((one) => one.plugin === plugin)?.channel;
  if (typeof mine !== "string" || mine.includes("/") || paths.find(({ channel }) => channel === mine).plugin !== plugin) throw new Fatal(`the plugin ${plugin} has no channel of its own`, 403);
  return mine;
}

/** @param {import("./guri.js").Guri} guri */
export function ownPaths(guri) {
  const personOf = ({ tool, starter, person }) => tool ? starter ?? person : person;
  const textsOf = (...channels) => guri.find("c.id IN (SELECT value FROM json_each(?)) AND m.content ->> '$.text' <> ''", JSON.stringify(channels));

  /** The ones that who asks can read: for a bot, only what everybody who reads its answer could read too. */
  function seen(who) {
    const root = channelOf(guri, who.plugin);
    const paths = who.tool ? guri.visible(who.bot, guri.channelPath(who.channel)) : guri.channels();
    const person = personOf(who);
    return paths.filter((path) => `${path}/`.startsWith(`${root}/`) && person && guri.isIn(person, path));
  }

  return {
    "own/read": {
      by: "plugin", help: "the channel of its view and the ones inside it, with their texts, that who asks can read",
      run(_, who) {
        const pages = seen(who).sort().map((path) => ({ id: guri.channelId(path), path }));
        const texts = Map.groupBy(textsOf(...pages.map(({ id }) => id)), ({ channel }) => channel);
        const archived = new Set(guri.channelRows().filter(({ status }) => status === "archived").map(({ path }) => path));
        const goneOf = (path) => path.split("/").map((_, i, names) => names.slice(0, i + 1).join("/")).slice(1).find((one) => archived.has(one)); // the root is never gone
        return pages.map(({ id, path }) => ({
          id, path, ...(goneOf(path) && { gone: guri.channelId(goneOf(path)), goneAt: goneOf(path) }), bots: guri.botsIn(path), was: guri.logOf("channels", id).flatMap((one) => one.was.name ?? []),
          messages: (texts.get(id) ?? []).map(({ id, author, person, at, edited, content: { text, system, child, first, from, upto } }) => ({ id, author, person, at, edited, content: { text, system, child, first, from, upto }, images: sizesIn(text, guri.images) })),
        }));
      },
    },
    "own/open": {
      by: "plugin", params: ["name?", "inside?"], help: "get the person who asks in the channel of its view, or in a new or old one inside it",
      run({ name, inside }, who) {
        const root = channelOf(guri, who.plugin);
        const person = personOf(who);
        const home = guri.exists(root) ? guri.join(root, person) : guri.create(root, person);
        if (name === undefined) return { id: home };
        const above = inside ? guri.pathOf(inside, person) : root;
        if (!`${above}/`.startsWith(`${root}/`)) throw new Fatal(`that is not inside #${root}`, 400); // before entering, which would leave the person in it
        if (inside) guri.enter(inside, person);
        const path = `${above}/${String(name).trim().toLowerCase()}`;
        const made = !guri.exists(path);
        return { id: made ? guri.create(path, person, who.tool ? who.bot : person) : guri.join(path, person), path, made };
      },
    },
    "own/keep": {
      by: "plugin", params: ["channel", "text", "parts", "versions", "upto"], help: "save the text of one of those channels, over the messages that had what was read",
      run({ channel, text, parts, versions, upto }, who) {
        const path = seen(who).find((one) => guri.channelId(one) === Number(channel));
        if (!path) throw new Fatal("there is no channel like that", 404);
        const by = who.tool ? who.bot : who.person;
        const all = textsOf(Number(channel));
        const read = all.filter(({ id }) => parts.includes(id)).sort((a, b) => parts.indexOf(a.id) - parts.indexOf(b.id));
        const [message] = read;
        const isNewer = !parts.length && all.some(({ content }) => content.upto !== undefined); // another one saved the first text meanwhile
        if (isNewer || read.length !== parts.length) throw new Fatal("somebody changed it since you read it", 409);
        if (!message) return { id: guri.dispatch({ channel: Number(channel), author: by, content: { text: String(text), upto: 0, quiet: true, ...(who.tool && { sent: true }) } }).id };
        const whole = guri.edit(message, { text: read.map(({ content }) => content.text).join("\n\n"), from: versions, by: read.at(-1).author }); // so what was in more than one message is in its versions too
        guri.edit(whole, { text: String(text), from: whole.edited?.versions ?? 1, by });
        const [saved] = guri.find("m.id = ?", message.id);
        guri.save({ ...saved, content: { ...saved.content, upto: Math.max(message.id, upto), quiet: true } });
        return { id: message.id };
      },
    },
  };
}
