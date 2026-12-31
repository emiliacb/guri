/** The paths of the messages: reading them, looking for words in them, writing, changing and deleting. */
import { ALONE, heardAlone } from "./alone.js";
import { Fatal, cut, label } from "./guri.js";
import { partOf, seenBy } from "./rows.js";
import { search } from "./search.js";
import { askedIn } from "./turns.js";

const PAGE = 500; // messages in one answer

/**
 * createPaths() adds them to the others, with what it knows of who asks.
 * @param {import("./guri.js").Guri} guri
 */
export function messagesPaths(guri, { reach, channelOf, needPlace, messageOf, personOf, actorOf }) {
  /** The last messages that a bot can read in a channel. */
  function recent(channel, who) {
    const path = reach(channel, who);
    if (!guri.visible(who.bot, guri.channelPath(who.channel)).includes(path)) throw new Fatal(`you cannot use ${path} here`);
    const from = guri.channelId(path);
    const isHeard = from === who.channel ? heardAlone(guri, who, who.work.rows) : undefined;
    return (isHeard ? ALONE : "") + (guri.recent(from, who.work.rows[0].id, isHeard) || "Nothing.");
  }

  /** The old ones that have some words, in all that a bot can use here. */
  function recall(wanted, { channel, bot, work }) {
    const visible = guri.visible(bot, guri.channelPath(channel)).filter((path) => !guri.holdsPages(path));
    const words = String(wanted).toLowerCase().split(/\s+/).filter(Boolean);
    const isHeard = heardAlone(guri, { bot, channel }, work.rows);
    const found = guri.find("m.id < ? AND m.content ->> '$.text' <> ''", work.rows[0].id)
      .filter((row) => visible.includes(row.path) && (!isHeard || isHeard(row)))
      .filter((row) => words.some((word) => row.content.text.toLowerCase().includes(word)) && row.at >= guri.sessions.sinceOf(row.path));

    return (isHeard ? ALONE : "") + (found.slice(-20).map((row) => cut(label(guri.quotes.whole(row), true), 500)).join("\n") || "Nothing.");
  }

  return {
    "GET /messages": {
      by: "guest bot", as: "read", params: ["channel?", "after?", "before?", "around?", "q?"],
      tool: { params: ["channel?", "q?"], help: "Reads the last messages of a channel, like terminal/trip, or of the one where you are if you do not say which. With q it looks for words in the old messages that can be used here, also the ones before a summary." },
      help: `the messages that you can read, of a channel or of all of them, oldest first: the last ${PAGE}, or the ones after, before or around an id, or the ones that have q in their text`,
      run({ channel, after, before, around, q }, who) {
        if (who.tool) return q ? recall(q, who) : recent(channel, who);
        const { person } = who;
        const id = channel && guri.enter(channel, person);
        const seen = seenBy(guri, person);
        if (q) return seen.search(q, { channel: id, after: Number(after) || undefined, before: Number(before) || undefined, most: PAGE });
        return partOf(seen, id, { after, before, around }, PAGE);
      },
    },
    "GET /preview": { by: "guest", params: ["of"], help: "what an address on the internet shows, which a plugin reads: { card }, with null if it shows nothing", run: async ({ of }, who) => await [...guri.paths.values()].find(({ previews }) => previews)?.run({ of: String(of) }, who) ?? { card: null } },
    "GET /search": { by: "guest", params: ["q", "zone?"], help: "what you can read that has some words, by kind: what each plugin finds, and the last messages. Each one says its channel. q can have operators, like from:@guri, in:#place, before:2026-03-09, has:link or is:open", run: ({ q, zone }, who) => search(guri, q, who, zone) },
    "POST /messages": {
      by: "guest bot", params: ["channel", "text", "quote?", "thread?", "host?", "once?"], texts: ["text"], help: "write in a channel. From a person, what starts with / is a command, and quote is the id of the message there that it answers. With thread true it goes to a channel inside that one, where that message is answered, and the screen goes there. host is where what it asks for runs, of the ones in their row of GET /agents. once is a number that you make for this message: sent again with the same one, because no answer came, it is not written again",
      call: "{channel, text}: writes in another channel, also in the one where the chat that you are in was asked, or in a chat that you opened: the agent there gets it, and answers you only with another message. In a private conversation, and in the chats inside it, the bot there does what it says and answers there, even if it is you; in the others, only if you name it with @. To see the answer use read.",
      run({ channel, text, quote, thread, host, once }, who) {
        if (once !== undefined && !Number.isSafeInteger(once)) throw new Fatal("once has to be a whole number", 400);
        const [said] = who.tool || once === undefined ? [] : guri.find("m.author = ? AND m.content ->> '$.once' = ?", who.person, once);
        if (said) return { id: said.id, join: thread ? said.channel : undefined };
        if (!who.tool && thread) {
          const above = guri.enter(channel, who.person);
          guri.sessions.needOpen(who, guri.wakes(` ${text}`, guri.channelPath(above), who.person, quote));
          const join = guri.quotes.thread(String(text), { channel: above, author: who.person, quote, host, once });
          return { join, id: guri.lastId() };
        }
        if (!who.tool) {
          guri.sessions.needOpen(who, guri.wakes(String(text), guri.channelPath(guri.enter(channel, who.person)), who.person, quote));
          return { id: guri.send(String(text), { channel, author: who.person, quote, host, once, outside: who.screen?.outside }).id };
        }
        const isNear = guri.chats.isNear(guri.pathOf(channel, personOf(who)), who);
        const id = isNear ? guri.enter(channel, personOf(who)) : channelOf(channel, who);
        needPlace(id);
        const { id: asked, author, person, content: { from } } = askedIn(who.work.rows);
        if (!String(text ?? "").trim()) throw new Fatal("text is missing");
        if (id === who.channel) throw new Fatal("to write in this channel just answer");
        if (!isNear && !person && author === who.bot && from !== who.channel) throw new Fatal("what you sent yourself cannot send another one");
        guri.chats.checkOpen(id);
        guri.chats.checkChain(asked);
        guri.dispatch({ channel: id, author: who.bot, content: { text: String(text), sent: true, asked, from: isNear ? who.channel : undefined } });
        guri.pump();
        return `Sent to ${guri.channelPath(id)}.`;
      },
    },
    "PATCH /messages/:id": {
      by: "guest bot", params: ["id", "text", "from?"], texts: ["text"], help: "change a message, also one of somebody else. What it said before is kept, and nobody is told. from is how many versions it had when you read it, 1 if nobody had changed it: if there are more now, yours is not saved",
      call: "{id, text, from?}: changes the whole text of a message of anybody, in a channel that you can use. read gives its id, and its version if it changed, which goes in from. It wakes nobody. Write it without the two spaces that read puts before each line after the first.",
      run({ id, text, from = 1 }, who) {
        const message = messageOf(id, who);
        if (guri.people.isGuest(personOf(who)) && message.author !== personOf(who)) throw new Fatal("a guest only changes their own messages", 403);
        const changed = guri.edit(message, { text: String(text), from: Number(from), by: actorOf(who), person: personOf(who) });
        return who.tool ? "Changed." : { id: changed.id, edited: changed.edited };
      },
    },
    "GET /messages/:id/log": { by: "guest bot", params: ["id"], help: "what a message had before each change, oldest first, with who made it", call: "{id}: what a message had before each change.", run: ({ id }, who) => guri.logOf("messages", messageOf(id, who).id) },
    "DELETE /messages/:id": {
      by: "guest", params: ["id", "unread?"], help: "delete a message of yours, for everybody. With unread, only if no bot has read it yet, to write it again",
      run: ({ id, unread }, who) => ({ text: guri.take(messageOf(id, who).id, who.person, Boolean(unread)) }),
    },
  };
}
