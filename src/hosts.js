/**
 * Where the programs of the bots run. Each environment is a host: `host/<name>/run`, which any plugin can add, with its `title`, and next to it
 * `people`, who can use it now, if it is not everybody, `called`, the name of its computer, or the one of each person, `place`, what a bot has to know of it, `turn`, which runs a program without a limit of time, so the whole turn of a bot can be there, `wake`, `list` and `status` (src/overview.js) if it has machines that start and stop, `made` if the first time takes long, and `room` if only some agents can work there at once. The core has none: nothing that an agent runs is on the computer of the gateway itself.
 *
 * What a message asks for runs in the host that it says, in `content.host`, and so does all that comes from it. If that host fails nothing runs: it
 * never goes to another one by itself. One that is not there anymore is as if the message said none.
 */
import { Fatal, opens } from "./db.js";
import { heardPath, nonoPath, programsOf, underOf } from "./outside.js";
import { readMachines } from "./rows.js";

const NAME = /^host\/([^/]+)\/run$/;
const ROOM = /^host\/([^/]+)\/room$/;
const TRIES = 3; // of what is done before a computer stops
const LOOK_MS = 15_000;

/** @typedef {{ name: string, title: string, owner?: boolean, people?: string[], missing?: string }} Host `owner` if only the owner can use it, `people` who can if it is not everybody, and `missing` why it cannot be used now */

/** The name of the computer of an agent: the channel by its id, because its name can change, its person by their holder, which is what is the `person` of computerOf(), and when they were removed, because who has that name after is somebody else. */
export function computerKey({ bot, channel, holder, starter, person, removed }) {
  const whose = holder ?? starter ?? person;
  if (!bot || !channel || !whose) throw new Fatal("it is not known who a computer is for"); // without all of them, two people could get the same one
  return [bot, channel, whose, removed].filter(Boolean).join("/");
}
/** Whose the computer with that name is. */
export function computerOf(key) {
  const [bot, channel, holder, removed] = key.split("/");
  return { bot, channel: Number(channel), holder, person: holder, removed: removed && Number(removed) };
}

/** What an agent has to know of its place in the Linux machine of a computer, which is `where`. */
export const inLinux = (where) => `Your commands run in a Linux machine inside of ${where}, with Debian, in ~/workspace: leave your files there. Your home is only for you, this channel and the person who asks. You have no sudo: install what you need in your home. Node, Python, git and compilers are there. You can open a server and try it in localhost, in the same command that opens it, and reach the internet by TCP, but not the other programs of that computer, its network or other agents, and what a command leaves running can be ended as soon as it ends.`;

