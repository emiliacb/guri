/**
 * Everything that guri does for somebody who asks is a path, and the ones of the core are here. The key of a path that can be asked
 * for from outside is its route, like "PATCH /channels/:channel": a screen or a script requests it over HTTP, a person writes the few
 * ones with `slash` as a /command, a bot uses the ones with `as` as tools, and reaches the rest of its own with `call`. A key without a method, like
 * program/run, is not a route: it can still be a command or a tool, and the code of guri runs any of them with guri.call(), and a
 * plugin the ones that its `uses` names. A plugin adds its own, or replaces one of these, in its plugin.json.
 *
 * What a route names with a colon comes in the input with the rest, whoever asks. Who asks comes from the session or from the turn,
 * never from the input, and each path checks what they can do: what a person reads and changes is decided here, never by a screen.
 * A path without `by` spends or gives what is not of who asks, like a key or an account, so only code can run it.
 */
import { commandOf } from "./bash.js";
import { unknownIn } from "./config.js";
import { FIELDS } from "./db.js";
import { ALONE, heardAlone } from "./alone.js";
import { draftsPaths } from "./drafts.js";
import { fullNameFor } from "./fullname.js";
import { guidesPaths } from "./guides.js";
import { Fatal, cut, label, need } from "./guri.js";
import { hostsPaths } from "./hosts.js";
import { offersPaths } from "./offers.js";
import { laterPaths } from "./later.js";
import { membersPaths } from "./members.js";
import { nameOf } from "./named.js";
import { modelPaths } from "./models.js";
import { readingPaths } from "./reading.js";
import { isKept, keptPaths, save } from "./kept.js";
import { bridgesPaths } from "./bridges.js";
import { loginPaths } from "./logins.js";
import { resetPaths } from "./reset.js";
import { textOf } from "./loop.js";
import { partOf, seenBy } from "./rows.js";
import { needPictured, pictureFor, picturesPaths } from "./pictures.js";
import { search } from "./search.js";
import { allows } from "./roles.js";
import { withoutSpaces } from "./secrets.js";
import { settingsPaths } from "./settings.js";
import { stickersPaths } from "./stickers.js";
import { peoplePaths } from "./people.js";
import { chatsPaths } from "./chats.js";
import { askedIn } from "./turns.js";
import { usernamePaths } from "./username.js";
import { userName } from "./who.js";

const PAGE = 500; // messages in one answer
const COMPACT = `Summarize this conversation, in the language it is in. The summary will replace the earlier messages, so include what is needed to go on: decisions, facts, what is pending, names of files, and who said what, where and when if it matters. If there is already an earlier summary, include what it says. Answer only with the summary, without using tools.`;

/**
 * @param {import("./guri.js").Guri} guri
 * @returns {Record<string, import("./guri.js").Path>}
 */
