/**
 * Where the programs of the bots run. Each environment is a host: `host/<name>/run`, which any plugin can add, with its `title`, and next to it
 * `people`, who can use it now, if it is not everybody, `place`, what a bot has to know of it, `turn`, which runs a program without a limit of time, so the whole turn of a bot can be there, `wake`, `list` and `status` (src/overview.js) if it has machines that start and stop, and `room` if only some agents can work there at once. The core has `here`, the computer of the gateway.
 *
 * What a message asks for runs in the host that it says, in `content.host`, and so does all that comes from it. If that host fails or is not there
 * anymore nothing runs: it never goes to another one by itself.
 */
import { userInfo } from "node:os";
import { join } from "node:path";
import { Fatal, opens } from "./db.js";
import { runProgram } from "./gateway.js";
import { heardPath, underOf } from "./outside.js";
import { readMachines } from "./rows.js";
import { askedIn } from "./turns.js";

const HERE = "here";
const SHUT = "here shut"; // instead of `here`, for a turn that cannot reach it: no host has this name, so nothing runs
const NAME = /^host\/([^/]+)\/run$/;
const ROOM = /^host\/([^/]+)\/room$/;
const TRIES = 3; // of what is done before a computer stops
const LOOK_MS = 15_000;

/** @typedef {{ name: string, title: string, owner?: boolean, people?: string[], missing?: string }} Host `owner` if only the owner can use it, `people` who can if it is not everybody, and `missing` why it cannot be used now */

/** The name of the computer of an agent: the channel by its id, because its name can change, and when its person was removed, because who has that name after is somebody else. */
export function computerKey({ bot, channel, starter, person, removed }) {
  if (!bot || !channel || !(starter ?? person)) throw new Fatal("it is not known who a computer is for"); // without all of them, two people could get the same one
  return [bot, channel, starter ?? person, removed].filter(Boolean).join("/");
}
/** Whose the computer with that name is. */
export function computerOf(key) {
  const [bot, channel, person, removed] = key.split("/");
  return { bot, channel: Number(channel), person, removed: removed && Number(removed) };
}

