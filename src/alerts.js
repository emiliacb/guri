/** What a person is notified of, as the screens say it, and what a screen tells the gateway of what is in front of them. The browser loads this file too, so it cannot use anything of Bun. */
import { withoutLinks } from "./links.js";
import { parseMarkdown } from "./markdown.js";
import { userName } from "./who.js";

/** What a person can get of each channel, and how it is called. */
export const LEVELS = { all: "All messages", mentions: "Only what is for me", nothing: "Nothing" };
/** The same for an agent, which is subscribed to a channel unless it gets nothing there. */
const OF_AGENTS = { ...LEVELS, mentions: "Only when named" };

/**
 * The options for a row of a channel, the first one to have what the channel above has.
 * @param {{ alerts?: string, usual: string }} row
 * @param {(level: string) => void} choose
 */
export const levelOptions = ({ alerts = "", usual }, choose) => Object.entries({ "": `As usual: ${LEVELS[usual].toLowerCase()}`, ...LEVELS })
  .map(([level, title]) => ({ title, checked: level === alerts, run: () => choose(level) }));

/**
 * The options for what the plugins of guri can hear in a channel, each one with a line `about` what it does and who else let it.
 * @param {{ plugin: string, title: string, help: string, people: string[], on: string[] }[]} hearers
 * @param {{ me: string, called: (name: string) => string, choose: (plugin: string, on: boolean) => void }} does `called` gives the name that is shown of somebody
 */
export const hearerOptions = (hearers, { me, called, choose }) => hearers.map(({ plugin, title, help, people, on }) => {
  const others = people.filter((name) => name !== me);
  const missing = others.filter((name) => !on.includes(name));
  const mine = on.includes(me);
  const said = [[others.filter((name) => on.includes(name)), "on"], [missing, "off"]].filter(([names]) => names.length).map(([names, is]) => `${names.map(called).join(", ")} ${names.length > 1 ? "have" : "has"} it ${is}.`);
  return {
    title, is: "hears", key: !mine ? "Off" : missing.length ? "Waiting" : "On", about: [`${help}.`, ...said].join("\n"),
    inside: [true, false].map((is) => ({ title: is ? "On" : "Off", checked: is === mine, run: () => choose(plugin, is) })),
  };
});

/**
 * The option for who is in a channel, with everybody of this guri: what each one gets there, and inside what can be changed. An agent that gets nothing
 * is subscribed by choosing something for it, and a person who is not there is added. What another person is told of is only theirs.
 * @param {{ agents: Record<string, string>, people: Record<string, boolean>, takes: string[], alerts?: string, usual: string }} row `agents` has the level of each one, and `people` whether each one is there, both by name. `takes` has who can be taken out by who looks
 * @param {any[]} everybody as the gateway gives them. An agent with an `account` cannot get all the messages
 * @param {{ me: string, called: (name: string) => string, choose: (level: string, agent?: string) => void, add: (person: string) => void, remove: (person: string) => void, write: (person: string) => void }} does
 */
export function memberOptions(row, everybody, { me, called, choose, add, remove, write }) {
  const inside = everybody.flatMap(({ name, fullname, model, account }) => {
    const title = userName(name);
    const text = fullname ?? undefined;
    if (model) {
      const level = row.agents[name];
      return level ? { title, text, key: OF_AGENTS[level], inside: Object.entries(OF_AGENTS).filter(([one]) => !account || one !== "all").map(([one, says]) => ({ title: says, checked: one === level, run: () => choose(one, name) })) } : [];
    }
    if (name === me) return { title, text, key: LEVELS[row.alerts || row.usual], inside: levelOptions(row, choose) };
    const isIn = row.people[name];
    if (isIn === undefined) return [];
    return { title, text, key: isIn ? "Is here" : "Is not here", inside: isIn ? [{ title: `Write to ${called(name)}`, run: () => write(name) }, ...(row.takes.includes(name) ? [{ title: "Take out of the channel", run: () => remove(name) }] : [])] : [{ title: "Add to the channel", run: () => add(name) }] };
  });
  return [{ title: "People and agents", is: "members", inside }];
}

/**
 * Where a person is told of what no screen of theirs has seen. Without a linked service there is nothing to choose.
 * @param {{ away?: string, ways?: string[] }} mine
 * @param {(bridge: string) => void} choose
 */
export const awayOptions = ({ away = "", ways = [] }, choose) => (ways.length ? ["", ...ways] : [])
  .map((bridge) => ({ title: bridge ? `In ${bridge}` : "Nowhere", checked: bridge === away, run: () => choose(bridge) }));

