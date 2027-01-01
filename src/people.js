/**
 * The people, and what each one can do here: guri.can() is the only check of a role, for a request, a /command, a tool of a bot and a plugin.
 * The role of a person is in `roles` of config.json, and who is not there is a member. The owner is who opened guri for the first time, until they give it to another person.
 *
 * Nobody gives a role that is not below their own, nor touches somebody who is not below them. So nobody raises themselves, and the owner is never left out.
 */
import { setRole } from "./config.js";
import { Fatal } from "./db.js";
import { BOT } from "./guri.js";
import { nameOf } from "./named.js";
import { ROLES, allows, isOver } from "./roles.js";
import { readMachines } from "./rows.js";
import { askedIn } from "./turns.js";
import { userName } from "./who.js";

/** @param {import("./guri.js").Guri} guri */
export function createPeople(guri) {
  /** The role that a person has, or will have when they can log in. What config.json says wrong is the lowest one. */
  function givenTo(name) {
    if (name === guri.owner()) return "owner";
    const roles = guri.config.roles ?? {};
    if (typeof roles === "object" && !Object.hasOwn(roles, name)) return "member";
    return ["guest", "member", "admin"].includes(roles[name]) ? roles[name] : "guest";
  }
  /** Nothing for a bot, for somebody who is not there and for who cannot log in. */
  const roleOf = (name) => {
    const agent = guri.agent(name);
    return agent && !agent.model && agent.password ? givenTo(name) : undefined;
  };

  /** Who is only in the channels where somebody put them, and never in the one of a person with an agent. */
  const isGuest = (name) => Boolean(guri.agent(name)) && !guri.agent(name).model && givenTo(name) === "guest"; // also before they choose a password, or others could add them where they are later

  /** Throws unless that person is over the other one, and over the role that they give. */
  function check(by, name, role) {
    if (role !== undefined && !(ROLES.includes(role) && role !== "owner")) throw new Fatal("the role can be admin, member or guest", 400);
    const mine = roleOf(by);
    if ((guri.agent(name) && !isOver(mine, givenTo(name))) || (role && !isOver(mine, role))) throw new Fatal("you can only do that with a role below yours", 403);
  }

  const isUnder = (by, name) => allows(roleOf(by), "admin") && isOver(roleOf(by), givenTo(name));

  /** What an admin did for others ends when they are not one anymore: nobody knows which invitations were theirs. */
  function leaves(role) { if (role === "admin") guri.sql("DELETE FROM invites"); }

  /** Stops what the bots do for a person, or it would go on with what they could do before. */
  function stopFor(name, by) {
    for (const { id } of guri.channelRows()) for (const { work, stop } of guri.turnsIn(id)) if ((askedIn(work.rows).starter ?? askedIn(work.rows).author) === name) stop(by);
  }

  /** Who does what a message asks gets the last text of its author, with what its starter can do: an agent changes one of its own also for somebody else. */
  function checkEdit(id, by, person) {
    const running = [...guri.states.values()].flatMap(({ turn, waiting }) => [...turn, ...waiting]).find((row) => row.id === id && row.asks && row.author === by && row.starter !== person);
    if (running) throw new Fatal(`an agent does what that message says for ${running.starter}, so nobody else can change it until it is done`, 403);
  }

  return {
    /** Why somebody does not get to a channel or a person. A guest gets the same words for what is not there and for what they cannot see. */
    missing: (name, why) => new Fatal(isGuest(name) ? "that is not there, or you are not in it" : why, 404),
    roleOf, givenTo, check, isUnder, leaves, stopFor, checkEdit, isGuest,
    /** @param {import("./guri.js").Who} who for a bot, it is the role of the person behind its turn, read now: a turn can last longer than a role */
    can: ({ tool, starter, person }, by) => allows(roleOf(tool ? starter ?? person : person), by, tool),
    /** For after a wait: there can be another owner since the path was asked for. */
    needOwner({ person }) { if (person !== guri.owner()) throw new Fatal("you are not the owner anymore", 409); },
    /** The owner gives guri to another person, and is an admin from then on. All of it or nothing. */
    handOver(name) {
      const owner = guri.owner();
      guri.db.transaction(() => {
        guri.sql("DELETE FROM invites"); // one of the owner could give another password to who is over them now
        guri.change("agents", name, owner, { owner: false }, { owner: true }, () => {});
        guri.change("agents", owner, owner, { owner: true }, { owner: false }, () => setRole(guri, owner, "admin"));
      })();
      guri.sealing = undefined;
      stopFor(owner, owner);
      guri.sessions.onClose([owner, name].flatMap((one) => guri.sessions.list(one).map(({ id }) => id)));
      guri.onSettings();
      const code = guri.sealed && !guri.locks.rowOf(name).gate ? " Get a recovery code in your profile: until then, the one that opens the messages if this computer is lost is the one of an owner before you." : "";
      guri.dispatch({ channel: guri.channelId(guri.pathOf(`@${BOT}`, name)), author: BOT, content: { text: `${userName(owner)} made you the owner of this guri. A computer that you connected runs now the agents of everybody who is not a guest. You choose where the agents run and which plugins they use, and only you can give it to somebody else. What a plugin kept with the password of ${userName(owner)} did not come with it: connect it again in the settings.${code}`, system: true, sent: true } });
    },
    /** Whether every guest who reads a channel reads another one too: what an agent says in the first can come from the second. */
    guestsRead: (place, path) => Object.keys(guri.config.roles ?? {}).filter(isGuest).every((name) => !guri.isIn(name, place) || guri.isIn(name, path)),

    give(name, role, by) {
      const before = givenTo(name);
      const save = () => guri.change("agents", name, by, { role: before }, { role }, () => setRole(guri, name, role));
      if (role === "guest" && before !== role) guri.members.leaveAll(name, save);
      else if (!save()) return;
      leaves(before);
      if (isOver(before, role)) stopFor(name, by);
      guri.sessions.onClose(guri.sessions.list(name).map(({ id }) => id)); // their screens connect again, and ask for all that they can see
      guri.onSettings();
      guri.onChange();
    },
  };
}

