/** The channels: a new one, its name, what it has, and the order in which each person sees them. */
import { renamedSettings, setTalks, settingsFor, talksOf } from "./config.js";
import { FIELDS, Fatal } from "./db.js";
import { MADE } from "./members.js";
import { fold, parentOf, whole, wrongName } from "./places.js";
import { byActivity, byTime } from "./rows.js";
import { statusNamed } from "./statuses.js";

/** What tells apart the private conversations that go together: the ones of a person with each agent, or the ones inside the same one. */
const levelOf = (path, person) => path.split("/").length > 2 ? parentOf(path) : path.split("/").includes(person) ? "" : "/";

/** @param {import("./guri.js").Guri} guri */
export function createChannels(guri) {
  return {
    /**
     * One inside a private conversation needs a goal, and is a chat: who is in charge of it is the other one there, or between two people the author if it is `mine`. An agent starts with it.
     * @returns {number} the id of a new channel
     */
    create(target, author, by = author, goal = "", host = undefined, mine = false, outside = undefined) {
      const path = guri.pathOf(target, author);
      const inside = path.includes("/");

      if (inside) guri.enter(parentOf(path), author);
      else if (guri.agent(fold(path))) throw new Fatal(`${path} is the name of an agent`, 409);
      if (guri.exists(path)) throw new Fatal(guri.isPagePath(path) ? `there is already a page called ${path.slice(path.lastIndexOf("/") + 1)}` : `#${path} already exists`, 409);
      const pair = guri.pair(path);
      if (pair) guri.needAccounts(author, guri.botsIn(path));
      if (pair && !goal.trim()) throw Object.assign(new Fatal("a chat inside a private conversation needs a goal: what has to be true to end it", 400), { needs: "goal" });
      if (pair) return guri.chats.ask(path, author, goal.trim(), { text: goal.trim().replace(/^\//, " /"), from: guri.channelId(parentOf(path)), host, mine, outside, place: { path } }); // it is not a command
      guri.clearSettings(path);
      guri.addMember(path, author, MADE); // even when the one above is enough, so they stay in if this one becomes private
      const id = guri.channelId(path);
      if (goal.trim()) guri.startGoal(id, goal.trim());
      if (inside) guri.dispatch({ channel: guri.channelId(parentOf(path)), author: by, content: { text: "opened a subchannel", child: id } });
      return id;
    },

    /** What a new channel does before it is there. */
    clearSettings(path) {
      guri.readConfig();
      const channels = settingsFor(guri, path);
      if (JSON.stringify(channels) !== JSON.stringify(guri.config.channels)) guri.saveConfig(guri.config = { ...guri.config, channels });
    },

    /** Changes the last name of a channel. Its settings are by path, so they go with it. */
    rename(id, wanted, by) {
      guri.readConfig();
      const name = whole(wanted);
      const [from, before] = [guri.channelPath(id), guri.config];
      const to = from.includes("/") ? `${parentOf(from)}/${name}` : name;

      if (to === from) return id;
      const wrong = wrongName(name, guri.isPagePath(from) ? "page" : "channel", !from.includes("/"));
      if (wrong) throw new Fatal(wrong);
      if (guri.agentIn(from) || guri.views().some(({ channel }) => channel === from)) throw new Fatal(`${from} cannot have another name`);
      if (guri.placed(to) !== from && (guri.exists(to) || guri.agent(fold(to)))) throw new Fatal(guri.isPagePath(from) ? `there is already a page called ${name}` : `there is already something called ${to}`, 409);
      const channels = renamedSettings(guri, from, to);
      guri.saveConfig({ ...before, channels: { ...settingsFor(guri, to), ...channels } }); // with both names until it has the new one, because a private channel that is left without its settings in the middle is open
      try {
        guri.change("channels", id, by, { name: from.slice(from.lastIndexOf("/") + 1) }, { name }, () => guri.moveChannel(from, to));
        guri.config = { ...before, channels };
      } finally { guri.saveConfig(guri.config); }
      guri.refreshViewOf(from);
      guri.onChange();
      return id;
    },

    /**
     * @param {number} id
     * @param {Record<string, any>} changes the FIELDS and the `picture` to change, empty to remove one, and `before`, as in editRow(). In the conversation with an agent its status is the one of that agent
     * @param {string} person who sees it
     * @param {string} [by] who does it, if it is a bot
     */
    editChannel(id, { status, before, picture, ...changes }, person, by = person) {
      const path = guri.channelPath(id);
      const other = guri.agentIn(path, person);
      const given = { ...changes, ...(!other && { status }) };
      const clean = Object.fromEntries(FIELDS.filter((field) => given[field] !== undefined).map((field) => [field, String(given[field] ?? "").trim()]));
      const { deadline, goal } = clean;
      if (goal === "" && guri.pair(path) && path.split("/").length > 2) throw new Fatal("a chat inside a private conversation needs a goal", 400);
      if (goal === "" && !guri.pair(path) && path.includes("/") && guri.agent(by)?.model) throw new Fatal(`only a person can leave ${path} without a goal`, 400);
      if (clean.status) clean.status = statusNamed(guri, clean.status);
      const column = guri.chats.has(id) && guri.chats.columnOf(clean.status);
      if (column || clean.status === "archived") guri.editStatus(clean.status, {});
      if (deadline && (!/^\d{4}-\d\d-\d\d( \d\d:\d\d)?$/.test(deadline) || Number.isNaN(Date.parse(deadline.replace(" ", "T"))))) throw new Fatal("write the deadline like 2027-01-31, or 2027-01-31 18:00");
      if (column) guri.chats.put(id, column, by);
      guri.editRow("channels", id, { ...clean, picture }, by);
      if (other) guri.editRow("agents", other.name, { status }, by);
      if (before !== undefined && guri.pair(path)) guri.placeTalk(id, before, person);
      else if (before !== undefined) guri.place("channels", id, before, (guri.isPagePath(path) ? guri.channelRows() : guri.channelsOf(person)).filter((row) => !guri.pair(row.path) && parentOf(row.path) === parentOf(path)));
      guri.refreshViewOf(path);
      guri.onChange();
    },

    /** Puts a private conversation before another one of its level, or at the end. */
    placeTalk(id, before, person) {
      const all = guri.channelsOf(person);
      const talk = all.find((one) => one.id === id);
      const level = levelOf(talk.path, person);
      const others = all.filter((one) => one !== talk && guri.pair(one.path) && levelOf(one.path, person) === level);
      const at = others.findIndex((one) => one.id === before);
      others.splice(at < 0 ? others.length : at, 0, talk);
      const now = Date.now();
      setTalks(guri, person, Object.fromEntries(others.map((one, i) => [one.id, { at: now - i }])));
    },

    /** The agent that a person has a private conversation with, if the channel is one and not one inside it. */
    agentIn(path, person) {
      const pair = path.split("/").length === 2 && guri.pair(path);
      return pair ? pair.find(({ name }) => name !== person) ?? pair[0] : undefined;
    },

    /** The channels as a person sees them, in their order. The private conversations go last, by level: the ones with each person or agent stay where they are, and only what is inside one moves when somebody writes. */
    channelsOf(person) {
      const agents = guri.agents().map(({ name }) => name);
      const mine = talksOf(guri.config, person);
      const counts = guri.attention.countsOf(person);
      const [talks, rest] = [[], []];
      for (const row of guri.channelRows()) (/^[^/]+\//.test(row.path) && row.path.split("/", 2).every((name) => agents.includes(name)) ? talks : rest).push(row);
      const times = new Map(); // when somebody wrote in each one or inside it, but the work of a chat moves nothing
      for (const { id, path } of [...talks, ...rest]) for (let at = path; at !== "/"; at = guri.chats.has(id) ? "/" : parentOf(at)) times.set(at, Math.max(times.get(at) ?? 0, counts.get(id)?.last ?? 0));
      const known = talks.map((row) => {
        const other = guri.agentIn(row.path, person);
        return { ...row, last: times.get(row.path), position: mine[row.id]?.at, ...(other && { status: other.status }), nth: agents.indexOf(other?.name) };
      }).sort((a, b) => a.nth - b.nth);
      const levels = [...Map.groupBy(known, ({ path }) => levelOf(path, person))].flatMap(([above, level]) => above.length > 1 ? byTime(level) : level.sort((a, b) => (b.position ?? 0) - (a.position ?? 0)));
      const inside = [...Map.groupBy(rest.map((row) => ({ ...row, last: times.get(row.path) })), ({ path }) => parentOf(path))].flatMap(([above, level]) => above === "/" ? level : byActivity(level));
      return [...inside, ...levels].map(({ position: _, last: __, nth: ___, ...row }) => row);
    },
  };
}
