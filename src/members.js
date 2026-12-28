/** Who is in each channel that is not a private conversation: a person gets in alone or is added by another one, and leaves or is taken out. */
import { Fatal } from "./db.js";
import { nameOf } from "./named.js";
import { shownName } from "./who.js";

/** What seen.joined has for who made a channel. */
export const MADE = -1;
const above = (path) => path.slice(0, path.lastIndexOf("/"));

/** @param {import("./guri.js").Guri} guri */
export function createMembers(guri) {
  const isGone = (name) => guri.sessions.accessOf(name).since === Infinity;
  /** The one above that puts a person in a channel, if one does. A private channel has only its own people. */
  const isInAbove = (name, path) => path.includes("/") && !guri.fenced(path) && guri.isIn(name, above(path));
  const adderOf = (name, channel) => guri.sql("SELECT m.content ->> '$.by' AS by FROM seen s JOIN messages m ON m.id = s.joined WHERE s.joined > 1 AND s.agent = ? AND s.channel = ?", name, channel)[0]?.by;

  const takesOut = (person, name, by) => name === person || guri.people.isUnder(person, name) || (by === person && guri.can({ person }, "member"));

  /** Whether nobody else is left in a channel. In a private one a guest does not count, because they add nobody. */
  const isAlone = (name, path) => !guri.agents().some((other) => !other.model && other.name !== name && !isGone(other.name) && !(guri.isPrivate(path) && guri.people.isGuest(other.name)) && guri.isIn(other.name, path));
  /** Whose a channel is that is only of one person, so nobody adds others to it. */
  const onlyOf = (path) => Object.entries(guri.config.channels).find(([top, { only }]) => only && `${path}/`.startsWith(`${top}/`))?.[1].only;
  /** Whether a person can add others to a private channel. The only one who is left there can: nobody else could get into it again. */
  const opens = (person, path) => !onlyOf(path) && guri.isIn(person, path) && (guri.can({ person }, "admin") || isAlone(person, path)
    || guri.sql("SELECT 1 FROM seen WHERE agent = ? AND channel = ? AND joined = ?", person, guri.channelId(path), MADE).length > 0);

  /** Throws if one of those channels would be left with nobody who can add people to it. */
  function checkLast(name, paths, why) {
    const last = paths.find((path) => (guri.isPrivate(path) || (guri.sealed && !guri.byItself(path))) && isAlone(name, path));
    if (last) throw new Fatal(why(last), 409);
  }

  /** One line in the channel, from who did it. `by` is the person who asked for it. */
  const say = (channel, author, person, text, more) => guri.dispatch({ channel, author, content: { text, system: true, by: person, ...more, ...(author !== person && { sent: true }) } });

  return {
    onlyOf,
    /** What says for a path and who looks whether each person is in it, by their name, as isIn(), and which of them they can take out, who looks among them. It only has who is not there if who looks can add them. */
    rows(me) {
      const joined = Map.groupBy(guri.sql("SELECT s.agent, c.path, m.content ->> '$.by' AS by FROM seen s JOIN channels c ON c.id = s.channel LEFT JOIN messages m ON m.id = s.joined AND s.joined > 1 WHERE s.joined"), ({ path }) => path);
      const people = guri.agents().filter(({ name, model }) => !model && !isGone(name)).map(({ name }) => name);
      const isAdmin = guri.can({ person: me }, "admin");
      const adds = (name) => isAdmin || (guri.can({ person: me }, "member") && !guri.people.isGuest(name));
      const rowIn = (name, path) => joined.get(path)?.find(({ agent }) => agent === name);
      const isBelow = (path) => path.includes("/") && !guri.fenced(path);
      const isIn = (name, path) => Boolean(rowIn(name, path)) || (isBelow(path) && isIn(name, above(path)));
      const isShut = (name, path) => path.includes("/") && ((guri.isPrivate(above(path)) && !isIn(name, above(path))) || isShut(name, above(path)));
      return (path) => {
        if (guri.pair(path)) return {};
        const isPrivate = guri.isPrivate(path);
        const canAdd = !isPrivate || opens(me, path);
        return {
          people: Object.fromEntries(people.map((name) => [name, isIn(name, path)]).filter(([name, is]) => is || (canAdd && adds(name) && !isShut(name, path)))),
          takes: people.filter((name) => rowIn(name, path) && !(isBelow(path) && isIn(name, above(path))) && takesOut(me, name, rowIn(name, path).by)),
          private: isPrivate || undefined,
        };
      };
    },

    /** Somebody who is in a channel adds another person, who could get into it alone. */
    add(channel, name, { person, by }) {
      const path = guri.channelPath(channel);
      const agent = guri.agent(name);
      if (!agent || (!agent.model && isGone(name))) throw new Fatal(`there is nobody called ${name}`, 404);
      if (agent.model) throw new Fatal(`${name} is an agent: choose what it gets there`, 400);
      if (guri.people.isGuest(name) && (by !== person || !guri.can({ person }, "admin"))) throw new Fatal(`${name} is a guest: only an admin adds them to a channel, in its options or in the settings`, 403);
      if (guri.isIn(name, path)) return `${name} is in ${path} already.`;
      if (guri.isPrivate(path) && !guri.pair(path) && (by !== person || !opens(person, path))) throw new Fatal(by === person ? `#${path} is private: only who made it, or an admin who is in it, adds people` : "in a private channel only a person can add somebody, in its options", 403);
      guri.join(path, name, true);
      const { id } = say(channel, by, person, `${shownName(guri, by)} added ${shownName(guri, name)}.`, { added: name });
      guri.sql("UPDATE seen SET joined = ? WHERE agent = ? AND channel = ?", id, name, channel);
      guri.onSettings();
      return `Added ${name} to ${path}.`;
    },

    /** Takes a person out of every channel, together with the change that asks for it. Their private conversations and the channels that are only theirs stay. */
    leaveAll(name, save) {
      const theirs = Object.entries(guri.config.channels).filter(([, { only }]) => only === name).map(([path]) => path);
      const gone = guri.channelRows().filter(({ path }) => !guri.pair(path) && onlyOf(path) !== name && guri.isIn(name, path));
      checkLast(name, gone.map(({ path }) => path), (last) => {
        guri.onNotice(undefined, `You are the only one in #${last} who is not a guest. Add somebody to it, or nobody can add people to it without you`, name);
        return `${name} is the only one in a private channel who is not a guest, and a guest leaves all of theirs. They have to add somebody to it first`; // its name is not for who asks
      });
      guri.locks.together(() => {
        guri.sql("UPDATE seen SET joined = 0 WHERE agent = ? AND channel NOT IN (SELECT c.id FROM channels c JOIN json_each(?) t ON c.path = t.value OR substr(c.path, 1, length(t.value) + 1) = t.value || '/')", name, JSON.stringify(theirs));
        if (guri.sealed) guri.locks.leave(name);
        guri.offers.leave(name, guri.channelRows().filter(({ id, path }) => gone.some((one) => one.id === id) || guri.pair(path)?.some((one) => one.name === name)).map(({ id }) => id));
        save();
      });
    },

    /** A person leaves a channel and the ones inside it, but not the private ones, which have their own people. Who added them can take them out, and an admin who has a role above theirs. */
    remove(channel, name, { person, by }) {
      const path = guri.channelPath(channel);
      if (guri.pair(path)) throw new Fatal("a private conversation cannot be left", 400);
      if (!takesOut(person, name, adderOf(name, channel))) throw new Fatal(`only who added ${name}, or an admin, can take them out`, 403);
      if (!guri.isIn(name, path)) throw new Fatal(`${name} is not in #${path}`, 404);
      if (isInAbove(name, path)) throw new Fatal(`${name} is there because of #${above(path)}, which is the one to leave`, 409);
      const isApart = (one) => one !== path && (guri.fenced(one) || isApart(above(one)));
      const gone = guri.channelRows().filter((one) => `${one.path}/`.startsWith(`${path}/`) && !isApart(one.path));
      checkLast(name, gone.map((one) => one.path), (last) => `${name} is the last one in #${last} who is not a guest: nobody could add people to it again`);
      guri.locks.together(() => {
        for (const { id } of gone) guri.sql("UPDATE seen SET joined = 0 WHERE agent = ? AND channel = ?", name, id);
        if (guri.sealed) guri.locks.leave(name);
        guri.offers.leave(name, gone.map(({ id }) => id));
        say(channel, by, person, name === person ? `${shownName(guri, name)} left.` : `${shownName(guri, by)} took ${shownName(guri, name)} out${by === person ? "" : ` for ${shownName(guri, person)}`}.`);
      });
      guri.onSettings();
      return name === person ? `You left ${path}.` : `${name} is not in ${path} anymore.`;
    },
  };
}

