/**
 * The channel that a person gives to a plugin, so that it can write there when nobody asks it for anything, and read what that person keeps
 * for it. They are links of bridges.json, as the ones of the bridges, with plugin/<name> as their `bridge`. There is no key in them: a
 * program already proves which plugin it is, and each time guri looks at whether the person still gives it, so whoever reads the file gets nothing.
 */
import { isOff } from "./config.js";
import { Fatal } from "./db.js";
import { placeName } from "./rows.js";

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

/** @param {import("./guri.js").Guri} guri */
export function grantsPaths(guri) {
  return {
    "bridge/receive": {
      by: "plugin", params: ["bridge", "from", "id?", "name?", "text?", "images?", "sticker?", "to?", "refuse?"], help: "giving guri what people write from another service",
      async run({ bridge, ...message }, { plugin, signal }) {
        if (!guri.bridges.names().includes(bridge) || guri.plugins.ownerOf(`bridge/${bridge}/open`) !== plugin) throw new Fatal(`the plugin ${plugin} does not open the bridge ${bridge}`, 403);
        await guri.bridges.receive(bridge, message, signal);
        return {};
      },
    },
    "plugin/channels": { by: "plugin", help: "the channels that people gave it", run: (_, { plugin }) => guri.grants.of(plugin) },
    "plugin/write": { by: "plugin", params: ["person", "text"], help: "writing in the channel that a person gave it, signed as the plugin", run: ({ person, text }, { plugin }) => ({ id: guri.grants.write(plugin, person, String(text)) }) },
    "PUT /plugins/:name/channel": {
      by: "person", params: ["name", "channel"], help: "let a plugin write in a channel, signed as itself, until you end it. It also reads the secrets that you gave it",
      run({ name, channel }, { person }) {
        const id = guri.enter(channel, person);
        guri.grants.give(name, person, id);
        return { text: `${name} writes in ${placeName(guri, guri.channelPath(id), person)} now.` };
      },
    },
    "DELETE /plugins/:name/channel": { by: "person", params: ["name"], help: "end what you let a plugin write", run: ({ name }, { person }) => ({ text: guri.grants.end(name, person) }) },
  };
}
