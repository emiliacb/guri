/**
 * The texts that people leave for later: messages with the time of the first one in `first`, which nobody answers until a plugin asks to
 * write them again, in the name of who left them. It is written in the conversation where it was asked for, in `to`, so its agent finds there
 * the files of the time before, or in a channel of its own inside the one of the plugin. What is written has the id of the one that was left
 * in `asked`: it is how guri knows that a time was done. One that asks a person has in `to` the private conversation with them, and each time
 * opens a chat there, where they are in charge. A plugin only reaches the ones of the channel that it has in its plugin.json, if no
 * other one said it before.
 */
import { pathFrom } from "./chats.js";
import { Fatal } from "./db.js";
import { mentionsOf } from "./guri.js";
import { isOver } from "./jobs.js";
import { channelOf } from "./reading.js";

const RUNS = 20; // the last ones that a person is told of

/** @param {import("./guri.js").Guri} guri */
export function createLater(guri) {
  const find = (plugin, where = "TRUE", ...values) => guri.find(`c.path = ? AND m.content ->> '$.first' IS NOT NULL AND m.content ->> '$.stopped' IS NULL AND ${where}`, channelOf(guri, plugin), ...values).filter(({ author, at }) => at >= guri.sessions.accessOf(author).since); // not of who had that name before
  const isBusy = (id) => [...guri.states.values()].some(({ turn, waiting }) => [...turn, ...waiting].some(({ content }) => content.asked === id));
  // Some have the id only in `routine`. People's own messages can have `asked` true, which SQLite reads as 1.
  const WRITTEN = (m = "") => `(json_type(${m}content, '$.asked') = 'integer' AND ${m}content ->> '$.asked' = $id OR ${m}content ->> '$.routine' = $id)`;
  /** Who left it can still ask for it. */
  const canRun = ({ author }) => guri.can({ person: author }, "member");
  const botsOf = (text) => mentionsOf(text).filter((name) => guri.agent(name)?.model);
  const checkText = (text) => { if (!text.trim() || text.startsWith("/")) throw new Fatal("write what to do, and not a command", 400); };
  const bareOf = (text) => text.replace(/^(@\S+\s+)+/, "");

  /** The path of the private conversation where one asks a person, if it asks one. */
  function talkOf({ content: { to } }) {
    const path = to && guri.channelPath(to);
    return path && guri.pair(path)?.every(({ model }) => !model) ? path : undefined;
  }
  const personIn = (talk, author) => (guri.pair(talk).find(({ name }) => name !== author) ?? guri.pair(talk)[0]).name; // it can be a conversation with oneself
  const doersOf = (message) => talkOf(message) ? [personIn(talkOf(message), message.author)] : botsOf(message.content.text);

  /** Whether a person can be asked for what was left at a time: not if they lost their access, also if somebody has that name again, nor a guest, who has no private conversations. */
  function canAsk(name, at) {
    return Boolean(guri.agent(name).password) && !guri.people.isGuest(name) && at >= guri.sessions.accessOf(name).since;
  }

  /** What is kept for somebody to do it, an agent or a person. */
  function givenTo(who, text, { author, at }) {
    const name = String(who).replace(/^@/, "");
    const [bare, agent] = [bareOf(text), guri.agent(name)];
    checkText(bare);
    if (!agent?.model && !(agent && canAsk(name, at))) throw new Fatal(`${author} cannot ask ${name} for something`, 400);
    return { text: `@${name} ${bare}`, ...(!agent.model && { to: guri.channelId(guri.pathOf(`@${name}`, author)) }) };
  }

  /** Who can do one, with who does it now. */
  const choicesOf = (message) => guri.agents().filter(({ name, model }) => model || doersOf(message).includes(name) || canAsk(name, message.at)).map(({ name }) => name);

  /** The bots that one of a person can have in a channel: none if they are not in it. */
  function botsFor(channel, person, own) {
    const path = channel && guri.channelPath(channel);
    return path && path !== own && guri.isIn(person, path) ? guri.botsIn(path) : [];
  }

  /** Where one is written: the last chat of the person that it asks, or where it was asked for, where it was written last, or in private with its bot if that one is not in the channel of the plugin. Nothing if it needs a channel. */
  function placeOf(message) {
    const { id, path, author, content: { to, text } } = message;
    const doers = botsOf(text);
    const before = guri.sql(`SELECT channel FROM messages WHERE id > $id AND ${WRITTEN()} GROUP BY channel ORDER BY max(id) DESC`, { id }).map(({ channel }) => channel);
    const talk = talkOf(message);
    if (talk) return before.find((channel) => guri.chats.has(channel) && guri.channelPath(channel).startsWith(`${talk}/`)) ?? to;
    const isThere = (bots) => !doers.length || doers.some((name) => bots.includes(name));
    const place = [to, ...before].find((channel) => channel && !guri.chats.has(channel) && botsFor(channel, author, path).length && isThere(botsFor(channel, author, path)));
    return place ?? (isThere(guri.botsIn(path)) ? undefined : guri.channelId(guri.pathOf(`@${doers[0]}`, author)));
  }

  /** The last times that one was written where a person can read, each one with the answer that it got, if it did. */
  const runsOf = ({ id }, person) => guri.find(WRITTEN("m."), { id }).filter(({ path, content }) => guri.isIn(person, path) && (!content.system || content.failed)).slice(-RUNS).map((run, i, all) => {
    if (run.content.failed) return { id: run.id, at: run.at, end: { failed: true } };
    if (guri.chats.has(run.channel)) {
      const chat = guri.chats.rowOf(run.channel);
      return { id: run.id, at: run.at, end: isOver(chat) ? { failed: chat.result === undefined } : undefined };
    }
    const end = guri.find("m.channel = ? AND m.id > ? AND m.id < ? AND m.read >= ?", run.channel, run.id, all[i + 1]?.id ?? Number.MAX_SAFE_INTEGER, run.id).find(({ content }) => content.text !== undefined);
    return { id: run.id, at: run.at, end: end && { id: end.id, failed: Boolean(end.content.failed) } };
  });

  const own = (plugin, id, person) => {
    const [message] = find(plugin, "m.id = ? AND m.author = ?", Number(id), person ?? null);
    if (!message) throw new Fatal(`you left nothing for later with the number ${id}`, 404);
    return message;
  };

  function amend(message, by, changes) {
    guri.amend(message, by, changes);
    const [changed] = guri.find("m.id = ?", message.id);
    guri.refreshViewOf(changed.path);
    guri.onChange(changed);
    return changed;
  }

  /** Opens a chat for the person that one asks, or says in the last one that it is not done. */
  function askPerson(message, talk) {
    const { id, author, at, content: { text } } = message;
    const name = personIn(talk, author);
    if (!canAsk(name, at)) throw new Fatal(`${author} cannot ask ${name} for something`);
    const last = placeOf(message);
    if (guri.chats.has(last) && !isOver(guri.chats.rowOf(last))) return guri.dispatch({ channel: last, author, content: { text: "It was time to ask for this again. No other chat was opened, because this one is not done.", system: true, asked: id } });
    const goal = bareOf(text);
    return guri.chats.ask(pathFrom(guri, talk, goal), author, goal, { text: goal, from: guri.channelId(talk), asked: id });
  }

  return {
    /** The ones of a person, with their `runs` and the `choices` of who can do each one, or of everybody for a plugin that nobody asks. */
    list: (plugin, { person }) => find(plugin, "coalesce(?, m.author) = m.author", person ?? null).filter(canRun).map((message) => ({ ...message, place: placeOf(message) ?? message.channel, agents: doersOf(message), ...(person && { runs: runsOf(message, person), choices: choicesOf(message) }) })),

    /**
     * The bot that asks does it if the text names nobody, and it cannot make work one that it could not write to.
     * With `who` it asks that person, and if it is a bot that leaves it, it is paused: only a person asks something of another one.
     * @returns the message, the `agent` that does it, or the person that it `asks`, and whether it is written where others write too
     */
    save(plugin, { text, first, every, who }, { person, bot, tool, host, work, channel: from }) {
      if (tool && guri.hosts.isShut({ host })) guri.hosts.check(host, person); // what is left is written later in the name of the person, and then nothing says that an agent wrote it
      const isLoop = work?.rows.some((row) => row.asks && (!row.person || row.content.asked));
      if (!person || guri.agent(person).model || isLoop) throw new Fatal("only a person can ask for something for later, and not what they left for later", 403);
      checkText(text);
      const path = channelOf(guri, plugin);
      const channel = guri.exists(path) ? guri.join(path, person) : guri.create(path, person);
      const times = { first: new Date(first).toISOString(), every: String(every) };
      if (who !== undefined) {
        const given = givenTo(who, text, { author: person, at: Date.now() });
        if (!given.to) throw new Fatal(`${who} is an agent: name it in the text`, 400);
        const message = guri.dispatch({ channel, author: person, content: { ...given, ...times, paused: tool ? true : undefined } });
        return { ...message, asks: doersOf(message)[0] };
      }
      // A chat has a goal of its own to end, so it is written in the private conversation that has it.
      const place = from && guri.chats.has(from) ? guri.channelId(guri.channelPath(from).split("/").slice(0, 2).join("/")) : from;
      const there = botsFor(place, person, path);
      const bots = there.length ? there : guri.botsIn(path);
      const named = mentionsOf(text).filter((name) => bots.includes(name));
      const doers = named.length ? named : [bots.includes(bot) ? bot : bots[0]];
      const stranger = tool && doers.find((name) => name !== bot && !guri.canTalk(bot, name));
      if (stranger) throw new Fatal(`only a person can leave something for ${stranger}`, 403);
      const to = there.length ? place : undefined;
      const content = { text: named.length ? text : `@${doers[0]} ${text}`, ...times, host, to };
      const message = guri.dispatch({ channel, author: person, content });
      return { ...message, agent: doers[0], shared: !(to && guri.pair(guri.channelPath(to))) };
    },

    stop: (plugin, id, { person, bot, tool }) => amend(own(plugin, id, person), tool ? bot : person, { stopped: true }),

    /** Changes what one asks or when. A text that names no bot goes to the one that did it. */
    change(plugin, id, { text, first, every, paused, who }, asker) {
      const { person } = asker;
      const message = own(plugin, id, person);
      if (asker.tool) guri.hosts.keepOut(guri.hosts.ofMessage(message), asker);
      const [talk, [doer]] = [talkOf(message), doersOf(message)];
      if (text !== undefined) checkText(text);
      const given = who !== undefined || (talk && text !== undefined) ? givenTo(who ?? text?.match(/^@(\S+)/)?.[1] ?? doer, text ?? message.content.text, message) : undefined;
      return amend(message, person, {
        ...(given ? { ...(talk && { to: null }), ...given } : text !== undefined && { text: botsOf(text).length ? text : `@${doer} ${text}` }),
        ...(first !== undefined && { first: new Date(first).toISOString() }),
        ...(every !== undefined && { every: String(every) }),
        ...(paused !== undefined && { paused: Boolean(paused) }),
      });
    },

    /**
     * Writes one again, unless it was stopped, its last time was since that one, and before `until`, or it is still being answered. A last time that is later than that is of a clock that was ahead. It throws with 423 while the conversation with the person that it asks is closed.
     * @returns {boolean} whether it did
     */
    again(plugin, { id, name, since, until = Infinity }) {
      const [message] = find(plugin, "m.id = ?", Number(id));
      const [last] = guri.sql(`SELECT at FROM messages WHERE ${WRITTEN()} ORDER BY id DESC LIMIT 1`, { id: Number(id) });
      if (!message || !canRun(message) || isBusy(message.id) || (last?.at >= since && last.at < until)) return false;
      const { path, channel, author, content: { text, host } } = message;
      const talk = talkOf(message);
      if (talk && guri.sealed) guri.locks.keyOf(talk);
      try {
        guri.readConfig(); // it may have been edited by hand
        const inside = `${path}/${name}`;
        const create = () => guri.create(guri.exists(inside) ? `${inside}-${message.id}` : inside, author);
        // Together, so closing in the middle does not leave a channel without its message.
        if (talk) askPerson(message, talk);
        else guri.db.transaction(() => guri.dispatch({ channel: placeOf(message) ?? create(), author, content: { text, asked: message.id, host } }))();
        guri.pump();
        guri.refreshViewOf(path);
        guri.onChange(message); // its next time is another one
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
      by: "plugin", params: ["text?", "first", "every", "who?"], help: "leaving a text for later in the channel of its view, in the name of the person who asks. With the name of another person in who, they are asked for it, in a chat",
      run: ({ text = "", ...times }, who) => guri.later.save(who.plugin, { text: String(text), ...times }, who),
    },
    "later/stop": { by: "plugin", params: ["id"], help: "stopping what the person who asks left for later", run: ({ id }, who) => guri.later.stop(who.plugin, id, who) },
    "later/change": { by: "plugin", params: ["id", "text?", "first?", "every?", "paused?", "who?"], help: "changing or pausing what the person who asks left for later, or who does it, an agent or a person", run: ({ id, ...changes }, who) => guri.later.change(who.plugin, id, changes, who) },
    "later/again": { by: "plugin", params: ["id", "name", "since", "until?"], help: "writing what somebody left for later when its time comes, in their name", run: (input, { plugin }) => ({ done: guri.later.again(plugin, input) }) },
  };
}
