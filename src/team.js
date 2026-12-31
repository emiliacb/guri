/** The team, in the settings: the agents and the people in one view, and a view of each one with all that is theirs. */
import { OF_AGENTS } from "./config.js";
import { isOver } from "./roles.js";
import { MINE, action, change, choice, colorChoices, colorHelp, ending, list, ownNote, picture, text, withNow, write } from "./setting.js";
import { shownName, userName } from "./who.js";

const ALONE = "what only they could open stays closed until they use their recovery code, and without one it is lost";
const ROLE_HELP = { admin: "Does what a member does, changes the agents, the plugins and the settings of guri, and invites others", member: "Talks with the agents in private, creates channels and has agents run commands", guest: "Only talks in the channels where you add them, and no agent runs a command for them" };
const RISK = "Whoever is not a guest can make an agent run commands. Invite only who you trust with that";

const titleOf = (role) => role[0].toUpperCase() + role.slice(1);
const lostBy = (guri) => guri.sealed ? `If they had a password before, ${ALONE}` : undefined;
const rolesFor = (guri, person) => (person === guri.owner() ? ["admin", "member", "guest"] : ["member", "guest"]).map((value) => ({ value, title: titleOf(value) }));
/** What the owner loses when another person is. */
function lostWith(guri, me, name) {
  const [who, here] = [shownName(guri, name), guri.hosts.all(me).filter(({ owner, missing }) => owner && !missing).map(({ title }) => title).join(", ")];
  return `You will not choose anymore where agents run or which new plugins are used, nor encrypt the messages, give new passwords or start from zero, and only ${who} can give it back. Your keys, your accounts and your private conversations stay yours, so ${who} has to connect again what a plugin kept with your password${here && `. Your agents stop running programs in ${here}, and the ones of ${who} can read what yours left there`}`;
}
const inviting = (input) => change("POST /invites", input);

const seesRole = (guri, who, name) => name === who.person || guri.can(who, "admin");

export function team(guri, who) {
  const [people, agents] = [false, true].map((isAgent) => guri.agents().filter(({ model }) => Boolean(model) === isAgent));
  const rowsOf = (all, helpOf) => all.map((one) => ({ name: one.name, title: shownName(guri, one.name), help: [one.fullname && userName(one.name), helpOf(one)].filter(Boolean).join(" · "), color: one.color ?? undefined, to: `@${one.name}` }));
  const roles = rolesFor(guri, who.person).map((one) => ({ ...one, help: one.value === "guest" ? ROLE_HELP.guest : `${ROLE_HELP[one.value]}. Invite only who you trust to run commands` }));
  return [
    { options: [list("agents", "Agents", rowsOf(agents, ({ model }) => model))] },
    { options: [
      list("people", "People", rowsOf(people, ({ name, password }) => seesRole(guri, who, name) ? `${guri.people.givenTo(name)}${password ? "" : ", cannot log in"}` : "")),
      action("people.invite", "Invite somebody", "A link that works once, for a day. Who opens it chooses their password", { label: "Invite", confirm: lostBy(guri), fields: [
        { name: "name", title: "Their name", help: "Without one, they choose it", type: "write", optional: true },
        { name: "role", title: "Their role", type: "choice", value: "member", choices: roles },
      ], change: inviting() }),
    ] },
  ];
}

const pictureOf = (prefix, { name, picture: file }, canChange) => picture(`${prefix}.picture`, "Picture", undefined, {
  who: name, value: Boolean(file), ...(canChange && { change: change("PATCH /agents/:name", { name }, "picture") }),
  remove: canChange && file ? { label: "Remove", change: change("PATCH /agents/:name", { name, picture: "-" }) } : undefined,
});
const colorOf = (color) => color ? withNow(colorChoices, color).find(({ value }) => value === color).title : "The usual one";

/** @param {(name: string) => Promise<import("./settings.js").Group[]>} added what the plugins have for that agent */
async function agentGroups(guri, who, { name, added }) {
  const agent = guri.agent(name);
  const { model, color, profile, creator } = agent;
  const models = guri.models.map((one) => ({ value: one.name, title: one.name }));
  const canChange = guri.can(who, "admin");
  const to = (field) => change("PATCH /agents/:name", { name }, field);
  const works = Object.entries(OF_AGENTS).filter(([field]) => field !== "max_tokens" || !guri.modelOf(name)?.agent); // the program of an agent says how much it writes
  return [
    { options: [
      pictureOf(`agent.${name}`, agent, canChange || creator === who.person),
      canChange ? write(`agent.${name}.fullname`, "Full name", `What people see as its name. Without one they see ${name}, and ${userName(name)} still mentions it`, { kind: "line", value: agent.fullname ?? "", change: to("fullname") }) : agent.fullname && text(`agent.${name}.fullname`, "Full name", "Only an admin changes it", { value: agent.fullname }),
      canChange ? choice(`agent.${name}.model`, "Model", "The one that answers, for everybody", { value: model, choices: withNow(models, model, `${model}, which is not there now`), change: to("model") }) : text(`agent.${name}.model`, "Model", "Only an admin changes it", { value: model }),
      text(`agent.${name}.color`, "Color", "Each agent chooses its own: ask it for another one", { value: colorOf(color) }),
      canChange ? write(`agent.${name}.profile`, "Profile", "Its personality, what it is for and how it works", { kind: "long", value: profile ?? "", change: to("profile") }) : text(`agent.${name}.profile`, "Profile", "Only an admin changes it", { kind: "long", value: profile ?? "It has none" }),
    ] },
    { title: "How it works", options: works.map(([field, { title, help, choices, min, max }]) => {
      const facts = { value: guri.setting(field, "/", name), note: ownNote(guri, field) };
      if (!canChange) return text(`agent.${name}.${field}`, title, help, facts);
      const does = { ...facts, change: change("PATCH /agents/:name/config", { name }, field) };
      return choices ? choice(`agent.${name}.${field}`, title, help, { ...does, choices: withNow(choices.map((value) => ({ value, title: value })), facts.value) }) : write(`agent.${name}.${field}`, title, help, { ...does, kind: "number", min, max });
    }) },
    ...await added(name),
  ];
}

