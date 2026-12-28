/**
 * What a plugin hears of a conversation, and the tasks that are offered there.
 *
 * A plugin with the path message/<name>/heard gets each message that a person writes, only in the channels where everybody who is there turned
 * it on: each one says it with a message without text, which has the plugin in `hears`. While it hears one it reaches nothing else of guri but
 * message/before and message/offer, as programs.js says, so what was said goes to no model and to no other plugin.
 *
 * An offer is a field of a message, and all that it can do is to open a chat when a person of the conversation accepts it.
 */
import { pathFrom } from "./chats.js";
import { Fatal, checkDeadline } from "./db.js";
import { askedIn, isCommand } from "./turns.js";

const HEARD = /^message\/[^/]+\/heard$/;
const BEFORE = 10; // the messages that it can read before the one that it hears
const WAITING = 3; // offers of agents in a conversation that nobody answered yet

/** @typedef {{ to: string, goal: string, until?: string, offered?: string, answer?: { by: string, accepted: boolean, channel?: number } }} Offer `to` is who would be in charge, `until` the deadline, `offered` the agent that offers it, if it was not a plugin, and `channel` the chat that was opened */

const lineOf = ({ id, author, at, content: { text } }) => ({ id, author, at, text });

/** @param {import("./guri.js").Guri} guri */
export function createOffers(guri) {
  const hearers = () => [...guri.paths.values()].filter(({ path }) => HEARD.test(path));
  const peopleIn = (path) => guri.agents().filter(({ name, model }) => !model && guri.isIn(name, path)).map(({ name }) => name);

  /** The people of a channel who have a plugin on there. What somebody said before they lost their access does not count: who has their name after is somebody else. */
  function chosenIn(channel, plugin) {
    const said = guri.find("c.id = ? AND m.content ->> '$.hears' IS NOT NULL", channel).filter(({ content }) => content.hears === plugin);
    const isOn = (name) => {
      const last = said.findLast(({ author }) => author === name);
      return Boolean(last?.content.on) && last.at >= guri.sessions.accessOf(name).since;
    };
    return peopleIn(guri.channelPath(channel)).filter(isOn);
  }
  const hears = (channel, plugin) => chosenIn(channel, plugin).length === peopleIn(guri.channelPath(channel)).length;

  function checkHearing({ plugin, channel, heard }) {
    if (!heard || !hears(channel, plugin)) throw new Fatal("only a plugin that hears a message can do that, while it is on in that conversation", 403);
  }

  /** Opens the chat of an offer. Who accepts one for themselves does it for the other person: the one of the conversation, or who wrote the message. @returns {number} its channel */
  function open({ channel, path, author, person: isPerson, content: { offer } }, goal, who) {
    const { person } = who;
    const mine = offer.to === person;
    const other = mine ? guri.pair(path)?.find(({ name, model }) => !model && name !== person)?.name ?? (isPerson ? author : person) : offer.to;
    const bots = guri.agent(other).model ? [other] : [];
    guri.sessions.needOpen(who, bots);
    guri.needAccounts(person, bots);
    const inside = pathFrom(guri, guri.pathOf(`@${other}`, person), goal);
    const offered = guri.isIn(offer.to, path) ? offer.offered : undefined; // an agent can write in the chats that it offered and wait for them: not in one with somebody outside
    const made = guri.chats.ask(inside, person, goal, { text: goal.replace(/^\//, " /"), from: channel, offered, mine, place: { id: channel, path } });
    if (offer.until) guri.editChannel(made, { deadline: offer.until }, person);
    return made;
  }

  return {
    /** Gives what a person just wrote to the plugins that hear it. Nobody waits for them, and what they throw could have what was said. */
    hear(message) {
      if (isCommand(message)) return;
      const { id, author, channel } = message;
      for (const { path, plugin, run } of hearers()) {
        if (hears(channel, plugin)) run({ message: lineOf(message) }, { person: author, channel, heard: id }).catch(() => console.error(`${path} failed`));
      }
    },

    before(who) {
      checkHearing(who);
      return guri.find("m.id IN (SELECT id FROM messages WHERE channel = ? AND id < ? AND content ->> '$.text' <> '' AND content ->> '$.child' IS NULL ORDER BY id DESC LIMIT ?)", who.channel, who.heard, BEFORE).map(lineOf);
    },

    offer({ message: id, to, goal, until }, who) {
      const { tool, bot, channel, work } = who;
      if (!tool) checkHearing(who);
      const [message] = guri.find("m.id = ? AND c.id = ? AND m.content ->> '$.text' <> '' AND m.content ->> '$.child' IS NULL", Number(id ?? askedIn(work.rows).id), channel);
      if (!message) throw new Fatal("there is no message with that id in this conversation", 404);
      if (message.content.offer) throw new Fatal("that message has an offer already", 409);
      const name = String(to).replace(/^@/, "");
      const isPrivate = tool && guri.pair(message.path)?.some((one) => one.name === who.starter);
      const isOther = isPrivate && guri.agent(name) && !guri.agent(name).model;
      if (!isOther && ![...peopleIn(message.path), ...guri.botsIn(message.path)].includes(name)) throw new Fatal(`${name} is not in this conversation`, 400);
      const wanted = String(goal).trim();
      if (!wanted) throw new Fatal("the goal is missing", 400);
      if (until) checkDeadline(until);
      const waiting = () => guri.find("c.id = ? AND m.content ->> '$.offer' IS NOT NULL", channel).filter(({ content: { offer } }) => offer?.offered && !offer.answer);
      if (tool && waiting().length >= WAITING) throw new Fatal(`${WAITING} offers of agents wait for an answer here. Wait for one before you offer another`, 429);
      guri.alter(message.id, { offer: { to: name, goal: wanted, until: until || undefined, offered: tool ? bot : undefined } });
      guri.onChange(message);
      return {};
    },

    answer(message, { accept, goal }, who) {
      const { offer } = message.content;
      if (!offer) throw new Fatal("that message has no offer", 404);
      if (offer.answer) throw new Fatal(`${offer.answer.by} answered it already`, 409);
      if (typeof accept !== "boolean") throw new Fatal("accept is true or false", 400);
      // Together, so closing in the middle does not leave a chat whose offer can be accepted again.
      const channel = guri.db.transaction(() => {
        const made = accept ? open(message, String(goal ?? "").trim() || offer.goal, who) : undefined;
        guri.alter(message.id, { offer: { answer: { by: who.person, accepted: accept, channel: made } } });
        return made;
      })();
      guri.onChange(message);
      return { join: channel };
    },

    /** The plugins that can hear a channel, with who has each one `on` there, and whether it `hears`. */
    of: (channel) => hearers().map(({ plugin, help }) => ({ plugin, title: guri.plugins.about(plugin).title, help, on: chosenIn(channel, plugin), hears: hears(channel, plugin) })),

    turn(channel, plugin, on, person) {
      if (typeof on !== "boolean") throw new Fatal("on is true or false", 400);
      if (on && !hearers().some((one) => one.plugin === plugin)) throw new Fatal(`there is no plugin called ${plugin} that hears`, 404);
      guri.save({ channel, author: person, content: { hears: plugin, on } });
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
    call: `{to, goal, until?, message?}: offers a task here, which only starts if a person accepts it. to is who would do it, a person or an agent of this channel. In a private conversation it can also be any other person: only the person you work for sees the offer, and if they accept it, the chat with the other one opens in their name. goal what has to be true to end it, in one sentence, and until its deadline, like 2027-01-31 or 2027-01-31 18:00. message is the id of the one that it comes from, or without it the one that you answer. At most ${WAITING} wait for an answer in a channel. read says if one was accepted or dismissed.`,
    run: (input, who) => guri.offers.offer(input, who),
  },
  "PUT /messages/:id/offer": {
    by: "person", params: ["id", "accept", "goal?"], help: "accept the task that a message offers, with accept true and maybe another goal, which opens its chat, or dismiss it with false. Only once, for everybody there",
    run: ({ id, ...answer }, who) => guri.offers.answer(messageOf(id, who), answer, who),
  },
  "GET /channels/:channel/hearers": {
    by: "person", params: ["channel"], help: "the plugins that can hear what people write in a channel, with who has each one on there. One only hears when everybody who is there has it on",
    run: ({ channel }, { person }) => guri.offers.of(guri.enter(channel, person)),
  },
  "PUT /channels/:channel/hearers/:plugin": {
    by: "person", params: ["channel", "plugin", "on"], help: "let a plugin hear what is written in a channel, or not, with on true or false. It is off until everybody who is there turns it on",
    run({ channel, plugin, on }, { person }) {
      const id = guri.enter(channel, person);
      guri.offers.turn(id, plugin, on, person);
      return guri.offers.of(id);
    },
  },
});