/** The paths that createPaths() adds to the others. */
export function peoplePaths(guri) {
  function personOf(written) {
    const name = nameOf(written);
    if (!guri.agent(name) || guri.agent(name).model) throw new Fatal(`there is no person called ${name}`, 404);
    return name;
  }
  async function give(name, role, who) {
    guri.people.give(name, role, who.person);
    if (role === "guest") await guri.call("person/removed", { holder: guri.holderOf(name) }, who);
  }
  return {
    "POST /invites": {
      by: "admin", params: ["name?", "role?"], texts: ["name"],
      help: "invite a person with a role below yours, admin, member or guest, or let the owner give a new password to one who lost theirs: get what lets them choose it, once and for a day. A member can make the bots run commands, and a guest only talks in the channels where an admin adds them",
      /** The code is not saved, and never goes in a channel, where the bots read. */
      async run({ name: written, role }, who) {
        const { person } = who;
        const name = written ? nameOf(written) : undefined; // or null would be somebody called null
        const check = () => {
          guri.people.check(person, name, role ?? (guri.agent(name) ? undefined : "member"));
          // A new password opens what is theirs, like their private conversations.
          if ((guri.agent(name)?.password || guri.agent(name)?.salt) && person !== guri.owner()) throw new Fatal(`only ${guri.owner()} can give a new password to somebody who had one`, 403);
        };
        check();
        const agent = guri.agent(name);
        if (role && agent && !agent.model) await give(name, role, who); // first: who stops being an admin ends every invitation
        check(); // there can be another owner since then
        const { code, expires } = guri.sessions.invite(name, role);
        if (role && name && !agent) await give(name, role, who);
        const link = guri.url && `${guri.url}/#invite=${code}`;
        const given = name ? guri.people.givenTo(name) : role ?? "member";
        const says = given === "guest" ? "They will only see the channels where you add them, in Team of the settings" : "They will be able to make the bots run commands";
        return { code, expires, link, copy: link ?? code, text: `For ${name ?? "somebody new"}, as ${given}, once and for a day: ${link ?? `the code ${code}, in guri tui with no password`}. ${says}` };
      },
    },
    "PUT /agents/:name/role": {
      by: "admin", params: ["name", "role"], help: "give a person another role below yours: admin, member or guest. It counts at once",
      async run({ name: written, role }, who) {
        const name = personOf(written);
        guri.people.check(who.person, name, role);
        await give(name, role, who);
        return `${name}: ${role}`;
      },
    },
    "PUT /owner": {
      by: "owner", params: ["name", "password"], help: "make another person who can log in the owner of this guri. You are an admin from then on, and only they can give it back. Your accounts, your keys and your private conversations stay yours. password is yours",
      async run({ name: written, password }, who) {
        const name = personOf(written);
        await guri.sessions.verify(who.person, password, who);
        guri.people.needOwner(who);
        if (guri.stopped) throw new Fatal("the gateway is closing", 409); // a start from zero goes on with the owner that it had
        if (name === who.person) throw new Fatal("you are the owner already", 409);
        if (!guri.agent(name).password) throw new Fatal(`${userName(name)} cannot log in, so nobody would be the owner`, 409);
        guri.people.handOver(name);
        await readMachines(guri);
        guri.errors.forget("all"); // the engine of a browser can write there what the one of before was reading
        return `${userName(name)} is the owner now, and you are an admin.`;
      },
    },
    "DELETE /agents/:name/password": {
      by: "admin", params: ["name"], help: "take away the access of a person with a role below yours. What they wrote stays, and an invitation of the owner gives it back",
      async run({ name: written }, who) {
        const name = personOf(written);
        if (name !== guri.owner()) guri.people.check(who.person, name);
        guri.sessions.remove(name, who.person);
        await guri.call("person/removed", { holder: guri.holderOf(name) }, who);
        await readMachines(guri);
        return `${name} cannot log in anymore.`;
      },
    },
  };
}
