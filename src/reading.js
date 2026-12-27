/** What a plugin that shows or sums up chats reads of them, and the models that it can ask to do it. */
import { sizesIn } from "./gateway.js";

const MOST = 50; // messages of each chat

/** @param {import("./guri.js").Guri} guri @returns {string[]} the models that spend a key of this guri, and not the account of a person */
export const keyModels = (guri) => guri.models.filter(({ agent, account }) => !agent && !account).map(({ name }) => name);

/** @param {import("./guri.js").Guri} guri */
export function readingPaths(guri) {
  return {
    "model/offered": {
      by: "plugin", help: "the models that it can ask with model/ask, each with whether guri has the key that it needs",
      run: () => keyModels(guri).map((name) => {
        const { key } = guri.paths.get(guri.models.find((one) => one.name === name).path);
        return { name, ready: !key || Boolean(guri.keys[key.name]) };
      }),
    },
    "chat/read": {
      by: "plugin", params: ["channels", "last"], help: "the last messages of those chats and the one that opened each, of the ones that who asks can read",
      run({ channels, last }, who) {
        const person = who.tool ? who.starter ?? who.person : who.person;
        const paths = who.tool ? guri.visible(who.bot, guri.channelPath(who.channel)) : guri.channels();
        const readable = new Map(paths.filter((path) => person && guri.isIn(person, path)).map((path) => [guri.channelId(path), path]));
        const chats = channels.map(Number).filter((id) => readable.has(id)).map((id) => ({ id, opening: guri.chats.openingOf(id)?.id })).filter(({ opening }) => opening);
        // What is not for everybody in a channel has a `child`, so whoever reads a summary can read all that it comes from.
        const found = guri.find(`m.id IN (SELECT id FROM (SELECT id, content, row_number() OVER (PARTITION BY channel ORDER BY id DESC) AS place FROM messages
          WHERE channel IN (SELECT value FROM json_each(?)) AND content ->> '$.text' IS NOT NULL AND content -> '$.child' IS NULL) WHERE place <= ? OR id IN (SELECT value FROM json_each(?)))`,
        JSON.stringify(chats.map(({ id }) => id)), Math.min(Number(last) || MOST, MOST), JSON.stringify(chats.map(({ opening }) => opening)));
        const messages = Map.groupBy(found, ({ channel }) => channel);
        return chats.map(({ id, opening }) => ({
          channel: id, opening,
          messages: (messages.get(id) ?? []).map(({ id, person, author, content: { text } }) => ({ id, person, author, text, images: sizesIn(text, guri.images) })),
        }));
      },
    },
  };
}
