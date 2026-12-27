/**
 * The texts that people leave for later: messages with the time of the first one in `first`, which nobody answers until a plugin asks to
 * write them again, in the name of who left them. What is written has the id of the one that was left in `asked`: it is how guri knows that a
 * time was done. A plugin only reaches the ones of the channel that it has in its plugin.json, if no other one said it before.
 */
import { Fatal } from "./db.js";
import { mentionsOf } from "./guri.js";

/** @param {import("./guri.js").Guri} guri */
export function createLater(guri) {
  function channelOf(plugin) {
    const paths = guri.plugins.paths().filter(({ channel }) => channel);
    const mine = paths.find((one) => one.plugin === plugin)?.channel;
    if (!mine || paths.find(({ channel }) => channel === mine).plugin !== plugin) throw new Fatal(`the plugin ${plugin} has no channel of its own`, 403);
    return mine;
  }
  const find = (plugin, where = "TRUE", ...values) => guri.find(`c.path = ? AND m.content ->> '$.first' IS NOT NULL AND m.content ->> '$.stopped' IS NULL AND ${where}`, channelOf(plugin), ...values);
  const isBusy = (id) => [...guri.states.values()].some(({ turn, waiting }) => [...turn, ...waiting].some(({ content }) => content.asked === id));

  return {
    /** The ones of a person, or of everybody for a plugin that nobody asks. */
    list: (plugin, { person }) => find(plugin, "coalesce(?, m.author) = m.author", person ?? null),

    /** The bot that asks does it if the text names nobody, and it cannot make work one that it could not write to. */
    save(plugin, { text, first, every }, { person, bot, tool, host, work }) {
      const isLoop = work?.rows.some((row) => row.asks && (!row.person || row.content.asked));
      if (!person || guri.agent(person).model || isLoop) throw new Fatal("only a person can ask for something for later, and not what they left for later", 403);
      if (!text.trim() || text.startsWith("/")) throw new Fatal("write what to do, and not a command", 400);
      const path = channelOf(plugin);
      const channel = guri.exists(path) ? guri.join(path, person) : guri.create(path, person);
      const bots = guri.botsIn(path);
      const named = mentionsOf(text).filter((name) => bots.includes(name));
      const doers = named.length ? named : [bots.includes(bot) ? bot : bots[0]];
      const stranger = tool && doers.find((name) => name !== bot && !guri.canTalk(bot, name));
      if (stranger) throw new Fatal(`only a person can leave something for ${stranger}`, 403);
      return guri.dispatch({ channel, author: person, content: { text: named.length ? text : `@${doers[0]} ${text}`, first: new Date(first).toISOString(), every: String(every), host } });
    },

    stop(plugin, id, { person, bot, tool }) {
      const [message] = find(plugin, "m.id = ? AND m.author = ?", Number(id), person ?? null);
      if (!message) throw new Fatal(`you left nothing for later with the number ${id}`, 404);
      guri.amend(message, tool ? bot : person, { stopped: true });
      const [stopped] = guri.find("m.id = ?", message.id);
      guri.refreshViewOf(stopped.path);
      guri.onChange(stopped);
      return stopped;
    },

    /**
     * Writes one again in a new channel inside its own, unless that was done since that time or it is still being answered.
     * @returns {boolean} whether it did
     */
    again(plugin, { id, name, since }) {
      const [message] = find(plugin, "m.id = ?", Number(id));
      if (!message) throw new Fatal(`there is nothing for later with the number ${id}`, 404);
      const { path, channel, author, content: { text, host } } = message;
      if (isBusy(message.id) || guri.find("m.content ->> '$.asked' = ? AND m.at >= ?", message.id, Number(since)).length) return false;
      try {
        guri.readConfig(); // it may have been edited by hand
        const inside = `${path}/${name}`;
        // Together, so closing in the middle does not leave a channel without its message.
        guri.db.transaction(() => guri.dispatch({ channel: guri.create(guri.exists(inside) ? `${inside}-${message.id}` : inside, author), author, content: { text, asked: message.id, host } }))();
        guri.pump();
        return true;
      } catch (error) {
        guri.attention.fail(`"${text.split("\n")[0].slice(0, 60)}" failed: ${error.message}`, { channel, asked: message.id }); // with its id this time is done
        return false;
      }
    },
  };
}

/** @param {import("./guri.js").Guri} guri */
export function laterPaths(guri) {
  return {
    "later/list": { by: "plugin", help: "what people left for later in the channel of its view", run: (_, who) => guri.later.list(who.plugin, who) },
    "later/save": {
      by: "plugin", params: ["text?", "first", "every"], help: "leaving a text for later in the channel of its view, in the name of the person who asks",
      run: ({ text = "", ...times }, who) => guri.later.save(who.plugin, { text: String(text), ...times }, who),
    },
    "later/stop": { by: "plugin", params: ["id"], help: "stopping what the person who asks left for later", run: ({ id }, who) => guri.later.stop(who.plugin, id, who) },
    "later/again": { by: "plugin", params: ["id", "name", "since"], help: "writing what somebody left for later when its time comes, in their name and in a new channel", run: (input, { plugin }) => ({ done: guri.later.again(plugin, input) }) },
  };
}