const named = (text) => text.replace(/!\[([^[\]\n]*)\]\([^()\n]*\)/g, (_, name) => name.trim() || "Image").replace(/\[image [0-9a-f]+\.jpg\]/g, "Image");

/** The spans of one line as they are said. What a code has stays as it is, and a mark can go over several of the other spans. */
function readOf(spans) {
  const runs = [];
  for (const { code, preview, text, href } of spans) {
    if (!runs.length || runs.at(-1).code !== code) runs.push({ code, said: "" });
    runs.at(-1).said += preview && text === href ? "Image" : text;
  }
  return runs.map(({ code, said }) => code ? said : withoutLinks(named(said))).join("");
}

// The number of an item can be what somebody wrote, like a year.
const linesOf = (blocks) => blocks.flatMap(({ spans, rows, items, blocks, text }) => spans ? readOf(spans) : rows ? rows.flat().map(readOf) : items ? items.flatMap((item) => [...(/\d/.test(item.mark) ? [item.mark] : []), ...linesOf(item.blocks)]) : blocks ? linesOf(blocks) : text ?? []);
/** What a message says without its marks, and the name of each image. */
const saidIn = (text) => linesOf(parseMarkdown(text)).join(" ");

/** What to say of a message that notifies, by its reason in `notify`. It has nothing of the message: only who and where. */
const ALONE = { answer: "answered you", failed: "could not finish", mention: "named you", new: "wrote to you" }; // in the conversation with who wrote
const REASONS = { answer: "answered in", failed: "could not finish in", mention: "named you in", new: "wrote in", added: "added you to" };
/** The same for what a message says of how a chat is, whose name is what was asked. */
const OF_CHATS = { asked: "asks you", done: "says it is done", refused: "cannot do it", question: "needs an answer" };
export function sayOf({ author, notify, place }) {
  const chat = place.split("/").at(-1);
  if (notify === "time") return `It is time: ${chat}`;
  if (place === author && ALONE[notify]) return `${author} ${ALONE[notify]}`;
  return OF_CHATS[notify] ? `${author} ${OF_CHATS[notify]}: ${chat}` : `${author} ${REASONS[notify]} ${place}`;
}

const TOGETHER_MS = 150; // what a screen missed during a cut comes in many events
const MAX_TEXT = 200; // characters of a message in a notification

/**
 * @param {object} options
 * @param {(route: string, input: object) => Promise<any>} options.call asks the gateway
 * @param {(name: string) => string} options.called the name that is shown of somebody
 * @param {(text: string) => string} options.drawn a text as it is drawn
 * @param {(channel: number) => string} options.placeName the same of a place
 * @param {(notification: { channel: number, title: string, text: string }) => void} options.notify shows one. Its texts have what somebody wrote: a UI takes out what its screen would obey
 */
export function createAlerts({ call, called, drawn, placeName, notify }) {
  let arrived = []; // the messages that notify and came together, after a cut for example, which are told in one
  let screen; // the number that the gateway gave to the stream
  let told = ""; // the last thing that it was told
  let looking; // the channel in front of the person
  let turn = Promise.resolve(); // in order, so the last one is what stays

  function tell() {
    const messages = arrived.filter(({ channel }) => channel !== looking); // after a cut the gateway does not know yet what is in front
    if (!messages.length) return void (arrived = []);
    const { channel, author, content, notify: reason } = messages.at(-1);
    const places = [...new Set(messages.map((message) => placeName(message.channel)))];
    arrived = [];
    if (messages.length > 1) return notify({ channel, title: `${messages.length} new messages`, text: places.join(", ").slice(0, MAX_TEXT) });
    const text = (content.sticker ? `Sticker ${content.text}` : saidIn(drawn(content.text))).replace(/\s+/g, " ").trim();
    notify({ channel, title: sayOf({ author: called(author), notify: reason, place: places[0] }), text: text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT).replace(/[\ud800-\udbff]$/, "")}…` : text });
  }

  return {
    /** A message came. The gateway already says if it notifies. */
    add(message) {
      if (!message.notify) return;
      if (!arrived.length) setTimeout(tell, TOGETHER_MS);
      arrived.push(message);
    },
    /** There is a stream, and the gateway knows nothing of it yet. */
    open(number) { [screen, told] = [number, ""]; },
    /** What is in front of the person now, with the last message there. It only says what changed, so a screen can call it each time that it draws. */
    look(channel, message) {
      const now = JSON.stringify({ screen, channel, message });
      looking = channel;
      if (told === now) return;
      told = now;
      turn = turn.then(() => call("PUT /screens/:screen", JSON.parse(now))).catch(() => { if (told === now) told = ""; }); // it is said again with the next change
    },
    looking: () => looking,
  };
}