/** @param {import("./guri.js").Guri} guri */
export function createHosts(guri) {
  let people = new Map(); // by host. Until one that has them is asked, it has nobody
  let called = new Map(); // by host, what `host/<name>/called` says: the ones of each person by their holder
  let absent = new Map(); // by host, what `host/<name>/missing` says
  let looking; // the timer that asks it again
  const personOf = ({ starter, person }) => starter ?? person;
  /** @returns {Host[]} */
  const all = (person = guri.owner()) => [...guri.paths.values()].filter(({ path }) => NAME.test(path)).map(({ path, title, owner, key }) => {
    const [, name] = path.match(NAME);
    const its = called.get(name);
    return { name, title: (typeof its === "string" ? its : its?.[guri.holderOf(person)]) || (title ?? name), owner, people: people.has(name) || !guri.paths.has(`host/${name}/people`) ? people.get(name) : [], missing: key && !guri.keys[key.name] ? `the ${key.title} is missing` : absent.get(name) };
  });
  const find = (name, person) => all(person).find((one) => one.name === name);
  const titleOf = (name, person) => find(name, person)?.title ?? name;
  /** The ones that a person can use. */
  const of = (person) => guri.can({ person }, "member") ? all(person).filter(({ owner, people: some }) => (!owner || person === guri.owner()) && (!some || some.includes(person))) : [];

  /** The place where the last tool of an agent of a channel ran for a person, while its computer is there: it has their repository and their files. */
  function workedIn(person, { id }) {
    const mine = guri.machines.filter((one) => one.channel === id && one.person === person && api.isTheirs(one));
    if (!mine.length) return undefined;
    const [last] = guri.sql("SELECT content ->> '$.ran.host' AS host FROM messages WHERE channel = ? AND content ->> '$.ran.for' = ? ORDER BY id DESC LIMIT 1", id, guri.writerOf(person));
    return mine.find(({ host }) => host === last?.host)?.host;
  }

  /**
   * What Auto takes, of the ones that can be used. One that needs the key of a service costs, so it is only taken if there is no other. Then goes where the agents of that conversation already worked,
   * one with starts left, for a whole agent one where a whole turn can run, and one that is not of a person, whose computer can be away. Nothing if there is none.
   */
  function auto(person, place) {
    const usable = of(person).filter(({ missing }) => !missing);
    if (usable.length < 2) return usable[0]?.name;
    const whole = guri.setting("in_machine", place.path) === "agent";
    const worked = workedIn(person, place);
    const rank = ({ name, people: some }) => (guri.paths.get(`host/${name}/run`).key ? 8 : 0) + (name === worked ? 0 : 1 + (api.rooms[name]?.starts === 0 ? 4 : 0) + (whole && !guri.paths.has(`host/${name}/turn`) ? 2 : 0) + (some ? 1 : 0));
    return usable.toSorted((a, b) => rank(a) - rank(b))[0]?.name;
  }

  /** The one of a channel when nobody chooses: what the settings say, and without it what Auto takes. With nothing that can be used it is the one of the settings, which says why. */
  function usual(person, place = { path: "/" }) {
    const set = of(person).find(({ name }) => name === guri.setting("host", place.path));
    return set && !set.missing ? set.name : auto(person, place) ?? set?.name;
  }

  const inChannel = (person, place) => guri.chats.hostOf(place.id) ?? usual(person, place);
  const isUsable = (name, person) => of(person).some((one) => one.name === name && !one.missing);

  /** @returns {string} the name of one that a person can use now */
  function check(name, person) {
    const found = find(name, person);
    if (!guri.can({ person }, "member")) throw new Fatal("only a member can make an agent run something", 403);
    if (!name) throw new Fatal("there is no isolated place that can be used now, so nothing runs. The computers of the settings say how to have one");
    if (!found) throw new Fatal(`${name} is not there anymore, so nothing runs. Choose another place to run it, and write it again`);
    // Everything there can be read by any program, so two people never share it.
    if (found.owner && person !== guri.owner()) throw new Fatal(`only ${guri.owner()} can use the agents that run programs here, in ${found.title}. For more people, turn on a plugin that gives each one another machine`);
    if (found.people && !found.people.includes(person)) throw new Fatal(`${person} has nothing in ${found.title} to run it now, so nothing runs. Look at the computers of your settings, or choose another place next to where you write`);
    if (found.missing) throw new Fatal(`${found.title} cannot be used now: ${found.missing}`);
    return name;
  }

  const hostOf = (who) => who.host ?? usual(personOf(who), who.channel ? { id: who.channel, path: guri.channelPath(who.channel) } : undefined);
  /** The ones that a bot can give to a chat. */
  const forChats = (who) => of(personOf(who)).filter(({ missing }) => !missing);

  const api = {
    all, of, find, titleOf, usual, check, hostOf, forChats, isUsable,
    async readPeople() {
      const asked = async (what) => new Map(await Promise.all([...guri.paths.values()].filter(({ path }) => new RegExp(`^host/[^/]+/${what}$`).test(path)).map(async ({ path, run }) => [path.split("/")[1], await run({})])));
      [people, called, absent] = await Promise.all([asked("people").then((all) => new Map([...all].map(([name, some]) => [name, some?.map(guri.heldBy)]))), asked("called"), asked("missing")]);
      // A program can be closed or opened at any time, and nothing says it.
      clearTimeout(looking);
      if (absent.size && !guri.stopped) looking = setTimeout(() => readMachines(guri), LOOK_MS).unref();
    },

    /** Whether there is one where a whole turn can run. */
    haveTurn: () => all().some(({ name }) => guri.paths.has(`host/${name}/turn`)),
    /** The path that runs a whole turn in the host of a bot, which starts its machine if it is not on, or nothing if the host only runs programs, or for a guest. If it cannot be used now there is none either, but for a turn that `began` there, which goes on nowhere else. */
    turnOf(who, began) {
      const host = hostOf(who);
      const path = `host/${host}/turn`;
      if (!guri.paths.has(path) || !guri.can({ person: personOf(who) }, "member") || (!began && !isUsable(host, personOf(who)))) return undefined;
      return check(host, personOf(who)) && path;
    },

    /** What a plugin says of a computer has the holder of its person, and here it gets their name. */
    withPerson: (one) => one.person ? { ...one, holder: one.person, person: guri.heldBy(one.person) } : one,

    /** Whether the machine of the host of a bot is made. The first time it can take minutes, and a turn that needs no command does not wait for it. */
    isMade: async (who) => await guri.paths.get(`host/${hostOf(who)}/made`)?.run({}, who) ?? true,

    /** Whether a machine is of who has the name of its person now, and not of somebody who was removed. */
    isTheirs: ({ person, removed }) => removed === guri.sessions.accessOf(person).removed,
    /** Whether a bot can run a whole turn in a machine of its host that is on now. */
    async awake(who) {
      if (!guri.paths.has(`host/${hostOf(who)}/turn`)) return false;
      const machines = (await guri.paths.get(`host/${hostOf(who)}/list`)?.run({}))?.map(api.withPerson);
      return !machines || machines.some(({ bot, channel, person, removed, state }) => state === "on" && bot === who.bot && channel === who.channel && person === personOf(who) && api.isTheirs({ person, removed }));
    },

    /** Where what a person writes in a channel runs if they do not choose: a chat goes on where it is. */
    inChannel,
    /** When the one that the settings say cannot be used now: its title, why, and the title of the one that `runs` in its place, if there is one. */
    instead(person, place = { path: "/" }) {
      const wanted = guri.setting("host", place.path);
      const set = of(person).find(({ name }) => name === wanted);
      if (!set?.missing) return undefined;
      const used = usual(person, place);
      return { skipped: set.title, why: set.missing, runs: used === wanted ? undefined : titleOf(used, person) };
    },
    /** Says in the conversation where what a person wrote for `bot` runs, and why, if it is not where the settings say. If it is nowhere it says it once to each person, and again when a place that they had since then cannot be used either, with the way to where it is solved. It returns the message. */
    explain(message, person, name, bot) {
      const { channel, path, content: { host } } = message;
      if (!bot || (name && name !== "auto") || host !== usual(person, { id: channel, path }) || !guri.can({ person }, "member")) return message;
      const found = api.instead(person, { id: channel, path });
      const why = found && `${found.skipped} cannot be used now: ${found.why}`;
      const say = (text, more) => guri.dispatch({ channel, author: bot, content: { text, system: true, sent: true, quiet: true, ...more } });
      const runs = host && (!found || found.runs);
      const writer = guri.writerOf(person);
      const [told] = guri.sql("SELECT id FROM messages WHERE channel = ? AND content ->> '$.nowhere' = ? ORDER BY id DESC LIMIT 1", channel, writer);
      if (runs && told) guri.alter(told.id, { nowhere: null });
      if (found?.runs) say(`runs in ${found.runs}, as ${why}`);
      else if (!runs && !told) say(why ? `cannot run commands, as ${why}, and there is no other place` : "cannot run commands: there is no isolated place for them yet", { nowhere: writer });
      return message;
    },
    /** Where what a person writes now runs, or nothing if there is no place. `name` is the one that they chose, if they did. */
    choose(name, person, channel) {
      if (name && name !== "auto") return check(String(name), person);
      const there = inChannel(person, channel);
      // Auto is what it is with nothing chosen, unless that cannot be used now.
      return name && !isUsable(there, person) ? auto(person, channel) ?? there : there;
    },
    /** How a screen says it, or nothing if there is only one place. */
    label: (name) => name && (all().filter(({ people: some }) => some?.length !== 0).length > 1 || !find(name)) ? titleOf(name) : undefined,

    /** Where what a message asks for runs. What a bot wrote goes on where it was, but one to a chat runs where the chat does, and one from a chat where who opened it was. */
    ofMessage(message) {
      const { channel, path, person, content: { host, from } } = message;
      const opening = from && guri.chats.openingOf(from);
      if (find(host)) return host;
      const starter = guri.attention.starterOf(message);
      if (from && (opening?.person || opens(opening)?.from !== channel)) return inChannel(starter, { id: channel, path });
      const before = person ? undefined : guri.attention.causesOf(opening ?? message).next().value;
      return before ? api.ofMessage(before) : usual(starter, { id: channel, path });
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
      return !name || name === hostOf(who) ? hostOf(who) : check(name, personOf(who));
    },
  };
  return api;
}

