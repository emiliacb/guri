/**
 * What a plugin reads and writes of the channels for who asks. In the channel of its view, the one that its plugin.json has, and in the ones
 * inside it, each one can have one kept text: a message that is saved whole over what was read, with in `upto` the last message that it has.
 * `marks` has the ids that were written in its blocks since somebody saved it, which who is writing it did not see.
 * Who saves it without a change, or verifies it, says that all of it is right.
 * Of the chats of others, only their last messages, and it keeps in the one that opened each the sentence that says what it does.
 */
import { blockOf, isId, markBlock, withIds } from "./blocks.js";
import { Fatal } from "./db.js";
import { deleteChannel, empty } from "./deleting.js";
import { sizesIn } from "./gateway.js";
import { placeName } from "./rows.js";

/** @param {import("./guri.js").Guri} guri @returns {string[]} the models that spend a key of this guri, and not the account of a person */
export const keyModels = (guri) => guri.models.filter(({ agent, account }) => !agent && !account).map(({ name }) => name);

/** What the key of a model is called, and the section of the settings where it goes, while guri does not have it. @param {import("./guri.js").Guri} guri */
export function missingKey(guri, model) {
  const { key, plugin } = guri.paths.get(guri.models.find(({ name }) => name === model)?.path) ?? {};
  return key && !guri.keys[key.name] ? { title: key.title, to: `plugins/${plugin}` } : undefined;
}

/** @param {import("./guri.js").Guri} guri @returns {string} the one of a plugin, if no other one said it before */
export function channelOf(guri, plugin) {
  const paths = guri.plugins.paths().filter(({ channel }) => channel);
  const mine = paths.find((one) => one.plugin === plugin)?.channel;
  if (typeof mine !== "string" || mine.includes("/") || paths.find(({ channel }) => channel === mine).plugin !== plugin) throw new Fatal(`the plugin ${plugin} has no channel of its own`, 403);
  return mine;
}