/** @param {import("./guri.js").Guri} guri */
export function createHosts(guri) {
  let people = new Map(); // by host
  let absent = new Map(); // by host, what `host/<name>/missing` says
  let looking; // the timer that asks it again
  const personOf = ({ starter, person }) => starter ?? person;
  /** @returns {Host[]} */
  const all = () => [...guri.paths.values()].filter(({ path }) => NAME.test(path)).map(({ path, title, owner, key }) => {
    const [, name] = path.match(NAME);
    return { name, title: title ?? name, owner, people: people.get(name), missing: key && !guri.keys[key.name] ? `the ${key.title} is missing` : absent.get(name) };
  });
  const find = (name) => all().find((one) => one.name === name);
  const titleOf = (name) => find(name)?.title ?? name;
  /** The ones that a person can use. */
  const of = (person) => guri.can({ person }, "member") ? all().filter(({ owner, people: some }) => (!owner || person === guri.owner()) && (!some || some.includes(person))) : [];

  const last = new Map(); // by person, the host of what they sent last
  function lastOf(person) {
    if (!last.has(person)) last.set(person, guri.sql("SELECT content ->> '$.host' AS host FROM messages WHERE author = ? AND content ->> '$.host' IS NOT NULL ORDER BY id DESC LIMIT 1", person)[0]?.host);
    return last.get(person);
  }

  /**
   * What Auto takes: one of a plugin that can be used, before one with no starts left, and for a whole agent one where a whole turn can run. The
   * computer of the gateway is only for when no plugin adds a place.
   */
  function auto(person, path) {
    const others = of(person).filter(({ name }) => name !== HERE);
    const whole = guri.setting("in_machine", path) === "agent";
    const rank = ({ name, missing }) => (missing ? 4 : 0) + (api.rooms[name]?.starts === 0 ? 2 : 0) + (whole && !guri.paths.has(`host/${name}/turn`) ? 1 : 0);
    return others.toSorted((a, b) => rank(a) - rank(b))[0]?.name ?? HERE;
  }

  /**
   * The one of a channel when nobody chooses: what the settings say, and without it what Auto takes. If the last
   * one that the person used is gone it is still that one, where nothing runs, until they choose: a plugin that is turned off moves nobody.
   */
  function usual(person, path = "/") {
    const wanted = guri.setting("host", path);
    const mine = of(person);
    if (!wanted && lastOf(person) && !mine.some(({ name }) => name === lastOf(person))) return lastOf(person);
    if (wanted && !find(wanted)) return wanted;
    const set = mine.find(({ name }) => name === wanted);
    if (set && !set.missing) return set.name;
    const other = auto(person, path);
    return set && mine.find(({ name }) => name === other)?.missing ? set.name : other; // with nothing that can be used it says why of the one of the settings
  }

  const inChannel = (person, { id, path }) => guri.chats.hostOf(id) ?? usual(person, path);

  /** @returns {string} the name of one that a person can use now */
  function check(name, person) {
    const found = find(name);
    if (name === SHUT) throw new Fatal(`nothing runs on the computer of the gateway for an agent with a profile that ${guri.owner()} has not accepted, nor for what it asks another one. They can read it and accept it in the settings, in Agents`, 403);
    if (!found) throw new Fatal(`${name} is not there anymore, so nothing runs. Choose another place to run it, and write it again`);
    if (!guri.can({ person }, "member")) throw new Fatal("only a member can make an agent run something", 403);
    // Everything there can be read by any program, so two people never share it.
    if (found.owner && person !== guri.owner()) throw new Fatal(`only ${guri.owner()} can use the agents that run programs here, in ${found.title}. For more people, turn on a plugin that gives each one another machine`);
    if (found.people && !found.people.includes(person)) throw new Fatal(`${person} has nothing in ${found.title} to run it now, so nothing runs. Look at the computers of your settings, or choose another place next to where you write`);
    if (found.missing) throw new Fatal(`${found.title} cannot be used now: ${found.missing}`);
    return name;
  }

  const hostOf = (who) => who.host ?? usual(personOf(who), who.channel ? guri.channelPath(who.channel) : undefined);
  /** The computer of the gateway has all of guri in it, so a bot that is not there cannot get into it, nor change what is asked for there. */
  function keepOut(name, who) {
    if (name === HERE && hostOf(who) !== HERE) throw new Fatal(`you do not run in ${titleOf(HERE)}, so only the person can ask for something there, next to where they write to you`);
  }
  /** The ones that a bot can give to a chat. */
  const forChats = (who) => of(personOf(who)).filter(({ name, missing }) => !missing && (name !== HERE || hostOf(who) === HERE));

  const api = {
    all, of, find, titleOf, usual, check, hostOf, forChats, keepOut,
    /** Where a turn runs, read now, because a profile can change in the middle. An agent that is not accepted does not get another one to do it either. */
    ofTurn(bot, rows) {
      const host = askedIn(rows)?.host;
      const authors = () => rows.filter(({ asks }) => asks).flatMap((row) => [row, ...guri.attention.causesOf(row)]).map(({ author }) => author);
      return host === HERE && ![bot, ...authors()].every(guri.people.isAccepted) ? SHUT : host;
    },
    isShut: (who) => who.host === SHUT,
    /** The place that no agent of a channel can reach until the owner accepts the profiles, if that is for them to know. */
    shutFor(person, path) {
      const bots = guri.botsIn(path);
      return person === guri.owner() && bots.length && !bots.some(guri.people.isAccepted) ? HERE : undefined;
    },

    async readPeople() {
      const asked = async (what) => new Map(await Promise.all([...guri.paths.values()].filter(({ path }) => new RegExp(`^host/[^/]+/${what}$`).test(path)).map(async ({ path, run }) => [path.split("/")[1], await run({})])));
      [people, absent] = await Promise.all([asked("people"), asked("missing")]);
      // A program can be closed or opened at any time, and nothing says it.
      clearTimeout(looking);
      if (absent.size && !guri.stopped) looking = setTimeout(() => readMachines(guri), LOOK_MS).unref();
    },

    /** Whether there is one where a whole turn can run. */
    haveTurn: () => all().some(({ name }) => guri.paths.has(`host/${name}/turn`)),
    /** The path that runs a whole turn in the host of a bot, which starts its machine if it is not on, or nothing if the host only runs programs, or for a guest. */
    turnOf(who) {
      const path = `host/${hostOf(who)}/turn`;
      return guri.paths.has(path) && guri.can({ person: personOf(who) }, "member") && check(hostOf(who), personOf(who)) ? path : undefined;
    },

    /** Whether a machine is of who has the name of its person now, and not of somebody who was removed. */
    isTheirs: ({ person, removed }) => removed === guri.sessions.accessOf(person).removed,
    /** Whether a bot can run a whole turn in a machine of its host that is on now. */
    async awake(who) {
      if (!guri.paths.has(`host/${hostOf(who)}/turn`)) return false;
      const machines = await guri.paths.get(`host/${hostOf(who)}/list`)?.run({});
      return !machines || machines.some(({ bot, channel, person, removed, state }) => state === "on" && bot === who.bot && channel === who.channel && person === personOf(who) && api.isTheirs({ person, removed }));
    },

    /** Where what a person writes in a channel runs if they do not choose: a chat goes on where it is. */
    inChannel,
    /** When the one that the settings say cannot be used now: its title, why, and the title of the one that `runs` in its place, if there is one. */
    instead(person, path = "/") {
      const wanted = guri.setting("host", path);
      const set = of(person).find(({ name }) => name === wanted);
      if (!set?.missing) return undefined;
      const used = usual(person, path);
      return { skipped: set.title, why: set.missing, runs: used === wanted ? undefined : titleOf(used) };
    },
    /** Says in the conversation where what a person wrote for `bot` runs, and why, if it is not where the settings say. It returns the message. */
    explain(message, person, name, bot) {
      const { channel, path, content: { host } } = message;
      const found = bot && (!name || name === "auto") && api.instead(person, path);
      if (!found || host !== usual(person, path)) return message;
      const why = `${found.skipped} cannot be used now: ${found.why}`;
      const text = found.runs ? `runs in ${found.runs}, as ${why}` : `cannot run commands, as ${why}, and there is no other place`;
      guri.dispatch({ channel, author: bot, content: { text, system: true, sent: true, quiet: true } });
      return message;
    },
    /** Where what a person writes now runs. `name` is the one that they chose, if they did. */
    choose(name, person, channel) {
      // Auto is what it is with nothing chosen, unless that cannot be used now.
      const there = name === "auto" && inChannel(person, channel);
      const host = there ? check(find(there)?.missing ? auto(person, channel.path) : there, person) : name ? check(String(name), person) : inChannel(person, channel);
      last.set(person, host);
      return host;
    },
    /** How a screen says it, or nothing if there is only one place. */
    label: (name) => name && (all().length > 1 || !find(name)) ? titleOf(name) : undefined,

    /** Where what a message asks for runs. What a bot wrote goes on where it was, but one to a chat runs where the chat does, and one from a chat where who opened it was. */
    ofMessage(message) {
      const { channel, path, person, content: { host, from } } = message;
      const opening = from && guri.chats.openingOf(from);
      if (host) return host;
      const starter = guri.attention.starterOf(message);
      if (from && (opening?.person || opens(opening)?.from !== channel)) return inChannel(starter, { id: channel, path });
      const before = person ? undefined : guri.attention.causesOf(opening ?? message).next().value;
      return before ? api.ofMessage(before) : usual(starter, path);
    },

    /**
     * What each one with a limit said last: how many `turns` there can be at once, and if it starts only a few machines in a day, how many `starts` are left for what
     * no person just wrote, `again` when there will be more, and `next` when one more can start if they have to last all the day.
     * @type {Record<string, { turns?: number, starts?: number, again?: number, next?: number } | undefined>}
     */
    rooms: {},
    async readRooms() {
      api.rooms = Object.fromEntries(await Promise.all([...guri.paths.values()].filter(({ path }) => ROOM.test(path)).map(async ({ path, run }) => [path.match(ROOM)[1], await run({})])));
    },

    /** Says until when each of the turns that wait has to, so the starts of machines that are left are for what a person just wrote, or 0. One with no machine yet may never use it, if only its commands run there, so its host says no when it asks for it. */
    holds(waiting, working) {
      const wakes = (turn) => {
        const mine = guri.machines.filter((one) => one.host === turn.host && one.bot === turn.bot && one.channel === turn.channel && one.person === turn.person && api.isTheirs(one));
        const isWhole = guri.paths.has(`host/${turn.host}/turn`) && guri.setting("in_machine", guri.channelPath(turn.channel)) === "agent"; // it starts its machine, also if it has none yet
        return isWhole ? !mine.some(({ state }) => state === "on") : mine.some(({ state }) => state !== "on");
      };
      const needy = (turns) => new Set(turns.filter((turn) => !turn.wrote && !turn.free && api.rooms[turn.host]?.starts !== undefined && wakes(turn)));
      const [need, starting] = [needy(waiting), needy(working)];
      const count = (turns, host) => [...turns].filter((turn) => turn.host === host).length;
      const until = Object.fromEntries(Object.entries(api.rooms).map(([host, { starts, again, next } = {}]) => [host, starts <= 0 ? again : count(need, host) + count(starting, host) <= starts ? 0 : count(starting, host) ? Infinity : next]));
      return (turn) => need.has(turn) ? until[turn.host] : 0;
    },

    /** For a chat that a bot opens: without a name, where the bot is. */
    forChat(name, who) {
      if (!name || name === hostOf(who)) return hostOf(who) === SHUT ? HERE : hostOf(who); // its turns are shut too, until the profile is accepted
      keepOut(name, who);
      return check(name, personOf(who));
    },
  };
  return api;
}

