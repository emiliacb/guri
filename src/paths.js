/**
 * Everything that guri does for somebody who asks is a path, like channel/rename, and the ones of the core are here. A screen calls
 * them through the gateway, a person writes the ones that have a name as a /command, a bot uses those as tools, and the code of guri
 * and of the plugins runs any of them with guri.call(). A plugin adds its own, or replaces one of these, in its plugin.json.
 *
 * Who asks comes from the connection or from the turn, never from the input, and each path checks what they can do. A path without
 * `by` spends or gives what is not of who asks, like a key or an account, so only code can run it.
 */
import { userInfo } from "node:os";
import { join } from "node:path";
import { FIELDS } from "./db.js";
import { attach, runProgram } from "./gateway.js";
import { Fatal, cut, label } from "./guri.js";
import { askedIn } from "./turns.js";

const LOGIN_TRIES = 3; // in one connection
const COMPACT = `Summarize this conversation, in the language it is in. The summary will replace the earlier messages, so include what is needed to go on: decisions, facts, what is pending, names of files, and who said what, where and when if it matters. If there is already an earlier summary, include what it says. Answer only with the summary, without using tools.`;

/** What can follow the name in /status. */
const CHANGES = {
  pin: () => ({ pinned: true }), unpin: () => ({ pinned: false }), collapse: () => ({ collapsed: true }), expand: () => ({ collapsed: false }),
  key: (key) => ({ key }), rename: (rename) => ({ rename }), delete: () => ({ remove: true }),
};

/**
 * @param {import("./guri.js").Guri} guri
 * @returns {Record<string, import("./guri.js").Path>}
 */
