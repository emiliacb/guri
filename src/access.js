/** Who is in each channel, and what they can read there: the settings of a channel and the ones above, its bots, and how somebody gets in. */
import { Fatal, isGone } from "./db.js";
import { SETTINGS } from "./guri.js";
import { parentOf, pathAmong, whole, wrongPath } from "./places.js";

/** @param {import("./guri.js").Guri} guri */
export function createAccess(guri) {
  return {
    /** @returns {any} the value of the channel, or of the closest one above, and then the one of the `bot` */
    setting(name, channel, bot) {
      const value = (channel === "/" ? { ...guri.config.defaults, ...guri.config.agents?.[bot] } : guri.config.channels[channel])?.[name];
      if (value !== undefined) return value;
      return channel === "/" ? SETTINGS[name] : guri.setting(name, parentOf(channel), bot);
    },

    /** @returns {import("./guri.js").Member[] | undefined} the two agents of a private conversation, nothing if it is not one */
    pair(channel) {
      const agents = channel.split("/").slice(0, 2).map(guri.agent);
      return agents.length === 2 && agents.every(Boolean) ? agents : undefined;
    },

    /** The bots that read a channel. */
    botsIn: (channel) => guri.pair(channel)?.filter(({ model }) => model).map(({ name }) => name) ?? [...new Set([...guri.setting("bots", channel), ...guri.attention.subscribed()])].filter((bot) => guri.attention.gets(bot, channel)),
    /** A private channel has a key of its own, as locks.js says. */
    fenced: (path) => Boolean(guri.config.channels[path]?.private),
    byItself: (path) => guri.botsIn(path).length > 0,
    isPrivate: (path) => Boolean(guri.agent(path.split("/")[0]) || guri.setting("private", path)),
    /** The terminal and the private conversations are always there, even with nothing in them. */
    exists: (path) => Boolean(guri.pair(path) && !guri.pair(parentOf(path))) || guri.channels().includes(guri.placed(path)),
    /** A path as the channel that is there has it, or the one of a view. */
    placed: (path) => pathAmong([...guri.channels(), ...(guri.paths ? guri.views() : []).flatMap(({ channel }) => channel ?? [])], path), // config.json is read before the paths

    /** Whether that person can read and write in the channel. Being in one is being in the ones below. */
    isIn(name, path) {
      const pair = guri.pair(path);
      if (pair) return pair.some((agent) => agent.name === name) && !guri.people.isGuest(name) && guri.sessions.isTheirs(path, name);
      if (guri.sql("SELECT 1 FROM seen JOIN channels c ON c.id = channel WHERE agent = ? AND joined AND c.path = ?", name, path).length) return true;
      return path.includes("/") && !guri.config.channels[path]?.private && guri.isIn(name, parentOf(path));
    },

    /**
     * @param {string | number} target the id of a channel, also as the text of a number, or its path with or without a # before, or @name for the private conversation with that agent, or @name/trip for a channel inside it
     * @param {string} author
     * @returns {string} its path
     */
    pathOf(target, author) {
      if (typeof target !== "string" && typeof target !== "number") throw new Fatal("a channel is its name or its id", 400);
      if (typeof target === "number" || /^\d+$/.test(target)) {
        const known = guri.channelPath(Number(target));
        if (!known || isGone(known)) throw guri.people.missing(author, "that channel is not there anymore");
        return known;
      }
      const [name, ...inside] = target.startsWith("@") ? target.slice(1).split("/") : [""];
      const other = name.toLowerCase();
      const pairs = [`${other}/${author}`, `${author}/${other}`];
      const pair = pairs.find((candidate) => guri.channels().some((path) => `${path}/`.startsWith(`${candidate}/`))) ?? pairs[0];
      const path = guri.placed(whole(name ? [pair, ...inside].join("/") : target.replace(/^#/, "")));
      const isPage = guri.isPagePath(path);
      const wrong = !guri.channels().includes(path) && wrongPath(path, isPage);

      if (wrong) throw new Fatal(`"${target}" is not a valid ${isPage ? "page" : "channel"}: ${wrong}`);
      if (name && !guri.agent(other)) throw guri.people.missing(author, `there is nobody called ${name}`);
      return path;
    },

    /**
     * @param {string | number} target
     * @param {string} author
     * @param {boolean} [joining] they get in if they are not, unless it is private
     * @param {boolean} [isAdded] somebody who can adds them, also to a private one
     * @returns {number} the id of a channel that exists and they are in
     */
    enter(target, author, joining = false, isAdded = false) {
      const path = guri.pathOf(target, author);
      const inside = guri.isIn(author, path);

      if (!inside && !joining && guri.people.isGuest(author)) throw guri.people.missing(author);
      if (!inside && guri.agent(path.split("/")[0])) throw new Fatal(`#${path} is private`, 403);
      const hidden = path.split("/").map((_, i, names) => names.slice(0, i + 1).join("/")).find((one) => guri.isPrivate(one) && !guri.isIn(author, one) && !(isAdded && one === path)); // the one above, or it would say what is inside
      if (!inside && hidden && guri.exists(hidden)) throw new Fatal(`${/^\d+$/.test(target) ? "that channel" : `#${hidden}`} is private. Who made it, or an admin who is in it, can add people`, 403); // an id does not say its name
      if (!guri.exists(path)) throw new Fatal(`there is no channel #${path}`, 404);
      if (!inside && !joining) throw Object.assign(new Fatal(`you are not in #${path}`, 403), { join: path }); // a screen offers it
      if (!inside) guri.addMember(path, author);
      if (!guri.channels().includes(path)) queueMicrotask(() => guri.onChange()); // a private conversation that no screen knows until it is opened
      return guri.channelId(path);
    },

    join: (target, author, isAdded = false) => guri.enter(target, author, true, isAdded),

    addMember(path, name, joined = 1) {
      guri.attention.join(name, path);
      guri.sql("INSERT INTO seen (agent, channel, joined) VALUES (?1, ?2, ?3) ON CONFLICT (agent, channel) DO UPDATE SET joined = ?3", name, guri.channelId(path), joined);
      if (guri.sealed) guri.locks.settle();
      guri.onChange();
    },

    /**
     * What a bot can use to answer in a channel: only what everybody who reads the answer could read.
     * @returns {string[]} the paths
     */
    visible(bot, channel) {
      const places = guri.chats.placesOf(guri.channelId(channel)).map((place) => ({ place, people: guri.pair(place)?.filter(({ model }) => !model) ?? [] }));
      const canRead = (path) => places.every(({ place, people }) => path === place || (people.length ? people.every(({ name }) => guri.isIn(name, path)) : !guri.isPrivate(path) && guri.people.guestsRead(place, path)));
      return guri.channels().filter((path) => path === channel || (guri.botsIn(path).includes(bot) && canRead(path)));
    },
  };
}
