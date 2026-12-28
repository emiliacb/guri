/**
 * What a plugin hears of a conversation, and the tasks that are offered there.
 *
 * An included plugin with the path message/<name>/heard gets each message that a person writes, only in the channels where everybody who is there turned
 * it on: each one says it with a message without text, which has the plugin in `hears`. While it hears one it reaches nothing else of guri but
 * message/before and message/offer, as programs.js says, so what was said goes to no model and to no other plugin.
 *
 * An offer is a field of a message, and all that it can do is to open a chat when a person of the conversation accepts it.
 */
import { pathFrom, whenOf } from "./chats.js";
import { Fatal } from "./db.js";
import { askedIn, isCommand } from "./turns.js";

const HEARD = /^message\/[^/]+\/heard$/;
const BEFORE = 10; // the messages that it can read before the one that it hears
const LONGEST = 200; // characters of a goal, which every screen shows whole beside what accepts it
const WAITING = 3; // offers of agents in a conversation that nobody answered yet

/** @typedef {{ to: string, goal: string, until?: number, plugin?: string, offered?: string, answer?: { by: string, accepted: boolean, channel?: number } }} Offer `to` is who would be in charge, `until` the deadline in milliseconds, `plugin` the one that offers it, `offered` the agent that does, if it was not a plugin, and `channel` the chat that was opened */

const lineOf = ({ id, author, at, content: { text, offer } }) => ({ id, author, at, text, ...(offer && { offer: { to: offer.to, goal: offer.goal } }) });

/** A channel has its deadline in the clock of the gateway, and one at the end of a day has no hour. */
const deadlineOf = (until) => new Date(until).toLocaleString("sv").slice(0, 16).replace(" 23:59", "");