/** The paths of the hosts, which createPaths() adds to the others. */
export function hostsPaths(guri) {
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
      const host = (what, input) => guri.paths.get(`host/${who.host}/${what}`)?.run(input, who);
      try {
        const { done, failed, stop } = await beforeStop(one, who);
        // With nothing done before, the host stops it when it always does.
        if (stop && (done || failed)) await host("stop", {});
        if (stop) return;
        await host("stay", { seconds: again });
      } catch (error) { guri.errors.note(error, { who }); }
      stopLater(one, who, again, again); // also after a failure: a computer that stays on is paid for
    }, seconds * 1_000).unref();
  }
  const isMember = ({ starter, person }) => guri.can({ person: starter ?? person }, "member");
  async function ask(what, input, who) {
    const name = guri.hosts.hostOf(who);
    const path = guri.paths.get(`host/${name}/${what}`);
    if (what === "run" || what === "turn" || (path && what === "wake")) guri.hosts.check(name, who.starter ?? who.person);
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
      by: "plugin", params: ["seconds", "again?", "bot?", "channel?", "holder?", "removed?"], help: "the computer of a bot stops in these seconds, or now with 0: what is done before is done, and if it fails it stays on for longer",
      async run({ seconds, again = seconds, bot, channel, holder, removed }, who) {
        const its = bot ? { bot, channel, person: guri.heldBy(holder), removed, host: who.host } : { person: who.person, starter: who.starter, removed: who.removed, bot: who.bot, channel: who.channel, host: who.host };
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
        return (await Promise.all(lists.map(async ({ path, run }) => (await run({})).map((one) => ({ ...guri.hosts.withPerson(one), host: path.split("/")[1] }))))).flat();
      },
    },
    "agent/machines/refresh": { by: "plugin", help: "say that what agent/machines returns changed, so the screens get it. It returns `closing` if the gateway is closing", run: async () => {
      await readMachines(guri);
      return { closing: guri.stopped };
    } },
    "agent/heard": heardPath,
    "agent/programs": { by: "plugin", help: "the programs that a machine has to have for the agents that are one, as their plugins say them", run: () => programsOf(guri) },
    "agent/nono": nonoPath(guri),
    "agent/working": { by: "plugin", help: "the agents that are in a turn, each with its channel", run: () => [...guri.turns.values()].map(({ bot, work }) => ({ bot, channel: work.channel })) },
    "agent/place": {
      help: "what a bot has to know of where it runs, for its prompt, and the same in a few words",
      /** It must not change during a turn. */
      async run(_, who) {
        if (!isMember(who)) return { text: "Nothing runs here: who asks is a guest. You can talk, and read and look for what was said in the channels where they are. For anything else, tell them to ask a member.", commands: "nowhere" };
        const host = guri.hosts.hostOf(who);
        if (!guri.hosts.isUsable(host, who.starter ?? who.person)) {
          const { title = host, missing } = guri.hosts.find(host, who.starter ?? who.person) ?? {};
          const why = !host ? "there is no isolated place that can be used" : missing ? `${title} cannot be used: ${missing}` : `${host} is not there anymore`;
          return { text: `Your commands do not run now: ${why}. The rest goes on as always: answer and talk. Say it only if what they ask for needs a command: they solve it in the settings, in Computers.`, commands: "nowhere" };
        }
        const { text, commands } = await ask("place", {}, who);
        const others = guri.hosts.forChats(who).filter(({ name }) => name !== guri.hosts.hostOf(who)).map(({ name }) => name);
        return { text: others.length ? `${text}\n\nYou run in the host ${guri.hosts.hostOf(who)}, and a chat that you open runs there too, unless you give it another one: ${others.join(", ")}. If one fails tell the person, and do not go on in another one before they say so.` : text, commands };
      },
    },
  };
}