function personGroups(guri, who, { name }) {
  const { person: me } = who;
  const person = guri.agent(name);
  const { color, profile, password, salt } = person;
  const role = guri.people.givenTo(name);
  const isMine = name === me;
  const canChange = guri.can(who, "admin") && isOver(guri.people.givenTo(me), role);
  const isOfView = (path) => guri.views().some(({ channel }) => channel && `${path}/`.startsWith(`${channel}/`));
  const places = canChange && role === "guest" ? guri.channelsOf(me).filter(({ path }) => !guri.isPrivate(path) && !isOfView(path) && guri.isIn(me, path)) : [];
  const inside = places.filter(({ path }) => guri.isIn(name, path));
  const free = places.filter((one) => !inside.includes(one)).map(({ id, path }) => ({ value: id, title: `#${path}` }));
  const inProfile = isMine ? { to: "profile" } : {};
  return [
    { options: [
      pictureOf(`person.${name}`, person, isMine),
      seesRole(guri, who, name) && (canChange ? choice(`person.${name}.role`, "Role", ROLE_HELP[role], { value: role, choices: rolesFor(guri, me), change: change("PUT /agents/:name/role", { name }, "role") })
      : text(`person.${name}.role`, "Role", role === "owner" ? isMine ? "You have the last word here. To make somebody else the owner, open them in Team" : "They have the last word here, and cannot lose their access" : `Only ${role === "admin" ? "the owner" : "an admin"} can change it`, { value: titleOf(role) })),
      text(`person.${name}.color`, "Color", isMine ? colorHelp(Boolean(person.picture)) : `${person.picture ? "" : "Their little animal, and "}${person.picture ? "Their" : "their"} name in a terminal`, { value: colorOf(color), ...inProfile }),
      text(`person.${name}.about`, isMine ? "About you" : "About them", isMine ? "What the agents and the others know of you" : "What they say of themselves", { kind: "long", value: profile ?? "Nothing yet", ...inProfile }),
    ] },
    { title: "Channels", options: [
      free.length && action(`person.${name}.add`, "Add to a channel", "And to the ones inside it. They read all that was written there", { label: "Add", fields: [{ name: "channel", title: "The channel", type: "choice", value: free[0].value, choices: free }], change: change("PUT /channels/:channel/members/:name", { name }) }),
      ...inside.filter(({ path }) => !inside.some((one) => path.startsWith(`${one.path}/`))).map(({ id, path }) => ending(`person.${name}.out.${id}`, `#${path}`, "They read and write in it", "Take out", `${shownName(guri, name)} does not see #${path} anymore`, change("DELETE /channels/:channel/members/:name", { name, channel: id }))),
    ] },
    { title: "Access", options: canChange ? [
      (me === guri.owner() || (!password && !salt)) && action(`person.${name}.invite`, password ? "Give a new password" : "Invite again", password ? "For who lost theirs. With it they lose the accounts that they connected, and their computers are disconnected" : "What they wrote is still there", { label: "Get a link", confirm: role === "guest" ? undefined : [RISK, lostBy(guri)].filter(Boolean).join(". "), change: inviting({ name }) }),
      password && me === guri.owner() && action(`person.${name}.owner`, "Make them the owner", "They get the last word in this guri, and you become an admin", { label: "Transfer", danger: true, confirm: lostWith(guri, me, name), fields: [MINE], change: change("PUT /owner", { name }) }),
      password && ending(`person.${name}.remove`, "Remove", "They cannot log in anymore, and what the agents do for them stops. What they wrote stays", "Remove", `${shownName(guri, name)} loses their access now: their screens close, their computers are disconnected, and what they write from other services does not arrive. Only another invitation of the owner gives it back${guri.sealed ? `, and ${ALONE}` : ""}. Invited again, they do not get back their private conversations or what they added`, change("DELETE /agents/:name/password", { name })),
    ] : [] },
  ];
}

/** The view of each one, which a row of the team goes to. */
export const memberSections = (guri, who, added) => guri.agents().map(({ name, model }) => ({
  name: `@${name}`, title: shownName(guri, name), help: `${userName(name)} · ${model ? "An agent" : "A person"}`, under: "team", by: "member",
  groups: () => (model ? agentGroups : personGroups)(guri, who, { name, added }),
}));