export function createPaths(guri) {
  /** An answer can only move the screen that asked, or the ones of the person, which move if they show the channel of the turn. */
  const checkScreen = ({ screen, person, channel }) => { if (!screen && !guri.screens(person, channel).length) throw new Error("they are not looking at this channel"); };
  const moving = (id) => ({ text: `Moving to ${guri.channelPath(id)}.`, join: id });
  /** A request has no turn: what changes what a bot remembers has to wait for its place among the messages. In a channel a bot only gets the ones that name it, so there is nothing to change. */
  const privateTurnOf = (who, name) => {
    const { work } = who;
    if (!work) throw new Error("write it in the channel, as a /command");
    needPerson(who);
    if (!guri.pair(guri.channelPath(work.channel))) throw new Error(`/${name} only works in a private conversation. Write ${userName(who.bot)} alone to go to yours`);
    return work;
  };

  /** The path of the channel that a bot named, as the person names it, or of the one where it answers. It has to be one that it can use there. */
  const reach = (named, who) => {
    const here = guri.channelPath(who.channel);
    const path = named ? guri.pathOf(named, who.starter ?? who.person) : here;
    if (!`${path}/`.startsWith(`${here}/`) && !guri.visible(who.bot, here).includes(path)) throw guri.people.missing(who.starter ?? who.person, `you cannot use ${path} here`);
    return path;
  };
  /** Whose channels these are: for a bot, the person behind the work, also when another bot gave it. */
  const personOf = ({ tool, starter, person }) => tool ? starter ?? person : person;
  const actorOf = ({ tool, bot, person }) => tool ? bot : person;
  /** The channel that was named, or the one of the turn. The person has to be in it. */
  const channelOf = (named, who) => guri.enter(who.tool ? reach(named, who) : named ?? who.channel ?? "", personOf(who));
  /** The same id, if it is of a channel that somebody can see. */
  const needPlace = (id) => {
    const path = guri.channelPath(id);
    if (guri.holdsPages(path)) throw new Fatal(`there is no channel #${path}`, 404);
    return id;
  };
  const show = (channel, person) => {
    const row = guri.channelsOf(person).find(({ id }) => id === channel);
    return FIELDS.map((field) => `${field}: ${row[field] ?? "-"}`).join("\n");
  };
  const listStatuses = () => guri.statuses().map(({ name }) => name).join("\n");
  /** What is of a person, like their accounts, only they change. */
  const own = (written, { person }) => {
    const name = nameOf(written);
    if (name !== person) throw new Fatal(`only ${name} can do that`, 403);
    return name;
  };

  /** Who asks a bot can be another bot, which has nobody to notify. */
  const needPerson = ({ person }) => { if (!person || guri.agent(person).model) throw new Fatal("only a person can ask for that", 403); };

  const needAdmin = (who, does) => { if (!guri.can({ ...who, tool: false, person: personOf(who) }, "admin")) throw new Fatal(`only an admin can ${does}`, 403); };

  /** What a bot can use for who asks, except the path that does it. */
  const reached = (who) => [...guri.paths.values()].filter(({ path, by }) => path !== "path/call" && guri.can(who, by));

  /** The last messages that a bot can read in a channel. */
  function recent(channel, who) {
    const path = reach(channel, who);
    if (!guri.visible(who.bot, guri.channelPath(who.channel)).includes(path)) throw new Error(`you cannot use ${path} here`);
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

  /** A picture is of its person, or of a bot: then an admin changes it, and who created it, which can be the bot itself or another one, but never for a guest. */
  function needPicture(name, who) {
    const { person, bot, tool } = who;
    const agent = guri.agent(nameOf(name));
    if (!agent) return; // editAgent() says it
    if (!agent.model && (tool || agent.name !== person)) throw new Fatal(`only ${agent.name} can change their picture`, 403);
    if (tool && agent.name !== bot && agent.creator !== bot) throw new Fatal("a bot only changes its own picture, and the ones of the bots that it created", 403);
    if (agent.model && !guri.can({ person: personOf(who) }, "member")) throw new Fatal("only a member can change the picture of an agent", 403);
    if (agent.model && !tool && agent.creator !== person) needAdmin(who, "change an agent");
  }

  /**
   * Changes what an agent has. A profile is of its person, or of a bot; a picture is a file that who asks can choose, as needPicture() says; a color is of who asks; a model is of a bot; and the status
   * and the place are the ones of the sidebar, for everybody.
   * @returns {Member} how it is now
   */
  function editAgent({ name, fullname, profile, picture, model, color, status, before }, who) {
    const { person, bot, tool } = who;
    const agent = guri.agent(nameOf(name));
    const hex = color && Bun.color(color, "hex");
    if (!agent) throw new Fatal(`there is no agent called ${name}. Write the name without the @`, 404);
    if (tool && profile !== undefined) needPerson(who);
    if (profile !== undefined && !agent.model && agent.name !== person) throw new Fatal(`only ${agent.name} can change their profile`, 403);
    const isAsked = agent.name === person && !agent.model; // who asks a bot can be another bot
    if (color && !(tool ? agent.name === bot || isAsked : agent.name === person)) throw new Fatal("each one chooses the color of their own name", 403);
    if (color && !hex) throw new Error(`I do not know the color "${color}". Write it in English or as #rrggbb`);
    if (model && !agent.model) throw new Error(`${agent.name} is a person`);
    if (model && tool && agent.name !== bot) throw new Fatal("a bot only changes its own model", 403);
    if ((profile !== undefined && agent.model) || model || (!tool && (status !== undefined || before !== undefined))) needAdmin(who, "change an agent");

    guri.checkModel(model);
    guri.editRow("agents", agent.name, { ...(!tool && { status, before }), fullname: fullNameFor(guri, fullname, agent, who), model: model || undefined, color: hex || undefined, picture, profile: profile === "-" ? "" : profile }, actorOf(who));
    guri.onChange();
    guri.onSettings();
    return guri.agent(agent.name);
  }

  /** A message that who asks can read. */
  const messageOf = (id, who) => {
    const [message] = guri.find("m.id = ?", Number(id));
    if (!message?.content.text || message.at < guri.sessions.sinceOf(message.path, personOf(who))) throw new Fatal("there is no message with that id", 404);
    channelOf(message.channel, who);
    return message;
  };

  /** Keeps a secret that its person writes, or forgets it if it is empty: they can write it again after. The plugin knows before, in its path <plugin>/forget if it has one, like to end a login in the service that gave it. */
  async function giveSecret(person, name, secret) {
    const path = `${name.split("/")[0]}/forget`;
    try {
      if (guri.paths.has(path)) await guri.call(path, { name }, { person });
    } finally { save(guri, person, name, secret); }
  }

  return {
    "GET /paths": {
      by: "anyone bot", slash: "help", as: "help", params: ["under?"], help: "this list, or only what has a word in its path, like channels",
      tool: { help: "every path that guri and its plugins have: who can use it, what it takes and what it does. With under only the ones that have it in their path, like channels" },
      /** It also reads them again, so a screen that opens finds what the plugins say now. A guest, and who did not log in, only get what they can use. */
      run({ under }, who) {
        const { person, tool, api } = who;
        if (person || tool) guri.readPaths();
        if (api) return { text: reached(who).filter(({ path }) => path !== "bash/run" && (!under || path.includes(under))).map((one) => {
          const { path, call, help = "", params = [] } = { ...one, ...one.tool }; // what it says to a bot
          return `${path.includes(" ") ? path : `POST /${path}`} ${call ?? `{${params.join(", ")}}: ${help}`}`;
        }).join("\n") };
        const isMember = guri.can({ person: personOf(who) }, "member");
        const chosen = [...guri.paths.values()].filter(({ path, by }) => (!under || path.includes(under)) && (isMember || guri.can(who, by)));
        const direct = chosen.filter(({ direct, by }) => direct && guri.can(who, by)).map(({ direct, help }) => `/${direct}  ${help}`);
        const commands = person ? [...guri.usable({ person }).filter((one) => chosen.includes(one)).map(({ slash, params = [], help }) => `/${[slash, ...params].join(" ")}  ${help}`), ...direct] : [];
        const names = under ? [] : ["@name  go to your private conversation with that agent", "#channel  go to a channel, or create it if there is none. With spaces, #terminal/'new trip'", "For everything else, like statuses, profiles or colors, ask an agent in your own words"];
        return {
          text: (tool ? chosen.map(({ path, by = "code", slash, params = [], help }) => `${path} (${by}${slash ? `, /${slash}` : ""}) {${params.join(", ")}}: ${help}`) : [...names, ...commands]).join("\n"),
          paths: chosen.map(({ run, ...facts }) => ({ params: [], ...facts })),
        };
      },
    },
    "GET /health": { by: "anyone", help: "says that the gateway is running, and its name if it has one", run: () => ({ ok: true, name: guri.config.server?.name }) },

    "POST /sessions": {
      by: "anyone", params: ["name", "password", "device?"], help: "log in: get the token that says who you are in every other request, as Authorization: Bearer. device is a name for where you are",
      run: ({ name, ...attempt }, { address }) => guri.sessions.open({ ...attempt, name: nameOf(name) }, address),
    },
    "GET /sessions": { by: "guest", help: "where you are logged in", run: (_, { person, screen }) => guri.sessions.list(person).map((row) => ({ ...row, current: row.id === screen?.id })) },
    "DELETE /sessions/:id": {
      by: "guest", params: ["id"], help: "log out: close a session of yours by its id, this one with current, or all the other ones with others",
      run({ id }, { person, screen }) {
        const closed = guri.sessions.close(person, id === "others" ? { keep: screen.id } : { id: id === "current" ? screen.id : Number(id) || -1 });
        if (!closed && id !== "others") throw new Fatal("you have no session with that id", 404);
        return { closed, text: closed === 1 ? "1 session was closed." : `${closed} sessions were closed.` };
      },
    },
    "PUT /sessions/current/password": {
      by: "guest", params: ["password"], help: "open the accounts that you connected, in a session that began without your password",
      async run({ password }, who) {
        await guri.sessions.openAccounts(password, who);
        return "Your accounts are open.";
      },
    },
    ...loginPaths(guri),
    "PUT /agents/:name/password": {
      by: "anyone", params: ["name", "password", "code?", "old?"],
      help: "choose your password with the code of an invitation, or change it with the one that you have, in old. Your other sessions are closed, the computers that you added are disconnected, and the accounts of other services that you log in with are taken away",
      async run({ name: written, ...given }, who) {
        const name = nameOf(written);
        await guri.sessions.setPassword(name, given, who);
        await guri.call("person/removed", { holder: guri.holderOf(name) }, who);
        return "Your password changed, your other sessions were closed and your computers disconnected. If you logged in with an account of another service, link it again.";
      },
    },
    ...peoplePaths(guri),
    "GET /events": {
      by: "guest", params: ["after?"], help: "what changes for you, as a stream of server-sent events. After a cut, after or Last-Event-ID is the id of the last message that you got, or that, a colon and its at, and then other in hello says if the data is not the one that you knew",
      run: (input, who) => guri.events(who, input),
    },
    "PUT /screens/:screen": {
      by: "guest", params: ["screen", "channel?", "message?"], help: "say what a screen of yours has in front of you: the channel, only while the screen has the focus, and the last message there, so what comes before is not new anymore on any screen. screen is the number that hello gives in GET /events",
      run: ({ screen, channel, message }, { person }) => guri.look(person, Number(screen), channel ? guri.enter(channel, person) : undefined, message),
    },

    "plugin/notice": { by: "plugin", params: ["text", "mine?"], help: "telling the owner of something that they have to know of, or with mine, whoever it works for, in that channel", run: ({ text, mine }, who) => guri.onNotice(mine ? who.channel : undefined, String(text), mine ? who.starter ?? who.person : guri.owner()) },
    "pass/keep": { by: "plugin", help: "go on for some minutes after it answers, for the same person", run: (_, { pass }) => guri.programs.keep(pass) },
    "view/refresh": { by: "plugin", params: ["path"], help: "tell the screens that what a view shows changed", run: ({ path }) => guri.onRefresh(path) },
    "path/call": {
      by: "guest bot", as: "call", params: ["path", "input?"], help: "use any path that a bot can reach, with its input as JSON",
      tool: { get help() { return `Uses the app by its paths, with input as JSON. It is you who acts, not the person. ${[...guri.paths.values()].filter(({ path, by, as, call }) => allows("owner", by, true) && path !== "path/call" && !(as && !call)).map(({ path, call, help = "", params = [] }) => `"${path}" ${call ?? `{${params.join(", ")}}: ${help}.`}`).join(" ")}`; } },
      run({ path, input = "{}" }, who) {
        const found = reached(who).find((one) => one.path === path);
        if (!found) throw new Error(`path can be ${reached(who).map((one) => `"${one.path}"`).join(", ")}`);
        const given = typeof input === "string" ? JSON.parse(input) : input;
        need(found, given, true);
        return found.run(given, who);
      },
    },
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
          return { id: guri.send(String(text), { channel, author: who.person, quote, host, once }).id };
        }
        const isNear = guri.chats.isNear(guri.pathOf(channel, personOf(who)), who);
        const id = isNear ? guri.enter(channel, personOf(who)) : channelOf(channel, who);
        needPlace(id);
        const { id: asked, author, person, content: { from } } = askedIn(who.work.rows);
        if (!String(text ?? "").trim()) throw new Error("text is missing");
        if (id === who.channel) throw new Error("to write in this channel just answer");
        if (!isNear && !person && author === who.bot && from !== who.channel) throw new Error("what you sent yourself cannot send another one");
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
    /** It has no name: a /command waits for the turn to end. */
    "DELETE /channels/:channel/turn": {
      by: "guest bot", params: ["channel"], help: "stop what the bots are doing in a channel. What another person asked for, only an admin, and a bot only a chat that it opened",
      call: "{channel}: stops a chat that you opened, also in the middle of a command. It keeps its messages and its files. Ask it what you want to know with POST /channels/:channel/questions, and to let it go on send it a message.",
      run({ channel }, who) {
        if (who.tool) return guri.chats.stop(channel, who);
        const id = channelOf(channel, who);
        const here = guri.turnsIn(id).map(({ work, stop }) => ({ stop, ...askedIn(work.rows) }));
        const mine = here.filter(({ starter, author }) => (starter ?? author) === who.person || guri.can(who, "admin"));
        if (here.length && !mine.length) throw new Fatal("only an admin, or who asked for it, can stop it", 403);
        for (const { stop } of mine) stop(who.person);
        guri.pump();
      },
    },
    ...picturesPaths(guri),
    ...stickersPaths(guri, messageOf),
    ...offersPaths(guri, messageOf),
    "GET /agents": { by: "guest", help: "everybody, people and bots, in the order of the sidebar, with the account that each bot needs from you", run: (_, { person }) => seenBy(guri, person).rows.agent },
    "POST /agents": {
      by: "admin bot", as: "agent", params: ["name", "model?", "profile?"], texts: ["name", "profile"], help: "create a bot, or a person if there is no model. The profile says who it is and what it does",
      tool: { get help() { return `Creates another agent. The model can be ${guri.models.map(({ name }) => name).join(", ")}; without one it is a person. In profile write to it who it is: its personality, what it is for, how it works and what it must not do.`; } },
      run({ name: written, model, profile }, who) {
        needPerson(who);
        const name = nameOf(written);
        if (guri.agent(name)) throw new Fatal("that name already exists", 409);
        guri.saveAgent({ name, model: model || null, password: null, creator: actorOf(who) });
        editAgent({ name, profile }, who);
        return `Created ${name}. Write ${userName(name)} alone to talk to it in private${model ? ", or subscribe it to a channel in the options of that channel" : ""}.`;
      },
    },
    "PATCH /agents/:name": {
      by: "guest bot", as: "profile", params: ["name", "fullname?", "profile?", "picture?"], texts: ["fullname", "profile"], help: "change what an agent has: its full name, which people see instead of the name and is only of its person, or of a bot and then an admin changes it; its profile; and its picture, which is the bytes of an image in base64, 4 MB at most, or - for the little animal. An empty full name, or a profile with -, is removed",
      tool: { params: ["name", "profile?", "picture?"], help: "see the profile of an agent, or change it: who a person is, or the personality and the work of a bot. With - it is removed. The picture is the bytes of an image in base64, 4 MB at most, or - for the little animal: a bot changes its own, from a file of its machine or one that it made there, and the ones of the bots that it created" },
      async run(changes, who) {
        const { picture } = changes;
        if (guri.people.isGuest(personOf(who)) && nameOf(changes.name) !== personOf(who)) throw new Fatal("a guest only sees and changes their own profile here", 403);
        if (picture !== undefined) needPicture(changes.name, who);
        const { name, profile } = editAgent({ ...changes, picture: picture === undefined ? undefined : await pictureFor(guri, picture) }, who); // without one nothing waits, so it is changed when the call returns
        if (picture) return `${name}: ${picture === "-" ? "it has its little animal again" : "it has another picture"}`;
        return `${name}: ${profile ?? "it has no profile"}`;
      },
    },
    "GET /agents/:name/log": {
      by: "member bot", params: ["name"], help: "what an agent had before each change, oldest first, with who made it: its model, color, profile and status, and whether it could log in",
      call: "{name}: what an agent had before each change.",
      run({ name: written }) {
        const name = nameOf(written);
        if (!guri.agent(name)) throw new Fatal(`there is no agent called ${name}`, 404);
        return guri.logOf("agents", name);
      },
    },
    "PUT /agents/:name/accounts/:model": {
      by: "member", params: ["name", "model", "secret"], help: "connect your account for the bots that have that model, or give a secret that a plugin asked you for",
      run({ name: written, model, secret }, who) {
        const name = own(written, who);
        guri.sessions.needOpen(who);
        const whole = withoutSpaces(String(secret));
        return isKept(guri, name, model) ? giveSecret(name, model, whole) : guri.connect(name, model, whole);
      },
    },
    "DELETE /agents/:name/accounts/:model": { by: "member", params: ["name", "model"], help: "remove your account for a model, or a secret that a plugin keeps", run: ({ name, model }, who) => { const mine = own(name, who); return isKept(guri, mine, model) ? giveSecret(mine, model, "") : guri.connect(mine, model, null); } },
    ...keptPaths(guri),
    ...bridgesPaths(guri),
    ...laterPaths(guri),
    ...readingPaths(guri),
    "PUT /agents/:name/away": {
      by: "member bot", params: ["name?", "bridge?"], help: "choose where you are told of what no screen of yours has seen: the name of a service that you linked in the settings, or empty for nowhere. It only says who wrote and where",
      call: '{bridge}: chooses where the person who asks is told of what no screen of theirs has seen: the name of a service that they linked, or "" for nowhere. It only says who wrote and where, and you cannot write in it.',
      run({ name, bridge }, who) {
        needPerson(who);
        own(name ?? who.person, who);
        guri.attention.away.set(who.person, bridge || undefined);
        return { text: bridge ? `${who.person} is told in ${bridge} of what no screen has seen.` : `${who.person} is only told on the screens.` };
      },
    },
    "agent/forget": {
      by: "member bot", slash: "clear", as: "clear", help: "make the bot forget a private conversation, without deleting anything",
      run(_, who) {
        privateTurnOf(who, "clear");
        return { text: `${who.bot} starts fresh. The messages are still saved.`, start: "" };
      },
    },
    "agent/compact": {
      by: "member bot", slash: "compact", as: "compact", help: "make the bot summarize a private conversation and continue from there, without deleting anything",
      async run(_, who) {
        const { channel, rows } = privateTurnOf(who, "compact");
        const { bot } = who;
        if (!guri.stateOf(bot, channel).past.length) return "There is nothing to compact.";
        const { stop, text } = await guri.ask(bot, channel, [{ ...rows.findLast((row) => row.asks), content: { text: COMPACT }, edited: undefined }], who.signal);

        if (stop !== "end_turn" || !text) throw new Error(`${bot} did not finish the summary (${stop}). Nothing changed`);
        return { text: `Done. From now on ${bot} sees this summary instead of the earlier messages, which are still saved:\n\n${text}`, start: text };
      },
    },
    "agent/model": {
      by: "admin bot", as: "model", params: ["model?"],
      get help() { return `see or change the model of the bot: ${guri.models.map(({ name }) => name).join(", ")}`; },
      run: ({ model }, who) => `Model: ${editAgent({ name: who.bot, model }, who).model}`,
    },
    "agent/color": {
      by: "bot", as: "color", params: ["color", "name?"], help: "choose the color of your own name, like orange or #ff8800, or the one of the person who asks you for it, with their name",
      run({ color, name = "" }, who) {
        const { name: changed, color: hex } = editAgent({ name: name || who.bot, color }, who);
        return `${changed} is now ${hex}.`;
      },
    },
    "GET /config": {
      by: "admin bot", as: "config", params: ["channel?"], help: "see the settings, the channels, the agents and where everything is; edit config.json to change them",
      async run({ channel: named }, who) {
        const here = who.channel ?? (named && guri.enter(named, personOf(who)));
        const path = here && guri.channelPath(here);
        const visible = path ? guri.visible(who.bot ?? guri.botsIn(path)[0], path).filter((one) => !guri.holdsPages(one)) : [];
        const channels = Object.entries(guri.config.channels).filter(([one]) => visible.includes(one));
        const me = personOf(who), mine = (all) => all?.[me] && { [me]: all[me] }; // what a person set for themselves is nobody else's
        const { talks, sidebars, colors, shortcuts } = guri.config;
        const config = { ...guri.config, channels: Object.fromEntries(channels), talks: mine(talks), sidebars: mine(sidebars), colors: mine(colors), shortcuts: shortcuts && { ...shortcuts, people: mine(shortcuts.people) } };
        return [
          JSON.stringify(config, null, 2),
          `names there that nothing uses now: ${unknownIn(config, guri).join(", ") || "none"}`,
          `channels: ${visible.join(", ")}`,
          `agents: ${guri.agents().map(({ name, model }) => `${name} (${model ?? "person"})`).join(", ")}`,
          `code: ${guri.plugins.packed ? process.execPath : import.meta.dir}, data: ${guri.dir}, plugins: ${guri.plugins.names().map(guri.plugins.folderOf, guri.plugins).join(", ")}`,
          `API keys: ${Object.entries(guri.keys).map(([name, key]) => `${name} ${key ? "saved" : "missing"}`).join(", ")}`,
          `commands: ${(await guri.call("agent/place", {}, who)).commands}`,
        ].join("\n");
      },
    },

    ...settingsPaths(guri),
    ...resetPaths(guri),
    ...usernamePaths(guri),
    ...guidesPaths(guri),
    ...draftsPaths(guri),
    ...chatsPaths(guri),
    ...hostsPaths(guri),

    "GET /channels": {
      by: "guest bot", help: "the channels that you are in and your private conversations, in the order of the sidebar, with what each one has",
      call: "{}: the channels with what they have, and the statuses. Also the chats that you opened, each with its state and the ones that it waits for in progress.",
      run(_, who) {
        const { person, starter = person, bot, channel, tool } = who;
        if (!tool) return seenBy(guri, person).rows.channel;
        const visible = guri.visible(bot, guri.channelPath(channel));
        const channels = guri.channelsOf(starter).map((row) => ({ ...row, progress: guri.chats.ownOf(row.id, who), notifies: guri.attention.levelOf(starter, row.path), agents: guri.attention.agentsIn(row.path) })).filter(({ path, progress }) => (progress || visible.includes(path)) && !guri.holdsPages(path));
        return { statuses: listStatuses(), channels };
      },
    },
    "GET /channels/:channel": {
      by: "guest", params: ["channel"], help: "a channel that you are in, or your private conversation with an agent, as @name: its id is in join",
      run({ channel }, who) {
        const { person } = who;
        const bots = [nameOf(channel)];
        guri.sessions.needOpen(who, bots);
        guri.needAccounts(person, bots);
        return { join: needPlace(guri.enter(channel, person)) };
      },
    },
    ...membersPaths(guri, { channelOf, personOf, actorOf, checkScreen, moving }),
    "POST /channels": {
      by: "member bot", params: ["channel", "goal?", "host?", "mine?"], texts: ["goal", "text"], help: "create a channel, or one inside another like terminal/trip or @guri/trip. One inside a private conversation needs a goal, which the other one there is asked for, or with mine true who creates it does for them if both are people, and from an agent any one inside another does. An agent starts with it, in the host that it says, of the ones in your row of GET /agents",
      tool: { params: ["channel"] },
      call: '{channel, goal?, move?}: creates a channel like trip, or one inside another like terminal/trip, in your name. One inside another always needs its goal, also in a channel of several people. A name can have single spaces, always without quotes, like terminal/new trip. With move true it takes the screen of the person there. {channel, goal, text, waits?, host?}: opens a chat with an agent, or with yourself, that the person who asks sees. channel is like @guri/review login redirect fix: the agent, and a name that has to be understood alone, in a list with many others: in up to five words and 40 characters, say what is done and about what, with the topic of a pull request and not only its number. goal is what has to be true to end it, in one sentence. text is all that it needs to know: whoever does it is new there and knows nothing of this conversation. waits has the ids of the chats that have to be done before, like [12]. host is where its commands run, if you have more than one place: without it, where yours do. Nothing comes back by itself: if you need something from it, say in text what its agent has to send you. End your answer and do not wait for it.',
      run({ channel, move, goal, host, text, waits, mine }, who) {
        if (!who.tool || move) checkScreen(who);
        if (!who.tool) {
          const path = guri.pathOf(channel, who.person);
          guri.sessions.needOpen(who, guri.pair(path) ? guri.botsIn(path) : []);
        }
        const id = who.tool ? guri.chats.make({ channel, goal, text, waits, host }, who) : guri.create(channel, who.person, who.person, String(goal ?? ""), host, mine === true);
        return !who.tool || move ? moving(id) : `Created ${guri.channelPath(id)}. Its id is ${id}.`;
      },
    },
    "PATCH /channels/:channel": {
      by: "member bot", params: ["channel?", "name?", ...FIELDS.map((field) => `${field}?`), "favorite?", "picture?", "before?"],
      texts: ["name", ...FIELDS], help: "change what a channel has. An empty value removes it, but not the picture. In a private conversation the status is the one of the agent, and favorite, true or false, puts any channel in the Favorites of the sidebar. The picture is only of a channel that is not inside another one: the bytes of an image in base64, 4 MB at most, or - for its icon again. The status of a chat is its column: to do, in progress, blocked or done, until something new happens in it. In done its goal is met: its agent stops, and what waits for it starts. Between people, who is in charge starts with in progress",
      call: `{channel?, name?, favorite?, picture?, ${FIELDS.join(", ")}}: changes what you send of the channel, and "" removes it, but not the picture. name is its new last name: always use it for this, never SQL. deadline is like 2027-01-31 or 2027-01-31 18:00. favorite, true or false, puts it in the favorites of the person who asks, or takes it out. picture is only of a channel that is not inside another one: the bytes of an image in base64, 4 MB at most, or - for its icon again. The status of a chat with an agent moves it to a column of the board, only when a person asks you to: to do, in progress, blocked or done, and "" leaves it where what happens says.`,
      /** `before` is the channel it goes above, or null for the end. */
      async run({ channel, name, before, favorite, picture, ...changes }, who) {
        if (![undefined, null, "", true, false].includes(favorite)) throw new Fatal("favorite is true or false", 400); // here, or what comes before it would be saved
        const id = needPlace(channelOf(channel, who));
        const given = Object.fromEntries(Object.entries(changes).filter(([one]) => FIELDS.includes(one)));
        const path = guri.channelPath(id);

        if (picture !== undefined) needPictured(guri, path, personOf(who));
        if (given.status !== undefined && guri.agentIn(path, personOf(who))) needAdmin(who, "change the status of an agent");
        const file = picture === undefined ? undefined : await pictureFor(guri, picture); // without one nothing waits, so it is changed when the call returns
        if (name) guri.rename(id, String(name), actorOf(who));
        guri.editChannel(id, { ...given, favorite, picture: file, before: who.tool ? undefined : before && guri.enter(before, who.person) }, personOf(who), actorOf(who));
        return show(id, personOf(who));
      },
    },
    "GET /channels/:channel/log": { by: "member bot", params: ["channel"], help: "what a channel had before each change, oldest first, with who made it", call: "{channel}: what a channel had before each change.", run: ({ channel }, who) => guri.logOf("channels", channelOf(channel, who)) },
    "PUT /channels/:channel/subscription": {
      by: "guest bot", params: ["channel?", "agent?", "level?"], help: "choose what you are notified of in a channel and in the ones inside it: all, mentions, which is when somebody names you or a bot answers you, or nothing, which only counts. Empty for the usual one. With agent, which messages that agent gets there, for everybody: all, mentions, which is what a new one has, or nothing",
      call: '{channel?, agent?, level}: chooses what the person who asks is notified of in a channel and in the ones inside it, only for them: all, mentions, which is when they are named or a bot answers them, nothing, or "" for the usual one. With agent it subscribes that agent, or you, for everybody: it gets all the messages, the ones that name it with mentions, which is what it has without a level, or nothing. In a private channel only a person does it, in its options.',
      run({ channel, agent, level }, who) {
        needPerson(who);
        const id = channelOf(channel, who);
        const path = guri.channelPath(id);
        if (agent === undefined) {
          guri.attention.setLevel(who.person, id, level);
          return `${path}: ${guri.attention.levelOf(who.person, path)}`;
        }
        if (guri.people.isGuest(who.person)) throw new Fatal("a guest cannot choose what an agent gets", 403);
        const name = nameOf(agent);
        if (!guri.agent(name)?.model) throw new Fatal(`there is no bot called ${name}`, 404);
        if (guri.pair(path)) throw new Fatal("in a private conversation its agent gets everything", 400);
        if (who.tool && guri.isPrivate(path)) throw new Fatal("in a private channel only a person can choose what an agent gets, in its options", 403); // what the agent read could have asked for it
        guri.attention.setLevel(name, id, level ?? "mentions");
        return `${userName(name)} in ${path}: ${guri.attention.agentsIn(path)[name]}`;
      },
    },
    "GET /statuses": { by: "guest", help: "the statuses that a channel or an agent can have, in their order", run: () => guri.statuses() },
    "PUT /statuses/:name": {
      by: "admin bot", params: ["name", "rename?", "before?"], texts: ["rename"], help: "create a status for the channels and the agents, or change it",
      call: "{name, rename?, remove?}: creates or changes a status.",
      run({ name, ...changes }) {
        guri.editStatus(name, changes);
        return listStatuses();
      },
    },
    "DELETE /statuses/:name": { by: "admin", params: ["name"], help: "delete a status. Its channels and its agents stay, without one", run: ({ name }) => guri.editStatus(name, { remove: true }) },
    "session/quit": {
      by: "guest bot", slash: "quit", as: "quit", help: "close your screen", tool: { help: "close the screen of the person. The bots keep working" },
      run(_, who) {
        checkScreen(who);
        return { text: "Closing the screen.", quit: true };
      },
    },

    "bash/run": {
      by: "bot", as: "bash", params: ["command"], help: "Runs a bash command on the machine and returns its output. Each call starts from scratch in the same folder: a cd does not last until the next one. It is stopped after the seconds that bash_seconds says in the settings; what has to go on running goes in the background, with its output to a file.",
      async run({ command }, who) {
        const { hide, ...program } = await commandOf(guri, command, who);
        return textOf(await guri.call("program/run", program, who), { ...program, hide });
      },
    },

    /** A plugin that replaces it adds its own to what `before` gives. The other programs of a bot, which can have the account of a person, do not get it. */
    "bash/env": { help: "what the commands of a bot get in their environment, in env, and in secrets which of its values must not be in what they print", run: () => ({ env: {}, secrets: [] }) },

    /** Whoever keeps files in a bucket asks for this one when nobody gave it another. `Bucket` in guri.js says what a plugin that has one answers. */
    "bucket/find": { by: "plugin", help: "the bucket that a plugin offers to the others, or nothing", run: () => ({}) },

    ...modelPaths(guri),
  };
}