/** The paths of the hosts, which createPaths() adds to the others. */
export function hostsPaths(guri) {
  const workspace = join(guri.dir, "workspace");
  const isGone = (who) => !guri.hosts.find(guri.hosts.hostOf(who));
  const closings = new Map(); // by the computer of a bot, the timer to its stop and how many times what is done before failed
  const closingOf = (who) => {
    const key = computerKey(who);
    if (!closings.has(key)) closings.set(key, { tries: 0 });
    return closings.get(key);
  };
  /** Does what is done before a computer stops. After the last try it stops all the same: a computer that stays on is paid for. */
  async function beforeStop(one, who) {
    if (!guri.hosts.isTheirs({ person: who.starter ?? who.person, removed: who.removed })) return { stop: true }; // nobody gets its files back
    one.closing = true;
    const last = one.tries >= TRIES - 1;
    let ran;
    try {
      ran = await guri.call("agent/closing", { last }, who);
    } catch {
      ran = { failed: true };
    }
    const { done, failed } = ran;
    one.closing = false;
    one.tries = failed && !last ? one.tries + 1 : 0;
    return { done, failed, stop: !failed || last };
  }
  function stopLater(one, who, seconds, again) {
    clearTimeout(one.timer);
    one.timer = setTimeout(async () => {
      if (guri.stopped) return;
      const { done, failed, stop } = await beforeStop(one, who);
      const host = (what, input) => guri.paths.get(`host/${who.host}/${what}`)?.run(input, who);
      // With nothing done before, the host stops it when it always does.
      if (!stop) {
        await host("stay", { seconds: again });
        stopLater(one, who, again, again);
      } else if (done || failed) await host("stop", {});
    }, seconds * 1_000).unref();
  }
  const isMember = ({ starter, person }) => guri.can({ person: starter ?? person }, "member");
  async function ask(what, input, who) {
    const name = guri.hosts.hostOf(who);
    const path = guri.paths.get(`host/${name}/${what}`);
    if (name === HERE && !guri.people.isAccepted(who.bot)) guri.hosts.check(SHUT);
    if (what === "run" || what === "turn" || (path && what === "wake") || isGone(who)) guri.hosts.check(name, who.starter ?? who.person);
    return path?.run(input, who);
  }

  return {
    "program/run": {
      by: "plugin", params: ["command", "env?", "input?", "seconds", "maxChars?", "home?", "own?"], help: "run a program for a bot, in the host of its turn: its commands, and an agent that is a program",
      /** `Program` in gateway.js says what it takes. The host of a machine where nono ran puts `under` before all that is not `own`. */
      run: ({ own, under, ...program }, who) => ask("run", own ? program : { ...program, under: underOf(guri) }, who),
    },
    "program/turn": {
      by: "plugin", params: ["command", "listener"], help: "run the program that does a whole turn of a bot, in the host of its turn",
      /** turnInside() in outside.js says what they are. */
      run: (program, who) => ask("turn", program, who),
    },
    "program/note": {
      by: "plugin", params: ["text", "ran"], help: "keep and show what a turn says of the machine of its bot, in the host of its turn",
      /** `ran` is whether nono runs in it, which the host keeps and gives to its next turns as GURI_NONO=ran. */
      run: (said, who) => ask("note", said, who),
    },
    "agent/stops": {
      by: "plugin", params: ["seconds", "again?", "bot?", "channel?", "person?", "removed?"], help: "the computer of a bot stops in these seconds, or now with 0: what is done before is done, and if it fails it stays on for longer",
      async run({ seconds, again = seconds, bot, channel, person, removed }, who) {
        const its = bot ? { bot, channel, person, removed, host: who.host } : { person: who.person, starter: who.starter, removed: who.removed, bot: who.bot, channel: who.channel, host: who.host };
        const one = closingOf(its);
        if (one.closing) return { stop: false }; // also what is done before asks the computer for things
        if (seconds) {
          stopLater(one, its, seconds, again);
          return {};
        }
        const { stop } = await beforeStop(one, its);
        if (stop) clearTimeout(one.timer); // if it stays on, it is tried again when it was going to stop
        return { stop };
      },
    },
    "agent/closing": { by: "plugin", params: ["last?"], help: "a computer is going to stop: what a plugin does before says {done} or {failed}", run: () => ({}) },
    /** Nothing waits for it. */
    "agent/wake": { help: "a bot starts a turn, so its host can get ready", run: (_, who) => isMember(who) && ask("wake", {}, who) },
    "agent/machines": {
      help: "what the machine of each bot does, in each channel and for each person, also one who was removed. Machine in rows.js says what each one has",
      async run() {
        const lists = [...guri.paths.values()].filter(({ path }) => /^host\/[^/]+\/list$/.test(path));
        return (await Promise.all(lists.map(async ({ path, run }) => (await run({})).map((one) => ({ ...one, host: path.split("/")[1] }))))).flat();
      },
    },
    "agent/machines/refresh": { by: "plugin", help: "say that what agent/machines returns changed, so the screens get it. It returns `closing` if the gateway is closing", run: async () => {
      await readMachines(guri);
      return { closing: guri.stopped };
    } },
    "agent/heard": heardPath,
    "agent/working": { by: "plugin", help: "the agents that are in a turn, each with its channel", run: () => [...guri.turns.values()].map(({ bot, work }) => ({ bot, channel: work.channel })) },
    "agent/place": {
      help: "what a bot has to know of where it runs, for its prompt, and the same in a few words",
      /** It must not change during a turn. */
      async run(_, who) {
        if (!isMember(who)) return { text: "Nothing runs here: who asks is a guest. You can talk, and read and look for what was said in the channels where they are. For anything else, tell them to ask a member.", commands: "nowhere" };
        if (guri.hosts.isShut(who)) return { text: `Your commands do not run now: ${guri.owner()} has not accepted your profile, or the one of the agent that asked for this. Tell the person: ${guri.owner()} can read it and accept it in the settings, in Agents.`, commands: "nowhere" };
        if (isGone(who)) return { text: `Your commands do not run now: ${guri.hosts.hostOf(who)} is not there anymore. Tell the person, who can choose another place next to where they write.`, commands: "nowhere" };
        const { text, commands } = await ask("place", {}, who);
        const others = guri.hosts.forChats(who).filter(({ name }) => name !== guri.hosts.hostOf(who)).map(({ name }) => name);
        return { text: others.length ? `${text}\n\nYou run in the host ${guri.hosts.hostOf(who)}, and a chat that you open runs there too, unless you give it another one: ${others.join(", ")}. If one fails tell the person, and do not go on in another one before they say so.` : text, commands };
      },
    },

    "host/here/run": {
      title: "Gateway computer", owner: true, help: "run a program for a bot on the computer of the gateway, as who opened it",
      run(program, who) {
        return runProgram(program, { signal: who.signal, folder: workspace, secrets: guri.secrets(() => true) });
      },
    },
    "host/here/place": {
      help: "what a bot has to know of the computer of the gateway",
      run: () => ({
        text: [
          `You run on ${process.platform}-${process.arch}. ${guri.plugins.packed ? `You are a binary, ${process.execPath}: your code cannot change, your plugins can.` : `Your code is in ${import.meta.dir}, and there is no need to open you again: when it changes, guri tries the new version with a copy of the data and goes on with it after the step you are in. If it fails, the one before goes on, and you see the error with ${process.execPath} ${join(import.meta.dir, "main.js")} check.`} Your data is in ${guri.dir}: the messages in chat.db, with the tables that ${join(guri.plugins.root, "src", "schema.sql")} says, the images they attach in images and the settings in config.json, which is read with each message. Your commands run as the user who opened guri, in ${workspace}: leave your files there. Everything that you do is a path, and a plugin adds its own or replaces one: the interfaces, the providers and the agents are plugins. Make each one in a folder of its own in ${guri.plugins.drafts}, where nothing runs it until ${guri.owner()} says yes in the settings, in Plugins: tell them when it is ready. To change one, copy its whole folder there with the same name, from ${guri.plugins.own} if it is there or from ${guri.plugins.included}, and edit the copy: with the yes it replaces it. Never write in ${guri.plugins.own} yourself, not even to correct one. What you change in an interface applies on its own. No file can have more than 500 lines of code.`,
          `Before you do something of this list, read its guide with bash:\n${guri.skills}`,
        ].join("\n\n"),
        commands: `as ${userInfo().username}, in ${workspace}`,
      }),
    },
  };
}