/** The paths of who is in a channel, which createPaths() adds to the others with what it knows of who asks. */
export const membersPaths = (guri, { channelOf, personOf, actorOf, checkScreen, moving }) => ({
  "PUT /channels/:channel/members/:name": {
    by: "member bot", params: ["channel", "name?"], help: "get into a channel, or add another person to one that you are in. To a private one only who made it or an admin does, and only an admin adds a guest",
    call: "{channel, name?}: gets the person into a channel and moves their screen to it. With name it adds another person to it, only when who asks wants that, and never to a private one.",
    run({ channel, name }, who) {
      if (name && nameOf(name) !== who.person) return guri.members.add(channelOf(channel, who), nameOf(name), { person: personOf(who), by: actorOf(who) });
      checkScreen(who);
      return moving(guri.join(channel, who.person));
    },
  },
  "DELETE /channels/:channel/members/:name": {
    by: "guest bot", params: ["channel", "name?"], help: "leave a channel and the ones inside it, or take out a person that you added. An admin takes out who has a role below theirs",
    call: "{channel, name?}: only when who asks wants it, takes them out of a channel, or with name another person that they added, or one with a role below theirs if they are an admin. In a private channel only a person does it, in its options.",
    run({ channel, name }, who) {
      const id = channelOf(channel, who);
      if (who.tool && guri.people.isGuest(personOf(who))) throw new Fatal("a guest cannot come back alone, so only they leave a channel, in its options", 403);
      if (who.tool && guri.isPrivate(guri.channelPath(id))) throw new Fatal("in a private channel only a person can take somebody out, in its options", 403); // what the agent read could have asked for it
      return guri.members.remove(id, nameOf(name ?? personOf(who)), { person: personOf(who), by: actorOf(who) });
    },
  },
});