export function createPaths(guri) {
  /** An answer can only move the screen that asked, or the ones where the person looks at the channel of the turn. */
  const checkScreen = ({ screen, person, channel }) => { if (!screen && !guri.screens(person, channel).length) throw new Error("they are not looking at this channel"); };
  const moving = (id) => ({ text: `Moving to ${guri.channelPath(id)}.`, join: id });
  /** A screen has no turn: what changes what a bot remembers has to wait for its place among the messages. */
  const turnOf = ({ work }) => {
    if (!work) throw new Error("write it in the channel, as a /command");
    return work;
  };
  /** As turnOf(), in a private conversation: in a channel a bot only gets the messages that name it, so there is nothing to change. */
  const privateTurnOf = (who, name) => {
    const work = turnOf(who);
    if (!guri.pair(guri.channelPath(work.channel))) throw new Error(`/${name} only works in a private conversation. Write @${who.bot} alone to go to yours`);
    return work;
  };

  /** The path of the channel that a bot named, as the person names it, or of the one where it answers. It has to be one that it can use there. */
  const reach = (named, { bot, person, channel }) => {
    const here = guri.channelPath(channel);
    const path = named ? guri.pathOf(named, person) : here;
    if (!`${path}/`.startsWith(`${here}/`) && !guri.visible(bot, here).includes(path)) throw new Error(`you cannot use ${path} here`);
    return path;
  };
  /** The channel that was named, or the one where who asks is. The person has to be in it. */
  const channelOf = (named, who) => guri.enter(who.tool ? reach(named, who) : named ?? who.channel ?? "", who.person);
  const show = (channel, person) => {
    const row = guri.channelsOf(person).find(({ id }) => id === channel);
    return FIELDS.map((field) => `${field}: ${row[field] ?? "-"}`).join("\n");
  };
  const listStatuses = () => guri.statuses().map(({ name, key, pinned, collapsed }) => [name, key && `key ${key}`, pinned && "pinned", collapsed && "collapsed"].filter(Boolean).join(", ")).join("\n");

  /** What a bot can use, except the path that does it. */
  const reached = () => [...guri.paths.values()].filter(({ path, by }) => by?.includes("bot") && path !== "path/call");

  const saveProfile = (name, profile) => { if (profile) guri.sql("UPDATE agents SET profile = ? WHERE name = ?", profile === "-" ? null : profile, name); };

  const workspace = join(guri.dir, "workspace");

  return {
    "path/list": {
      by: "guest person bot", as: "help", params: ["under?"], help: "this list, or only what starts with a name, like channel",
      tool: { help: "every path that guri and its plugins have: who can use it, what it takes and what it does. With under only the ones that start with it, like channel" },
      /** It also reads them again, so a screen that opens finds what the plugins say now. Before logging in it only gives what a screen is made of, and what a guest can reach. */
      run({ under }, { person, tool }) {
        guri.readPaths();
        const all = person || tool || guri.paths.has(`${under}/ui/open`);
        const chosen = [...guri.paths.values()].filter(({ path, by }) => (!under || path.startsWith(`${under}/`)) && (all || by?.includes("guest")));
        const commands = person ? guri.usable("person").filter((one) => chosen.includes(one)).map(({ as, params = [], help }) => `/${[as, ...params].join(" ")}  ${help}`) : [];
        const names = under ? [] : ["@name  go to your private conversation with that agent", "#channel  go to a channel you are in"];
        return {
          text: (tool ? chosen.map(({ path, by = "code", as, params = [], help }) => `${path} (${by}${as ? `, /${as}` : ""}) {${params.join(", ")}}: ${help}`) : [...names, ...commands]).join("\n"),
          paths: chosen.map(({ run, ...facts }) => ({ params: [], ...facts })),
        };
      },
    },

    "session/open": {
      by: "guest", params: ["name", "password"], help: "log in",
      async run({ name, password }, { screen }) {
        const hash = guri.agent(name)?.password;
        if (++screen.tries > LOGIN_TRIES) return void screen.close();
        if (!hash || !password || !await Bun.password.verify(password, hash)) throw new Error("Wrong username or password.");
        await guri.unlock(name, password);
        screen.person = name;
        return { person: name };
      },
    },
    "view/open": { by: "person", params: ["channel?"], help: "choose the channel that the screen shows, or none", run: ({ channel }, { screen }) => { screen.channel = channel; } },
    "view/refresh": { params: ["path"], help: "say that what a view returns changed, so the screens that show it ask for it again", run: ({ path }) => guri.onRefresh(path) },
    "path/call": {
      by: "bot", as: "call", params: ["path", "input?"], help: "use any path that a bot can reach, with its input as JSON",
      tool: { get help() { return `Uses the app by its paths, with input as JSON. It is you who acts, not the person. ${reached().filter(({ path }) => !guri.usable("bot").some((tool) => tool.path === path)).map(({ path, call, help = "", params = [] }) => `${path} ${call ?? `{${params.join(", ")}}: ${help}.`}`).join(" ")}`; } },
      run({ path, input = "{}" }, who) {
        const found = reached().find((one) => one.path === path);
        if (!found) throw new Error(`path can be ${reached().map((one) => one.path).join(", ")}`);
        const given = typeof input === "string" ? JSON.parse(input) : input;
        const missing = found.call ? undefined : (found.tool?.params ?? found.params ?? []).find((param) => !param.endsWith("?") && !given[param]);
        if (missing) throw new Error(`"${missing}" is missing`);
        return found.run(given, who);
      },
    },
    "message/send": {
      by: "person bot", params: ["channel", "text"], help: "write in a channel. From a person, what starts with / is a command",
      call: "{channel, text}: writes in another channel. In a private conversation, and in the channels inside it, the bot there takes it as a task and answers there, even if it is you; in the others, only if you name it with @. To see the answer use read.",
      run({ channel, text }, who) {
        if (!who.tool) return void guri.send(text, { channel, author: who.person });
        const id = channelOf(channel, who);
        const { author, person } = askedIn(who.work.rows);
        if (!String(text ?? "").trim()) throw new Error("text is missing");
        if (id === who.channel) throw new Error("to write in this channel just answer");
        if (!person && author === who.bot) throw new Error("a task cannot send another one");
        guri.dispatch({ channel: id, author: who.bot, content: { text: String(text), sent: true } });
        guri.pump();
        return `Sent to ${guri.channelPath(id)}.`;
      },
    },
    "message/take": {
      by: "person", params: ["id"], help: "take back a message of yours that no bot has read yet, to write it again",
      run: ({ id }, { person }) => ({ text: guri.take(id, person) }),
    },
    /** It has no name: a /command waits for the turn to end. */
    "turn/stop": {
      by: "person", params: ["channel?"], help: "stop what the bots are doing in a channel. What another person asked for, only the owner",
      run({ channel }, who) {
        const id = channelOf(channel, who);
        const here = [...guri.turns.values()].filter(({ work }) => work.channel === id).map(({ work, stop }) => ({ stop, ...askedIn(work.rows) }));
        const mine = here.filter(({ author, person }) => !person || [author, guri.owner()].includes(who.person));
        if (here.length && !mine.length) throw new Error(`only ${here[0].author} can stop it`);
        for (const { stop } of mine) stop.abort(who.person);
      },
    },
    "image/attach": { by: "person", params: ["data"], help: "save an image, in base64, and get the mark that names it in a message", run: ({ data }) => attach(undefined, guri.images, String(data)) },
    "account/connect": { by: "person", params: ["model", "secret?"], help: "connect the account that a model uses, or remove it without a secret", run: ({ model, secret }, { person }) => guri.connect(person, model, secret) },
    "channel/enter": {
      by: "person", params: ["channel"], help: "go to a channel you are in, or to your private conversation with an agent",
      run({ channel }, { person }) {
        guri.needAccounts(person, [String(channel).replace(/^@/, "")]);
        return { join: guri.enter(channel, person) };
      },
    },

    "bridge/link": { by: "person", as: "link", params: ["bridge?"], help: "write to the bots from another service: get the code to send from there, or see what you have linked", run: ({ bridge }, who) => guri.bridges.link(bridge, who) },
    "bridge/unlink": { by: "person", as: "unlink", params: ["bridge"], help: "ignore again what arrives from your account in that service", run: ({ bridge }, who) => guri.bridges.unlink(bridge, who) },

    "agent/create": {
      by: "person bot", as: "agent", params: ["name", "model?", "profile?"], help: "create a bot, or a person if there is no model. The profile says who it is and what it does",
      tool: { get help() { return `Creates another agent. The model can be ${guri.models.map(({ name }) => name).join(", ")}; without one it is a person. In profile write to it who it is: its personality, what it is for, how it works and what it must not do.`; } },
      run({ name, model, profile }) {
        if (guri.agent(name)) throw new Error("that name already exists");
        guri.saveAgent({ name, model: model || null, password: null });
        saveProfile(name, profile);
        return `Created ${name}. Write @${name} alone to talk to it in private${model ? ", or add it to the bots of a channel in config.json" : ""}.`;
      },
    },
    "agent/profile": {
      by: "person bot", as: "profile", params: ["name", "profile?"], help: "see the profile of an agent, or change it: who a person is, or the personality and the work of a bot. With - it is removed",
      run({ name, profile }, { person }) {
        const agent = guri.agent(name.replace(/^@/, ""));
        if (!agent) throw new Error(`there is no agent called ${name}. Write the name without the @`);
        if (profile && !agent.model && agent.name !== person) throw new Error(`only ${agent.name} can change their profile`);
        saveProfile(agent.name, profile);
        return `${agent.name}: ${guri.agent(agent.name).profile ?? "it has no profile"}`;
      },
    },
    "agent/forget": {
      by: "person bot", as: "clear", help: "make the bot forget a private conversation, without deleting anything",
      run(_, who) {
        privateTurnOf(who, "clear");
        return { text: `${who.bot} starts fresh. The messages are still saved.`, start: "" };
      },
    },
    "agent/compact": {
      by: "person bot", as: "compact", help: "make the bot summarize a private conversation and continue from there, without deleting anything",
      async run(_, who) {
        const { channel, rows } = privateTurnOf(who, "compact");
        const { bot } = who;
        if (!guri.states.get(bot).places[channel]?.past.length) return "There is nothing to compact.";
        const { stop, text } = await guri.ask(bot, channel, [{ ...rows.findLast((row) => row.asks), content: { text: COMPACT } }], who.signal);

        if (stop !== "end_turn" || !text) throw new Error(`${bot} did not finish the summary (${stop}). Nothing changed`);
        return { text: `Done. From now on ${bot} sees this summary instead of the earlier messages, which are still saved:\n\n${text}`, start: text };
      },
    },
    "agent/model": {
      by: "person bot", as: "model", params: ["model?"],
      get help() { return `see or change the model of the bot: ${guri.models.map(({ name }) => name).join(", ")}`; },
      run({ model }, { bot }) {
        if (!bot) throw new Error("there is no bot in this channel");
        if (model) guri.saveAgent({ ...guri.agent(bot), model });
        return `Model: ${guri.agent(bot).model}`;
      },
    },
    "agent/color": {
      by: "person bot", as: "color", params: ["color"], help: "choose the color of your own name, like orange or #ff8800",
      run({ color }, { tool, bot, person }) {
        const name = tool ? bot : person;
        const hex = Bun.color(color, "hex");

        if (!hex) throw new Error(`I do not know the color "${color}". Write it in English or as #rrggbb`);
        guri.sql("UPDATE agents SET color = ? WHERE name = ?", hex, name);
        return `${name} is now ${hex}.`;
      },
    },
    "config/show": {
      by: "person bot", as: "config", help: "see the settings, the channels, the agents and where everything is; edit config.json to change them",
      async run(_, who) {
        const { channel, bot } = who;
        const visible = guri.visible(bot, guri.channelPath(channel));
        const channels = Object.entries(guri.config.channels).filter(([path]) => path === "/" || visible.includes(path));
        return [
          JSON.stringify({ ...guri.config, channels: Object.fromEntries(channels) }, null, 2),
          `channels: ${visible.join(", ")}`,
          `agents: ${guri.agents().map(({ name, model }) => `${name} (${model ?? "person"})`).join(", ")}`,
          `code: ${guri.plugins.packed ? process.execPath : import.meta.dir}, data: ${guri.dir}, plugins: ${guri.plugins.names().map(guri.plugins.folderOf, guri.plugins).join(", ")}`,
          `API keys: ${Object.entries(guri.keys).map(([name, key]) => `${name} ${key ? "saved" : "missing"}`).join(", ")}`,
          `commands: ${(await guri.call("agent/place", {}, who)).commands}`,
        ].join("\n");
      },
    },

    "channel/join": {
      by: "person bot", as: "join", params: ["channel"], help: "get into a channel",
      call: "{channel}: gets the person into a channel and moves their screen to it.",
      run({ channel }, who) {
        checkScreen(who);
        return moving(guri.join(channel, who.person));
      },
    },
    "channel/create": {
      by: "person bot", as: "create", params: ["channel"], help: "create a channel, or one inside another like terminal/trip or @guri/trip",
      call: "{channel, move?}: creates a channel like terminal/trip or @guri/trip, in your name. With move true it takes the screen of the person there.",
      run({ channel, move }, who) {
        if (!who.tool || move) checkScreen(who);
        const id = guri.create(channel, who.person, who.tool ? who.bot : who.person);
        return !who.tool || move ? moving(id) : `Created ${guri.channelPath(id)}.`;
      },
    },
    "channel/list": {
      by: "bot", help: "the channels with what they have, and the statuses",
      run: (_, { person, bot, channel }) => JSON.stringify({ statuses: listStatuses(), channels: guri.channelsOf(person).filter(({ path }) => guri.visible(bot, guri.channelPath(channel)).includes(path)) }),
    },
    "channel/edit": {
      by: "person bot", as: "channel", params: ["field?", "value?"],
      help: `see what this channel has, or change it: ${FIELDS.join(", ")}. Without a value it is removed. In a private conversation the status is the one of the agent`,
      call: `{channel?, ${FIELDS.join(", ")}}: changes what you send of the channel, and "" removes it. deadline is like 2027-01-31 or 2027-01-31 18:00.`,
      /** A person writes one `field` and its `value`, and a screen or a bot sends each one by its name. `before` is the channel it goes above, or null for the end. */
      run({ channel, field, value = "", before, ...changes }, who) {
        const id = channelOf(channel, who);
        if (field && !FIELDS.includes(field)) throw new Error(`it can be ${FIELDS.join(", ")}`);
        const given = field ? { [field]: value } : Object.fromEntries(Object.entries(changes).filter(([name]) => FIELDS.includes(name)));

        guri.editChannel(id, { ...given, before: who.tool ? undefined : before && guri.enter(before, who.person) }, who.person);
        return show(id, who.person);
      },
    },
    "channel/rename": {
      by: "person bot", as: "rename", params: ["name", "channel?"], help: "change the name of this channel, like /rename trip. What is inside goes with it",
      call: "{channel?, name}: changes the last name of a channel. Always use it for this, never SQL.",
      run: ({ name, channel }, who) => `This is ${guri.channelPath(guri.rename(channelOf(channel, who), String(name)))} now.`,
    },
    "status/edit": {
      by: "person bot", as: "status", params: ["name?", "change?"], help: `see the statuses for the channels and the agents, create one, or change it: ${Object.keys(CHANGES).join(", ")}, like /status doing key d`,
      call: "{name, pinned?, collapsed?, key?, rename?, remove?}: creates or changes a status.",
      /** A screen sends what changes by its name, as db.js takes it, and not in `change`. */
      run({ name, change = "", ...changes }, { tool }) {
        if (tool && !name) throw new Error("name is missing");
        const [what, ...rest] = change.split(/\s+/);
        if (change && !Object.hasOwn(CHANGES, what)) throw new Error(`it can be ${Object.keys(CHANGES).join(", ")}`);
        if (name) guri.editStatus(name, change ? CHANGES[what](rest.join(" ")) : changes);
        return listStatuses();
      },
    },
    "routine/edit": {
      by: "person bot", as: "routine", params: ["first?", "every?", "text?"],
      /** The tab is there since somebody has the first one. */
      get view() { return guri.exists("routines") ? "Routines" : undefined; },
      help: "see your routines, create one with its first time in UTC and how often, like /routine 09:00 1d check the mail, or stop one, like /routine stop 12",
      get call() { return `{first, every, text}: writes text at that time, in the name of the person, in a new channel inside routines, where the bot that it names with @ answers, or you. first is in UTC, like 09:00 for the next one or 2027-01-31T09:00: turn the time of the person into it. The clock here is ${new Date().toString().slice(25, 33)}. every is once, or like 15m, 2h, 1d or 1w. {stop}: stops the one with that number. {}: the ones of the person.`; },
      /** A person writes the `stop` of a bot as the first word. */
      run({ first, every, text, stop = first === "stop" ? every ?? "" : undefined }, who) {
        const { person, work } = who;
        if (stop !== undefined) return guri.routines.stop(stop, person);
        if (!first) return guri.routines.list(person);
        if (work?.rows.some((row) => row.asks && (!row.person || row.content.routine))) throw new Error("only a person can ask for a routine, and not another routine");
        return guri.routines.create({ first, every, text }, who);
      },
    },
    "session/quit": {
      by: "person bot", as: "quit", help: "close your screen", tool: { help: "close the screen of the person. The bots keep working" },
      run(_, who) {
        checkScreen(who);
        return { text: "Closing the screen.", quit: true };
      },
    },

    "message/recall": {
      by: "bot", as: "recall", params: ["words"], help: "Looks for words in the old messages that can be used here, also the ones before a summary.",
      run({ words: wanted }, { channel, bot, work }) {
        const visible = guri.visible(bot, guri.channelPath(channel));
        const words = wanted.toLowerCase().split(/\s+/).filter(Boolean);
        const found = guri.find("m.id < ? AND m.content ->> '$.text' <> ''", work.rows[0].id)
          .filter((row) => visible.includes(row.path))
          .filter((row) => words.some((word) => row.content.text.toLowerCase().includes(word)));

        return found.slice(-20).map((row) => cut(label(row), 500)).join("\n") || "Nothing.";
      },
    },
    "message/read": {
      by: "bot", as: "read", params: ["channel?"], help: "Reads the last messages of a channel, like terminal/trip, or of the one where you are if you do not say which.",
      run({ channel }, who) {
        const path = reach(channel, who);
        if (!guri.visible(who.bot, guri.channelPath(who.channel)).includes(path)) throw new Error(`you cannot use ${path} here`);
        return guri.recent(guri.channelId(path), who.work.rows[0].id) || "Nothing.";
      },
    },
    "bash/run": {
      by: "bot", as: "bash", params: ["command"], help: "Runs a bash command on the machine and returns its output. Each call starts from scratch in the same folder: a cd does not last until the next one. It is stopped after the seconds that bash_seconds says in the settings; what has to go on running goes in the background, with its output to a file.",
      async run({ command }, who) {
        const path = guri.channelPath(who.channel);
        const maxChars = guri.setting("bash_chars", path);
        const { output, code, stopped } = await guri.call("program/run", { command: ["/bin/bash", "-c", `exec 2>&1\n${command}`], seconds: guri.setting("bash_seconds", path), maxChars }, who);
        const ending = stopped ? `[stopped after ${stopped} s]` : code ? `[ended with code ${code}]` : "";
        const text = output.length === maxChars ? `[long output: this is only the end]\n${output}` : output;
        return [text.trimEnd(), ending].filter(Boolean).join("\n") || "(no output)";
      },
    },

    "program/run": {
      params: ["command", "env?", "input?", "seconds", "maxChars?", "home?"], help: "run a program for a bot: its commands, and an agent that is a program",
      /** `Program` in gateway.js says what it takes. */
      run: (program, { signal }) => runProgram(program, {
        signal,
        folder: workspace,
        secrets: [...guri.paths.values()].flatMap(({ secrets = [], key }) => [...secrets, key?.env ?? ""]),
      }),
    },
    /** Nothing waits for it. */
    "agent/wake": { help: "a bot starts a turn, so a plugin can get ready the place where it runs", run() {} },
    "agent/place": {
      help: "what a bot has to know of where it runs, for its prompt, and the same in a few words",
      /** It must not change during a turn. */
      run: () => ({
        text: [
          `You run on ${process.platform}-${process.arch}. ${guri.plugins.packed ? `You are a binary, ${process.execPath}: your code cannot change, your plugins can.` : `Your code is in ${import.meta.dir}, and there is no need to open you again: when it changes, guri tries the new version with a copy of the data and goes on with it after the step you are in. If it fails, the one before goes on, and you see the error with ${process.execPath} ${join(import.meta.dir, "main.js")} check.`} Your data is in ${guri.dir}: the messages in chat.db, with the tables that ${join(guri.plugins.root, "src", "schema.sql")} says, the images they attach in images and the settings in config.json, which is read with each message. Your commands run as the user who opened guri, in ${workspace}: leave your files there. Everything that you do is a path, and a plugin adds its own or replaces one: the interfaces, the providers and the agents are plugins, and yours go in ${guri.plugins.own}. To change an included one, copy its folder from ${guri.plugins.included} to yours with the same name and edit the copy: it replaces it. What you change in an interface applies on its own. No file can have more than 500 lines of code.`,
          `Before you do something of this list, read its guide with bash:\n${guri.skills}`,
        ].join("\n\n"),
        commands: `as ${userInfo().username}, in ${workspace}`,
      }),
    },

    "model/ask": {
      params: ["model", "system", "messages", "tools", "effort", "maxTokens", "seconds"], help: "the next step of a bot, from the provider or the agent that has its model",
      /** With the key or the account that its path says it needs. */
      async run({ model, ...request }, who) {
        const { path, account } = guri.models.find(({ name }) => name === model) ?? {};
        if (!path) throw new Fatal(`no provider offers the model ${model}`);
        const { key } = guri.paths.get(path);
        return guri.call(path, { ...request, model, key: key && guri.keys[key.name], account: account && await guri.accountOf(who.person, model, who.bot) }, who).catch((error) => {
          if (error.badAccount) delete guri.unlocked.get(who.person)?.accounts[model]; // so the next message asks for another one
          throw error;
        });
      },
    },
  };
}