/** @param {import("./guri.js").Guri} guri */
export function readingPaths(guri) {
  const personOf = ({ tool, starter, person }) => tool ? starter ?? person : person;
  const textsOf = (...channels) => guri.find("c.id IN (SELECT value FROM json_each(?)) AND (m.content ->> '$.text' <> '' OR m.content ->> '$.upto' IS NOT NULL)", JSON.stringify(channels));

  /** The paths that who asks can read: for a bot, only what everybody who reads its answer could read too. */
  function readable(who) {
    const paths = who.tool ? guri.visible(who.bot, guri.channelPath(who.channel)) : guri.channels();
    const person = personOf(who);
    return paths.filter((path) => person && guri.isIn(person, path));
  }

  /** The ones of them that are in the channel of its view. */
  function seen(who) {
    const root = channelOf(guri, who.plugin);
    return readable(who).filter((path) => `${path}/`.startsWith(`${root}/`));
  }

  function verifiedOf(id) {
    const { by, at } = guri.logOf("messages", id).findLast(({ was }) => "verified" in was);
    return { by, at };
  }
  const lineOf = ({ id, author, person, at, edited, content: { text, system, child, first, from, upto, marks, verified, data } }) =>
    ({ id, author, person, at, edited, content: { text, system, child, first, from, upto, marks, data }, images: sizesIn(text, guri.images), ...(verified && { verified: verifiedOf(id) }) });

  function pathOwn(channel, who) {
    const path = seen(who).find((one) => guri.channelId(one) === Number(channel));
    if (!path) throw new Fatal("there is no channel like that", 404);
    return path;
  }

  /** One of them that who asks for it can write in, also through a bot that does not read there. */
  function placeIn(channel, who) {
    const path = guri.channelPath(Number(channel));
    if (!path || !`${path}/`.startsWith(`${channelOf(guri, who.plugin)}/`) || !guri.isIn(personOf(who), path)) throw new Fatal("there is no channel like that", 404);
    return path;
  }
  function withData(channel, id, who) {
    placeIn(channel, who);
    const [message] = guri.find("m.id = ? AND m.channel = ?", Number(id), Number(channel));
    if (!message?.content.data) throw new Fatal("there is no message like that", 404);
    return message;
  }

  const authorOf = (who) => who.tool ? who.bot : who.person;

  /** What a plugin attached in the conversations that who asks can read now. `data` is only for that plugin. */
  function attachedTo(who, id) {
    const channels = JSON.stringify(readable(who).map((path) => guri.channelId(path)));
    return guri.find("m.channel IN (SELECT value FROM json_each(?1)) AND m.content ->> '$.attaches' = 1 AND (?2 IS NULL OR m.id = ?2)", channels, id ?? null)
      // One whose key is not open has none, and what is older than the name of a person was of who had it before.
      .filter(({ path, at, content }) => content.attached?.plugin === who.plugin && at >= guri.sessions.sinceOf(path, personOf(who)));
  }
  const attachmentOf = (message, who) => {
    const { id, channel, path, at, content: { attached } } = message;
    return { id, channel, place: placeName(guri, path, personOf(who)), at, asked: attached.asked, data: attached.data };
  };
  function oneAttached(id, who) {
    const [message] = Number.isSafeInteger(Number(id)) ? attachedTo(who, Number(id)) : [];
    if (!message) throw new Fatal("there is nothing like that in the conversations that you can read", 404);
    return message;
  }
  /** One that who asks asked for, also if they cannot read its conversation anymore. */
  function ownAttached(id, who) {
    const person = personOf(who);
    const [message] = guri.find("m.id = ? AND m.content ->> '$.attaches' = 1", Number(id));
    if (message?.content.attached?.plugin === who.plugin && message.content.attached.asked === person && message.at >= guri.sessions.sinceOf(message.path, person)) return message;
    oneAttached(id, who); // who cannot read it does not learn that it is there
    throw new Fatal("only who asked for it can stop sharing it", 403);
  }
  const verify = (message, who) => guri.amend(message, authorOf(who), { verified: Date.now() });

  /** The ones of those channels that who asks can read and are chats, with the message that opened each one. Not the ones between people: what reads them sends their messages to a model. */
  function chatsOf(channels, who) {
    const ids = new Set(readable(who).map((path) => guri.channelId(path)));
    return channels.map(Number).filter((id) => ids.has(id)).map((id) => ({ id, opening: guri.chats.openingOf(id)?.id })).filter(({ id, opening }) => opening && guri.botsIn(guri.channelPath(id)).length);
  }

  return {
    "own/read": {
      by: "plugin", help: "the channel of its view and the ones inside it, with their texts, that who asks can read",
      run(_, who) {
        const mine = new Set(seen(who));
        const depth = ({ path }) => path.split("/").length;
        const rows = guri.channelRows();
        const pages = rows.filter(({ path }) => mine.has(path)).sort((a, b) => depth(a) - depth(b)); // in the order that the person gives them, or by name
        const texts = Map.groupBy(textsOf(...pages.map(({ id }) => id)), ({ channel }) => channel);
        const archived = new Set(rows.filter(({ status }) => status === "archived").map(({ path }) => path));
        const goneOf = (path) => path.split("/").map((_, i, names) => names.slice(0, i + 1).join("/")).slice(1).find((one) => archived.has(one)); // the root is never gone
        return pages.map(({ id, path }) => ({
          id, path, ...(goneOf(path) && { gone: guri.channelId(goneOf(path)), goneAt: goneOf(path) }), bots: guri.botsIn(path), was: guri.logOf("channels", id).flatMap((one) => one.was.name ?? []),
          messages: (texts.get(id) ?? []).map(lineOf),
        }));
      },
    },
    "own/open": {
      by: "plugin", params: ["name", "inside?", "mine?"], help: "get the person who asks in a new or old channel inside the one of its view. With mine a new one is only of that person: nobody else joins it, no bot reads it, and who gets their name after they lose their access is not in it",
      run({ name, inside, mine }, who) {
        const root = channelOf(guri, who.plugin);
        const person = personOf(who);
        const above = inside ? guri.pathOf(inside, person) : root;
        const isApart = mine || guri.members.onlyOf(above) === person;
        if (isApart) guri.channelId(root); // it is there, but nobody joins it: where channels start private, only the first one could
        else if (guri.exists(root)) guri.join(root, person);
        else guri.create(root, person);
        if (!`${above}/`.startsWith(`${root}/`)) throw new Fatal(`that is not inside #${root}`, 400); // before entering, which would leave the person in it
        if (inside) guri.enter(inside, person);
        const path = guri.pathOf(`${above}/${String(name).trim()}`, person);
        const made = !guri.exists(path);
        if (made && mine) {
          guri.readConfig();
          guri.saveConfig(guri.config = { ...guri.config, channels: { ...guri.config.channels, [path]: { private: true, bots: [], only: person } } }); // before the channel is there, or it would be open to others meanwhile
          guri.addMember(path, person);
          return { id: guri.channelId(path), path, made };
        }
        return { id: made ? guri.create(path, person, who.tool ? who.bot : person) : guri.join(path, person), path, made };
      },
    },
    "own/keep": {
      by: "plugin", params: ["channel", "text?", "parts", "versions", "upto"], help: "save the text of one of those channels, over the messages that had what was read",
      run({ channel, text, parts, versions, upto }, who) {
        const path = pathOwn(channel, who);
        if (typeof text !== "string") throw new Fatal("text is missing", 400);
        const by = authorOf(who);
        const all = textsOf(Number(channel));
        const read = all.filter(({ id }) => parts.includes(id)).sort((a, b) => parts.indexOf(a.id) - parts.indexOf(b.id));
        const [message] = read;
        const isNewer = !parts.length && all.some(({ content }) => content.upto !== undefined); // another one saved the first text meanwhile
        if (isNewer || read.length !== parts.length) throw new Fatal("somebody changed it since you read it", 409);
        if (!message) return { id: guri.dispatch({ channel: Number(channel), author: by, content: { text, upto: 0, quiet: true, ...(who.tool && { sent: true }) } }).id };
        const [had, marks] = [read.map(({ content }) => content.text).filter(Boolean).join("\n\n"), read.flatMap(({ content }) => content.marks ?? [])];
        const now = withIds(text, had, marks);
        const whole = guri.edit(message, { text: had, from: versions, by: read.at(-1).author, person: personOf(who), page: true }); // so what was in more than one message is in its versions too
        if (guri.edit(whole, { text: now, from: whole.edited?.versions ?? 1, by, person: personOf(who), page: true }) === whole) verify(whole, who); // the same text has no version of its own
        guri.alter(message.id, { upto: Math.max(message.id, message.content.upto ?? 0, upto), marks: marks.filter((id) => !blockOf(text, id) && blockOf(now, id)), quiet: true });
        guri.refreshViewOf(path);
        return { id: message.id };
      },
    },
    "own/put": {
      by: "plugin", params: ["channel", "text", "data"], help: "write a message in one of those channels, with what the plugin keeps in it. It is of the person who asks, also through a bot, and no bot answers it",
      run({ channel, text, data }, who) {
        placeIn(channel, who);
        return { id: guri.dispatch({ channel: Number(channel), author: personOf(who), content: { text: String(text), data, quiet: true } }).id };
      },
    },
    "own/move": {
      by: "plugin", params: ["channel", "id", "to"], help: "take one of the messages with data to another of those channels",
      run({ channel, id, to }, who) {
        const message = withData(channel, id, who);
        const path = placeIn(to, who);
        if (Number(to) === message.channel) return { id: message.id };
        const moved = guri.db.transaction(() => { // written again and not moved: the seal of a message is of its channel
          const saved = guri.save({ channel: Number(to), author: message.author, content: message.content });
          empty(guri, message);
          return saved;
        })();
        guri.refreshViewOf(path);
        return { id: moved.id };
      },
    },
    "own/drop": {
      by: "plugin", params: ["channel", "id"], help: "delete one of the messages with data",
      run({ channel, id }, who) {
        const message = withData(channel, id, who);
        empty(guri, message);
        guri.refreshViewOf(guri.channelPath(message.channel));
        return {};
      },
    },
    "own/delete": {
      by: "plugin", params: ["channel"], help: "delete one of the channels inside the one of its view, with all that was said in it. What it has inside goes one level up",
      async run({ channel }, who) {
        const path = pathOwn(channel, who);
        if (path === channelOf(guri, who.plugin)) throw new Fatal("there is no channel like that", 404);
        await deleteChannel(guri, Number(channel), authorOf(who));
        return {};
      },
    },
    "own/mark": {
      by: "plugin", params: ["channel", "parts", "source", "nth", "id"], help: "write the id of a block at its end, for a link to it. It is no version of the text, and nobody says that it is right with it",
      run({ channel, parts, source, nth, id }, who) {
        const path = pathOwn(channel, who);
        if (!isId(id)) throw new Fatal("an id has only letters, numbers and -", 400);
        const read = textsOf(Number(channel)).filter((one) => parts.includes(one.id)).sort((a, b) => parts.indexOf(a.id) - parts.indexOf(b.id));
        let left = Number(nth);
        for (const message of read) {
          const found = markBlock(message.content.text, { source, nth: left, id });
          left = found.left;
          if (left !== undefined) continue;
          if (found.id !== id) break; // another link gave it another one
          if (found.text !== message.content.text) {
            guri.alter(message.id, { text: found.text, marks: [...message.content.marks ?? [], id] });
            guri.refreshViewOf(path);
          }
          return {};
        }
        throw new Fatal("somebody changed it since you read it", 409);
      },
    },
    "own/verify": {
      by: "plugin", params: ["channel", "id", "versions"], help: "say that the text of one of those channels is right, if it still has the versions that were read",
      run({ channel, id, versions }, who) {
        const path = pathOwn(channel, who);
        const message = textsOf(Number(channel)).find((one) => one.id === id);
        if (!message || (message.edited?.versions ?? 1) !== versions) throw new Fatal("somebody changed it since you read it", 409);
        verify(message, who);
        guri.refreshViewOf(path);
        return {};
      },
    },
    "attached/put": {
      by: "plugin", params: ["name", "about", "does", "path", "data"], help: "attach something in the conversation where it is asked for, which everybody there sees, with a button: does is open or save, and path, one of its own, gets the id of the message",
      run({ name, about, does, path, data }, who) {
        if (guri.paths.get(path)?.plugin !== who.plugin || !["open", "save"].includes(does)) throw new Fatal("the button is of a path of the plugin, and opens or saves", 400);
        const person = personOf(who);
        // A chat between two agents is read by no person: it goes where the person asked for it.
        const place = guri.chats.placesOf(who.channel).find((one) => guri.isIn(person, one));
        if (!place) throw new Fatal("there is no conversation of yours to attach it in", 403);
        const attached = { plugin: who.plugin, about: String(about), does, path, data, asked: person };
        const message = guri.dispatch({ channel: guri.channelId(place), author: authorOf(who), content: { text: String(name), attaches: true, attached, quiet: true, sent: true } });
        return { id: message.id, place: placeName(guri, place, person) };
      },
    },
    "attached/list": {
      by: "plugin", help: "what it attached in the conversations that who asks can read, each with its id, where it is and its data",
      run: (_, who) => attachedTo(who).map((message) => attachmentOf(message, who)),
    },
    "attached/read": {
      by: "plugin", params: ["id"], help: "one of those, if who asks can read its conversation now",
      run: ({ id }, who) => attachmentOf(oneAttached(id, who), who),
    },
    "attached/asked": {
      by: "plugin", help: "what it attached for who asks in conversations that they cannot read anymore, each with its id and its data",
      run(_, who) {
        const person = personOf(who);
        const read = new Set(readable(who));
        return guri.find("m.content ->> '$.attaches' = 1") // an encrypted one says who asked only once it is read
          .filter(({ path, at, content: { attached } }) => attached?.plugin === who.plugin && attached.asked === person && !read.has(path) && at >= guri.sessions.sinceOf(path, person))
          .map(({ id, at, content }) => ({ id, at, data: content.attached.data }));
      },
    },
    "attached/own": {
      by: "plugin", params: ["id"], help: "the data of one that who asks asked for, also if they cannot read its conversation anymore",
      run: ({ id }, who) => ({ data: ownAttached(id, who).content.attached.data }),
    },
    "attached/drop": {
      by: "plugin", params: ["id", "text"], help: "take back one that who asks asked for, which leaves a line that says text",
      run({ id, text }, who) {
        const { id: message, channel, author } = ownAttached(id, who);
        guri.save({ id: message, channel, author, content: { text: String(text), system: true, quiet: true, sent: true } });
        guri.onChange({ id: message, channel });
        return {};
      },
    },
    "model/offered": {
      by: "plugin", help: "the models that it can ask with model/ask, each with whether guri has the key that it needs",
      run: () => keyModels(guri).map((name) => ({ name, ready: !missingKey(guri, name) })),
    },
    "chat/read": {
      by: "plugin", params: ["channels"], help: "reading the last messages of every chat with an agent that who uses it can read",
      run({ channels }, who) {
        const chats = chatsOf(channels, who);
        // What is not for everybody in a channel has a `child`, so whoever reads a summary can read all that it comes from.
        const found = guri.find(`m.id IN (SELECT id FROM (SELECT id, content, row_number() OVER (PARTITION BY channel ORDER BY id DESC) AS place FROM messages
          WHERE channel IN (SELECT value FROM json_each(?)) AND content ->> '$.text' IS NOT NULL AND content -> '$.child' IS NULL) WHERE place <= 30 OR id IN (SELECT value FROM json_each(?)))`,
        JSON.stringify(chats.map(({ id }) => id)), JSON.stringify(chats.map(({ opening }) => opening)));
        const messages = Map.groupBy(found, ({ channel }) => channel);
        return chats.flatMap(({ id, opening }) => {
          const { closed, summary: { by = who.plugin, ...summary } = {} } = messages.get(id)?.find((one) => one.id === opening)?.content ?? {};
          if (closed) return []; // nothing of it can be read, nor its sentence saved
          return { channel: id, opening, summary: by === who.plugin && summary.key ? summary : undefined, messages: messages.get(id).map(lineOf) };
        });
      },
    },
    "chat/summary": {
      by: "plugin", params: ["opening", "last", "key", "text"], help: "replacing the sentence that everybody sees on a chat, which comes from the message with the id last",
      run({ opening, last, key, text }, who) {
        const [message] = guri.find("m.id = ?", Number(opening));
        if (!message || !chatsOf([message.channel], who).some((chat) => chat.opening === message.id)) throw new Fatal("there is no chat like that", 404);
        if (guri.find("m.id = ? AND m.channel = ?", Number(last), message.channel)[0]?.content.text === undefined) throw new Fatal("that message was deleted", 409);
        guri.alter(message.id, { summary: { key: String(key), text: String(text), by: who.plugin } });
        return {};
      },
    },
  };
}