/** @param {import("./guri.js").Guri} guri */
export function createOffers(guri) {
  /** Not the ones of the folder of the data: one there can take the name of an included one, and would get the yes that people gave to that. */
  const hearers = () => [...guri.paths.values()].filter(({ path, plugin }) => HEARD.test(path) && guri.plugins.comesWithGuri(plugin));
  const peopleIn = (path) => guri.agents().filter(({ name, model, password }) => !model && password && guri.isIn(name, path)).map(({ name }) => name);

  /** The message with which each person of a channel turned a plugin on, if it is still on. What somebody said before they lost their access does not count: who has their name after is somebody else. Nor what they said before they became a guest or stopped being one: leave() cannot write it where it is closed. */
  function yesesIn(channel, plugin, all = guri.find("c.id = ? AND m.content ->> '$.hears' IS NOT NULL", channel)) {
    const said = all.filter(({ content }) => content.hears === plugin);
    if (!said.length) return [];
    return peopleIn(guri.channelPath(channel)).flatMap((name) => {
      const last = said.findLast(({ author }) => author === name);
      return last?.content.on && last.at >= Math.max(guri.sessions.accessOf(name).since, guri.people.guestAt(name)) ? [last] : [];
    });
  }

  /** @returns {number | undefined} the message since which a plugin hears a channel, which is the last yes, or nothing if somebody did not say it */
  function hearsSince(channel, plugin) {
    const yeses = yesesIn(channel, plugin);
    if (!yeses.length) return undefined;
    const path = guri.channelPath(channel);
    const isAlone = guri.pair(path)?.some(({ name, model, password }) => !model && (!password || guri.people.isGuest(name))); // the other one cannot read it anymore
    return !isAlone && yeses.length === peopleIn(path).length ? Math.max(...yeses.map(({ id }) => id)) : undefined;
  }

  function checkHearing({ plugin, channel, heard }) {
    const since = heard && hearsSince(channel, plugin);
    if (!since) throw new Fatal("only a plugin that hears a message can do that, while it is on in that conversation", 403);
    return since;
  }

  /** Takes away the offers of plugins in a channel that nobody answered, of one `plugin` or of all. */
  function withdraw(channel, plugin) {
    const all = guri.find("c.id = ? AND m.content ->> '$.offer' IS NOT NULL", channel);
    for (const message of all.filter(({ content: { offer } }) => offer?.plugin && !offer.answer && (!plugin || offer.plugin === plugin))) {
      guri.alter(message.id, { offer: null });
      guri.onChange(message);
    }
  }

  /** Whether an agent can offer to a person, in the private conversation of the two, to ask somebody who is not in it: only another person with access who is not a guest. */
  function canAsk(bot, person, path, name) {
    const { model, password } = guri.agent(name) ?? {};
    return !model && Boolean(password) && !guri.people.isGuest(name) && [bot, person].every((one) => guri.pair(path)?.some((other) => other.name === one));
  }

  /** Opens the chat of an offer. Who accepts one for themselves does it for the other person: the one of the conversation, or who wrote the message. @returns {number} its channel */
  function open({ channel, path, author, person: isPerson, content: { offer } }, who) {
    const { goal } = offer;
    const { person } = who;
    const mine = offer.to === person;
    const asks = guri.pair(path)?.find(({ name, model }) => !model && name !== person)?.name ?? (isPerson ? author : person);
    const other = !mine ? offer.to : guri.people.isGuest(asks) ? person : asks; // a guest is in no chat with another person
    if (![...peopleIn(path), ...guri.botsIn(path)].includes(other) && !canAsk(offer.offered, person, path, other)) throw new Fatal(`${other} is not in this conversation anymore`, 409);
    const bots = guri.agent(other).model ? [other] : [];
    guri.sessions.needOpen(who, bots);
    guri.needAccounts(person, bots);
    const inside = pathFrom(guri, guri.pathOf(`@${other}`, person), goal);
    const isHere = guri.isIn(offer.to, path); // an agent writes in the chats that it offered, and waits for them, but not in one with who is not in its conversation
    const made = guri.chats.ask(inside, person, goal, { text: goal.replace(/^\//, " /"), from: channel, isLinked: true, offered: isHere ? offer.offered : undefined, mine, place: { id: channel, path } });
    if (offer.until) guri.editChannel(made, { deadline: deadlineOf(offer.until) }, person);
    return made;
  }

  return {
    /** Gives what a person just wrote to the plugins that hear it. Nobody waits for them, and what they throw could have what was said. */
    hear(message) {
      if (isCommand(message)) return;
      const { id, author, channel } = message;
      for (const { path, plugin, run } of hearers()) {
        if (hearsSince(channel, plugin)) run({ message: lineOf(message), people: peopleIn(guri.channelPath(channel)) }, { person: author, channel, heard: id }).catch(() => console.error(`${path} failed`));
      }
    },

    /** Only what people wrote since the last of them said yes, without what it would not hear: commands, and what guri, a plugin or a routine writes in their name. */
    before(who) {
      const since = checkHearing(who);
      const people = JSON.stringify(peopleIn(guri.channelPath(who.channel)));
      return guri.find("m.id IN (SELECT id FROM messages WHERE channel = ? AND id > ? AND id < ? AND author IN (SELECT value FROM json_each(?)) AND content ->> '$.text' <> '' AND content ->> '$.child' IS NULL AND content ->> '$.system' IS NULL AND content ->> '$.quiet' IS NULL AND content ->> '$.asked' IS NULL AND content ->> '$.first' IS NULL ORDER BY id DESC LIMIT ?)", who.channel, since, who.heard, people, BEFORE)
        .filter((message) => !isCommand(message)).map(lineOf);
    },

    offer({ message: id, to, goal, until }, who) {
      const { tool, bot, plugin, channel, work, heard } = who;
      if (!tool) {
        checkHearing(who);
        if (Number(id) !== heard) throw new Fatal("a plugin only offers a task on the message that it hears", 403);
      }
      const [message] = guri.find("m.id = ? AND c.id = ? AND m.content ->> '$.text' <> '' AND m.content ->> '$.child' IS NULL", Number(id ?? askedIn(work.rows).id), channel);
      if (!message) throw new Fatal("there is no message with that id in this conversation", 404);
      if (message.edited) throw new Fatal("that message was changed, so it gets no offer", 409);
      if (message.content.offer) throw new Fatal("that message has an offer already", 409);
      const name = String(to).replace(/^@/, "");
      if (![...peopleIn(message.path), ...guri.botsIn(message.path)].includes(name) && !(tool && canAsk(bot, who.starter, message.path, name))) throw new Fatal(`${name} is not in this conversation`, 400);
      if (guri.people.isGuest(name)) throw new Fatal(`${name} is a guest, and nobody asks them for tasks`, 400);
      const wanted = String(goal).replace(/\s+/g, " ").trim();
      if (!wanted) throw new Fatal("the goal is missing", 400);
      if (wanted.length > LONGEST) throw new Fatal(`the goal has more than ${LONGEST} characters`, 400);
      if (tool && guri.find("c.id = ? AND m.content ->> '$.offer' IS NOT NULL", channel).filter(({ content: { offer } }) => offer?.offered && !offer.answer).length >= WAITING) throw new Fatal(`${WAITING} offers of agents wait for an answer here. Wait for one before you offer another`, 429);
      guri.alter(message.id, { offer: { to: name, goal: wanted, until: until ? whenOf(until) : undefined, ...(tool ? { offered: bot } : { plugin }) } });
      guri.onChange(message);
      return {};
    },

    answer(message, { accept, to, goal }, who) {
      const { offer } = message.content;
      if (!offer) throw new Fatal("that message has no offer", 404);
      if (offer.answer) throw new Fatal(`${offer.answer.by} answered it already`, 409);
      if (typeof accept !== "boolean") throw new Fatal("accept is true or false", 400);
      if (accept && (to !== offer.to || goal !== offer.goal)) throw new Fatal(`it offers something else now: for ${offer.to}, ${offer.goal}`, 409);
      // Together, so closing in the middle does not leave a chat whose offer can be accepted again.
      const channel = guri.db.transaction(() => {
        const made = accept ? open(message, who) : undefined;
        guri.alter(message.id, { offer: { answer: { by: who.person, accepted: accept, channel: made } } });
        return made;
      })();
      guri.onChange(message);
      return { join: channel };
    },

    /** The plugins that can hear a channel, with its `people` and who of them has each one `on`. */
    of: (channel, said) => hearers().map(({ plugin, help }) => ({
      plugin, title: guri.plugins.about(plugin).title, help, people: peopleIn(guri.channelPath(channel)), on: yesesIn(channel, plugin, said).map(({ author }) => author),
    })),

    /** The same for several channels, by channel, only where there are several people. */
    inEach(channels) {
      if (!hearers().length) return new Map();
      const said = Map.groupBy(guri.find("m.content ->> '$.hears' IS NOT NULL"), ({ channel }) => channel);
      return new Map(channels.map(({ id }) => [id, this.of(id, said.get(id) ?? [])]).filter(([, [{ people }]]) => people.length > 1));
    },

    turn(channel, plugin, on, person) {
      if (typeof on !== "boolean") throw new Fatal("on is true or false", 400);
      if (on && !hearers().some((one) => one.plugin === plugin)) throw new Fatal(`there is no plugin called ${plugin} that hears`, 404);
      guri.save({ channel, author: person, content: { hears: plugin, on } });
      if (!on) withdraw(channel, plugin);
      guri.onChange();
    },

    /** A person is not in some channels anymore, or in none: what they let plugins hear there is offered to nobody, and in the channels that they left they have to turn it on again if they come back. */
    leave(person, channels) {
      const theirs = guri.find("m.content ->> '$.hears' IS NOT NULL").filter(({ author, channel, content }) => author === person && !content.closed && (!channels || channels.includes(channel)));
      for (const channel of new Set(theirs.map((one) => one.channel))) withdraw(channel);
      if (!channels) return; // yesesIn() does not count what they said before they lost their access
      const last = new Map(theirs.map((one) => [`${one.channel} ${one.content.hears}`, one]));
      for (const { channel, content } of last.values()) if (content.on) guri.save({ channel, author: person, content: { ...content, on: false } });
    },
  };
}

/**
 * @param {import("./guri.js").Guri} guri
 * @param {(id: any, who: any) => import("./guri.js").Message} messageOf a message that who asks can read
 */
export const offersPaths = (guri, messageOf) => ({
  "message/before": { by: "plugin", help: "reading the last messages before the one that it hears, in the same conversation", run: (_, who) => guri.offers.before(who) },
  "message/offer": {
    by: "plugin bot", params: ["message", "to", "goal", "until?"], tool: { params: ["message?", "to", "goal", "until?"] },
    help: "offer a task on a message of the conversation that it hears. It is only a chat that a person there can open",
    call: `{to, goal, until?, message?}: offers a task here, which only starts if a person accepts it. to is who would do it, a person or an agent of this channel. In your private conversation with a person it can also be another person who has access: only the person you work for sees the offer, and if they accept it, the chat with the other one opens in their name, and you do not read it. goal what has to be true to end it, in one sentence, in up to ${LONGEST} characters, and until its deadline in UTC, like 2027-01-31T18:00: turn the time of the person into it. message is the id of the one that it comes from, or without it the one that you answer. At most ${WAITING} wait for an answer in a channel. read says if one was accepted or dismissed.`,
    run: (input, who) => guri.offers.offer(input, who),
  },
  "PUT /messages/:id/offer": {
    by: "member", params: ["id", "accept", "to?", "goal?"], help: "accept the task that a message offers, with accept true and the to and the goal that the person saw, which opens its chat, or dismiss it with false. Only once, for everybody there",
    run: ({ id, ...answer }, who) => guri.offers.answer(messageOf(id, who), answer, who),
  },
  "PUT /channels/:channel/hearers/:plugin": {
    by: "guest", params: ["channel", "plugin", "on"], help: "let a plugin hear what is written in a channel, or not, with on true or false. It is off until everybody who is there turns it on",
    run({ channel, plugin, on }, { person }) {
      const id = guri.enter(channel, person);
      guri.offers.turn(id, plugin, on, person);
      return guri.offers.of(id);
    },
  },
});
