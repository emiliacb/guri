/**
 * The channel that a person gives to a plugin, so that it can write there when nobody asks it for anything, and read what that person keeps
 * for it. They are links of bridges.json, as the ones of the bridges, with plugin/<name> as their `bridge`. There is no key in them: a
 * program already proves which plugin it is, and each time guri looks at whether the person still gives it, so whoever reads the file gets nothing.
 */
import { isOff } from "./config.js";
import { Fatal } from "./db.js";

const PLUGIN = "plugin/";

/** @param {import("./guri.js").Guri} guri */
export function createGrants(guri) {
  const { bridges, plugins } = guri;
  const bridgeOf = (plugin) => PLUGIN + plugin;
  const isGrant = ({ bridge }) => bridge.startsWith(PLUGIN);
  const isOver = ({ bridge, person, channel }) => {
    const path = guri.channelPath(channel);
    return !plugins.names().includes(bridge.slice(PLUGIN.length)) || !guri.agent(person)?.password || !path || !guri.isIn(person, path);
  };

  const me = {
    /** The plugins that can be given one now. */
    takers: () => plugins.names().filter((name) => !isOff(name, guri.config) && plugins.about(name).uses.includes("plugin/write")),
    /** Deletes the ones that are over. Only ignored, they would come back with who left the channel, or with another plugin of the same name. */
    clean() {
      const isGone = (one) => isGrant(one) && isOver(one);
      if (bridges.read().links.some(isGone)) bridges.replaceLinks(isGone);
    },
    /** What a plugin has now. */
    of(plugin) {
      me.clean();
      return !me.takers().includes(plugin) ? [] : bridges.read().links.filter(({ bridge }) => bridge === bridgeOf(plugin)).map(({ person, channel }) => ({ person, channel }));
    },
    /** Throws if that person does not give it one. */
    need(plugin, person) {
      const grant = me.of(plugin).find((one) => one.person === person);
      if (!grant) throw new Fatal(`${person} does not let the plugin ${plugin} write in any channel`, 403);
      return grant;
    },
    give(plugin, person, channel) {
      if (!me.takers().includes(plugin)) throw new Fatal(`there is no plugin called ${plugin} that asks for a channel`, 404);
      const link = { bridge: bridgeOf(plugin), from: person, person, channel };
      bridges.replaceLinks((one) => one.bridge === link.bridge && one.person === person, link);
    },
    end: (plugin, person) => bridges.forget(person, bridgeOf(plugin)) ? `${plugin} cannot write for you anymore.` : `You gave no channel to ${plugin}.`,
    write(plugin, person, text) {
      const { channel } = me.need(plugin, person);
      if (!text.trim()) throw new Fatal("text is missing", 400);
      const author = `${plugin} (plugin)`; // no person or agent can have a name with a space
      guri.sql("INSERT OR IGNORE INTO agents (name, model) VALUES (?, '')", author);
      return guri.dispatch({ channel, author, content: { text, quiet: true } }).id;
    },
  };
  return me;
}
