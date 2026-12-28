/**
 * The settings: what each person can see and change of guri, as plain data that any screen draws its own way. GET /settings gives it, and
 * a screen never knows what an option is for: it shows it by its type, and changes it by asking for the path that it says.
 *
 * Who can do each thing is decided by that path, like for everybody else. Here an option is only left out when who asks could not use it.
 *
 * To add options of the core, add them to one of the SECTIONS, or a section with a function. A section without options is not there. A plugin adds
 * its own with a path that has `settings`, as Path in guri.js says, and each one that is on has a section for them.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { arranged, sidePartsOf, spotOf } from "./arrangement.js";
import { arrangingPaths } from "./arranging.js";
import { DEFAULTS, keysOf, pluginsOf, setDefaults, setKeys, setOwn, setPlugin, sidebarsOf, unknownIn, waitingOf } from "./config.js";
import { Fatal } from "./db.js";
import { draftsOf, takeAway, useDraft } from "./drafts.js";
import { KEYS, textOf } from "./keys.js";
import { convert, revert } from "./locks.js";
import { overview } from "./overview.js";
import { resetOption } from "./reset.js";
import { newCode, newKey } from "./sealed.js";
import { MIN_PASSWORD } from "./sessions.js";
import { allows, isOver } from "./roles.js";
import { seenBy } from "./rows.js";

const PLUGIN_MS = 3_000; // what a plugin can take to say its options
const COPY = "chat.before.db"; // the database as it was before it was encrypted, in the folder of the data
/** @type {Field} */
const MINE = { name: "password", title: "Your password", help: "To be sure that it is you", type: "secret" };
const ALONE = "what only they could open stays closed until they use their recovery code, and without one it is lost";
const LOSS = "Without this code and without your password, nobody can ever read again what was written where no agent reads, and if this computer is lost too, nothing at all";

/**
 * What a change asks for: `path` with `input`, plus what the person wrote or chose in the name `field`, or in the ones of the `fields` of the option.
 * What it answers can have a `text` to show and a `copy` to copy. An invitation or a code is not said again, so the text stays until the person closes it.
 * @typedef {{ path: string, input?: Record<string, any>, field?: string }} Change
 */
/** @typedef {{ value: any, title: string, color?: string, help?: string }} Choice `help` is only shown in a field, while it is the chosen one */
/** @typedef {{ name: string, title: string, type: "write" | "secret" | "choice", help?: string, value?: any, choices?: Choice[], optional?: boolean, again?: boolean }} Field with `again` it is written twice */
/**
 * `name` never changes and no other option has it. `note` is something to know now, like what waits for the gateway to open again.
 *   - text: the `value` is only to read. With `to`, the name of a section, it has a button that goes there, with what `label` says.
 *   A section with `live` is asked again each so many milliseconds while it is looked at.
 *   - write: a text, of a "line" or "long", or a "number" from `min` to `max`, as `kind` says.
 *   - choice: one of the `choices`.
 *   - color: one of the `choices` or any other, like #0b7285. It is the one of `who`, by name, to show it on them.
 *   - switch: true or false. `confirm` is what to ask before the change that it can have now. With `now`, the `value` is only what it will be, and this is what it still is. With `to`, the name of a section, there is a way to it beside the switch.
 *   - secret: the `value` only says whether there is one. The `fields` are what to write, `command` what to run before to get it, and `remove` how to take it away.
 *   - keys: a combination, like main+k or alt+up, which is pressed. `main` is the main key that the person has, and an empty one goes back to the usual one. A `pair` is another option of keys in the same row.
 *   - action: `label` is what its button says. It asks for its `fields` first, then for what `confirm` says, and `danger` is for what takes something away. With `copy`, the command that its help has, it also has a button that copies it.
 *   - map: a picture of the computers: `middle`, the one of the gateway, and `around`, the others. Each box has a `name`, a `title`, its `state`, whether it is `off`, its `load`, parts of a whole with what each one is, and `agents`, each with a `title` and its `load`.
 *     A click opens a box, which then also says `about` it and the `help` of each agent, shows the ones that are `asleep`, and has its `options`.
 *   - list: `items`, each one with its own `options`, and `at`, when it was used, in milliseconds.
 * @typedef {object} Option
 * @property {string} name
 * @property {string} title
 * @property {"text" | "write" | "choice" | "color" | "switch" | "secret" | "keys" | "action" | "list"} type
 * @property {string} [to]
 * @property {Option} [pair]
 * @property {boolean} [terminal] only a terminal shows it
 * @property {string} [help]
 * @property {string} [note]
 * @property {any} [value]
 * @property {boolean} [now]
 * @property {Change} [change]
 * @property {"line" | "long" | "number"} [kind]
 * @property {number} [min]
 * @property {number} [max]
 * @property {Choice[]} [choices]
 * @property {string} [who]
 * @property {Field[]} [fields]
 * @property {string} [label]
 * @property {string} [confirm]
 * @property {string} [folder] where what `confirm` asks about is, which is said after it and quieter
 * @property {boolean} [danger]
 * @property {string} [command]
 * @property {{ label: string, confirm?: string, change: Change }} [remove]
 * @property {{ name: string, title: string, help?: string, color?: string, at?: number, options: Option[] }[]} [items]
 */
/** @typedef {{ title?: string, options: Option[] }} Group */
/** @typedef {{ name: string, title: string, help: string, part?: string, under?: string, icon?: string, groups: Group[] }} Section `part` is the title that it shares in the menu with the ones next to it, and one without it is not there. An option of the one that it is `under` goes to it, and then the way back is that one */

/** The facts of each type, so what a plugin says cannot bring anything else to a screen. */
const FACTS = { text: [], write: ["kind", "min", "max"], choice: ["choices"], color: ["choices", "who"], switch: ["confirm", "now"], secret: ["fields", "command", "remove"], keys: [], action: ["label", "fields", "confirm", "folder", "danger", "copy"], list: ["items"] };

const COLORS = { Teal: "#0b7285", Green: "#2b7a3d", Violet: "#6a3fd8", Orange: "#b8502f", Brown: "#8a5a00" };

/** The choices, with the one that it has now even if nobody offers it. */
const withNow = (choices, value, title = value) => value == null || choices.some((one) => one.value === value) ? choices : [...choices, { value, title }];

const option = (type) => (name, title, help, facts) => ({ name, type, title, help, ...facts });
const [text, write, choice, color, secret, action] = ["text", "write", "choice", "color", "secret", "action"].map(option);
const list = (name, title, items) => option("list")(name, title, undefined, { items: items.map((item) => ({ ...item, options: item.options.filter(Boolean) })) });
const change = (path, input, field) => ({ path, input, field });
/** An action that takes something away, so it asks before. */
const ending = (name, title, help, label, confirm, does) => action(name, title, help, { label, confirm, danger: true, change: does });

function profile(guri, { person }) {
  const { color: value, picture, profile: about } = guri.agent(person);
  const mine = (field) => change("PATCH /agents/:name", { name: person }, field);
  const choices = withNow(Object.entries(COLORS).map(([title, value]) => ({ value, title })), value).map((one) => ({ ...one, color: one.value }));
  return [
    { options: [
      text("profile.name", "Name", "It cannot be changed yet", { value: `@${person}` }),
      color("profile.color", "Color", picture ? "Your name in a terminal, and your little animal if you take your picture away" : "Your little animal, and your name in a terminal", { value, choices, who: person, change: mine("color") }),
      write("profile.about", "About you", "People see it in your profile, and agents read it to know who they talk to and what you can be asked for", { kind: "long", value: about ?? "", change: mine("profile") }),
    ] },
  ];
}

/** To log out is the last thing of the profile, below what the plugins add. */
function security(guri, { person, screen }) {
  return [
    { title: "Security", options: [
      secret("security.password", "Password", "To log in. A new one closes your other sessions, disconnects the computers that you added, and takes away the accounts of other services that you log in with: link them again after", {
        value: true, change: change("PUT /agents/:name/password", { name: person }),
        fields: [{ name: "old", title: "The password that you have", type: "secret" }, { name: "password", title: "The new password", help: `${MIN_PASSWORD} characters or more`, type: "secret", again: true }],
      }),
      text("security.sessions", "Open sessions", "Where you are logged in", { value: String(guri.sessions.list(person).length), to: "sessions", label: "See all" }),
      guri.sealed && guri.locks.needsCode(person) ? action("security.lost", "I lost the old recovery code", "What you held before your last password opens only with it. If you do not have it, get another one for what you hold now", { label: "Get a code", danger: true, confirm: "What only the old code opens is lost: nobody can ever read it again", fields: [MINE], change: change("POST /code", { giveUp: true }) })
      : guri.sealed && action("security.code", "Recovery code", "A new code that opens what you wrote where no agent reads, if you forget your password. The one that you had stops working. Keep it outside this computer", { label: "Get a code", fields: [MINE], change: change("POST /code") }),
      guri.sealed && action("security.recover", "Use your recovery code", "After an invitation gave you another password: it brings back the channels that only their people open", { label: "Use it", fields: [{ name: "code", title: "The code", type: "write" }], change: change("PUT /code") }),
      guri.sealed && !guri.locks.needsCode(person) && action("security.renew", "Renew my keys", "If somebody else can know your password, change it first, and then do this. Each channel that you hold gets a new key, and you get a new recovery code", { label: "Renew", confirm: "The recovery code that you had stops working. A copy of the database from before still opens with the password of then", fields: [MINE], change: change("POST /code", { renew: true }) }),
      screen && ending("security.logout", "Log out", "This screen closes", "Log out", "Log out here?", closing("current")),
    ] },
  ];
}

const closing = (id) => change("DELETE /sessions/:id", { id: String(id) });

function sessions(guri, { person, screen }) {
  const isHere = ({ id }) => id === screen?.id;
  const all = guri.sessions.list(person).toSorted((a, b) => isHere(b) - isHere(a) || b.used - a.used);
  const others = all.filter((one) => !isHere(one)).length;
  return [
    { options: [others && ending("security.others", "Log out everywhere else", others === 1 ? "1 other session is open" : `${others} other sessions are open`, "Log out", "Close all your other sessions?", closing("others"))] },
    { options: [list("sessions", "Open sessions", all.map((one) => ({
      name: String(one.id), title: one.device || "a script", help: isHere(one) ? "this one" : "", at: one.used,
      options: [ending(`session.${one.id}.close`, "Log out there", "It has to log in again to go on", "Log out", `${isHere(one) ? "This screen closes. " : ""}Log out ${one.device || "that session"}?`, closing(one.id))],
    })))] },
  ];
}

function accounts(guri, { person }) {
  const mine = Object.entries(Object.groupBy(guri.accountsFor(person), ({ model }) => model));
  const { channel } = seenBy(guri, person).rows;
  const first = channel.find(({ name }) => name === `@${guri.setting("bots", "/").find((bot) => guri.agent(bot))}`) ?? channel[0];
  const links = guri.bridges.read().links.filter((link) => link.person === person);
  return [
    { title: mine.length ? "Of the agents" : undefined, options: mine.map(([model, all]) => {
      const [{ title, command, connected }] = all;
      const bots = all.map(({ bot }) => `@${bot}`).join(" and ");
      return secret(`account.${model}`, title, `${bots} ${all.length > 1 ? "answer" : "answers"} you with your own account. It is saved encrypted, and only used for you`, {
        value: connected, command, change: change("PUT /agents/:name/accounts/:model", { name: person, model }),
        fields: [{ name: "secret", title: "The token", help: "What the command gives you", type: "secret" }],
        remove: connected ? { label: "Disconnect", confirm: `${bots} will not answer you until you connect it again`, change: change("DELETE /agents/:name/accounts/:model", { name: person, model }) } : undefined,
      });
    }) },
    ...guri.logins.ways().map(({ name, title }) => {
      const mine = guri.logins.of(person, name);
      return { title, options: [
        mine && text(`login.${name}.who`, "Linked", "Whoever has that account can log in as you", { value: mine.name }),
        action(`login.${name}.link`, mine ? "Link another one" : `Log in with ${title}`, `Write your password, and then choose your account of ${title} in the browser. From then on you can log in with it, and your password works as always${mine ? ". The one before cannot anymore, and your other sessions are closed" : ""}`, {
          label: "Link", fields: [MINE], change: change(`POST /logins/${name}`),
        }),
        mine && ending(`login.${name}.end`, `Stop logging in with ${title}`, "Your password works as always", "Unlink", "That account cannot log in as you anymore, and your other sessions are closed", change("DELETE /logins/:way", { way: name })),
      ] };
    }),
    ...guri.bridges.names().map((bridge) => {
      const { title } = guri.plugins.about(guri.paths.get(`bridge/${bridge}/open`).plugin);
      const linked = links.filter((link) => link.bridge === bridge);
      return { title, options: [
        linked.length && text(`link.${bridge}.who`, "Linked", "What arrives from there is written as you", { value: linked.map((link) => `${link.name || link.from} writes in ${guri.bridges.nameOf(link)}`).join(", ") }),
        action(`link.${bridge}.start`, linked.length ? "Link another one" : `Write from ${title}`, "You get a code to send from there, only once. Whoever sends it writes as you", {
          label: "Get a code", change: change("POST /links", { bridge }),
          fields: [{ name: "channel", title: "Where what you write there goes", type: "choice", value: first?.id, choices: channel.map(({ id, name }) => ({ value: id, title: name })) }],
        }),
        linked.length && ending(`link.${bridge}.end`, `End the link with ${title}`, "What arrives from there is ignored", "Unlink", `Nothing that you write from ${title} will arrive anymore`, change("DELETE /links/:bridge", { bridge })),
      ] };
    }),
  ];
}

/** What is missing before there is a service to choose, with the way to where it is done. */
function unlinked(guri, person) {
  const value = "Nowhere";
  const names = guri.bridges.names();
  if (guri.bridges.read().links.some((link) => link.person === person && names.includes(link.bridge))) return ["Write something from the service that you linked, and then you can choose it here", { value, to: "accounts", label: "See it" }];
  if (names.length) return ["Link a service to be told there", { value, to: "accounts", label: "Link a service" }];
  return person === guri.owner() ? ["Turn on a service to be told there", { value, to: "plugins", label: "Turn one on" }] : ["There is no service here to be told in", { value }];
}

function notifications(guri, { person }) {
  const away = guri.attention.away.of(person) ?? "";
  const ways = guri.bridges.waysOf(person).map(({ bridge }) => bridge);
  const [name, title] = ["notifications.away", "If I do not see it, tell me"];
  if (!ways.length && !away) return [{ options: [text(name, title, ...unlinked(guri, person))] }];
  const choices = ["", ...ways].map((bridge) => ({ value: bridge, title: bridge ? `In ${guri.plugins.about(guri.paths.get(`bridge/${bridge}/send`).plugin).title}` : "Nowhere" }));
  return [{ options: [choice(name, title, "At once if no screen of yours is open, and after a minute if one is. It only says who wrote and where", {
    value: away, choices: withNow(choices, away, `In ${away}, which is not there now`), change: change("PUT /agents/:name/away", { name: person }, "bridge"),
  })] }];
}

const sentence = (text) => text[0].toUpperCase() + text.slice(1);

function shortcuts(guri, { person }) {
  const mine = keysOf(guri.config, person);
  const all = Object.values(KEYS).flat();
  const paired = new Set(all.map(({ pair }) => pair));
  const to = (name) => change("PUT /keys", { name }, "keys");
  const row = ({ name, does, keys, terminal, fixed, pair, both }) => {
    const value = mine[name] ?? keys;
    return option("keys")(`keys.${name}`, sentence(both ?? does), fixed ? `In the browser it is always ${textOf(keys.replace("main", "ctrl"))}` : undefined, {
      terminal, value: terminal && mine.main !== "option" ? value.replace("main", "ctrl") : value, change: to(name),
      pair: pair && row(all.find((one) => one.name === pair)),
    });
  };
  const rows = (which) => all.filter((one) => one.name && !paired.has(one.name) && Boolean(one.often) === which).map(row);
  const mains = { "": "The usual one", ctrl: "Ctrl", cmd: "Cmd", option: "Option, or Alt" };
  return [
    { options: [choice("keys.main", "Main key", "Usually Cmd on a Mac, and Ctrl in the rest and in a terminal", { note: mine.main === "option" ? "Many terminals of a Mac write a symbol until Option is set as Meta" : undefined, value: mine.main ?? "", choices: Object.entries(mains).map(([value, title]) => ({ value, title })), change: to("main") })] },
    { title: "Used most", options: rows(true) },
    { options: [list("keys.more", "Shortcuts", [{ name: "more", title: "More shortcuts", options: rows(false) }])] },
    { options: [Object.keys(mine).length && ending("keys.usual", "Go back to the usual ones", undefined, "Go back", "All your shortcuts are the usual ones again", change("PUT /keys"))] },
  ];
}

function sidebars(guri, { person }) {
  const parts = sidePartsOf(guri.views());
  const { places } = sidebarsOf(guri.config, person);
  const now = arranged(places, parts);
  const choices = Object.entries({ left: "Left", right: "Right", hidden: "Hidden" }).map(([value, title]) => ({ value, title }));
  return [
    { options: parts.map(({ id, title }) => choice(`sidebars.${id}`, title, undefined, { value: spotOf(now, id).side, choices, change: change("PATCH /sidebars", { part: id }, "side") })) },
    { options: [places && ending("sidebars.first", "Put all as at first", undefined, "Put back", "Every part goes to its first place. Your favorites stay", change("PUT /sidebars"))] },
  ];
}

async function agents(guri, who) {
  const models = guri.models.map(({ name }) => ({ value: name, title: name }));
  const bots = guri.agents().filter(({ model }) => model);
  return [{ options: [guri.can(who, "owner") && defaultOption(guri, "host")] }, { options: [list("agents", "Agents", await Promise.all(bots.map(async ({ name, model, color, profile: about }) => {
    const to = (field) => change("PATCH /agents/:name", { name }, field);
    const canChange = guri.can(who, "admin");
    const isAccepted = guri.people.isAccepted(name);
    const note = isAccepted ? undefined : "It does not run on the computer of the gateway until the owner accepts this profile";
    return { name, title: `@${name}`, help: model, color: color ?? undefined, options: [
      !canChange ? text(`agent.${name}.model`, "Model", "Only an admin changes it", { value: model }) : choice(`agent.${name}.model`, "Model", "The one that answers, for everybody", { value: model, choices: withNow(models, model, `${model}, which is not there now`), change: to("model") }),
      text(`agent.${name}.color`, "Color", "Each agent chooses its own: ask it for another one", { value: color ?? "the usual one" }),
      !canChange ? text(`agent.${name}.profile`, "Profile", "Only an admin changes it", { value: about ?? "It has none", note }) : write(`agent.${name}.profile`, "Profile", "Its personality, what it is for and how it works", { kind: "long", value: about ?? "", note, change: to("profile") }),
      !isAccepted && guri.can(who, "owner") && action(`agent.${name}.accept`, "Accept its profile", "Read it first: with it the agent can run commands on the computer of the gateway, as you", { label: "Accept", change: change("PATCH /agents/:name", { name, profile: about ?? "" }) }),
      ...(await added(guri, who, "agent", { agent: name })).flatMap(({ options }) => options),
    ] };
  })))] }];
}

const ROLE_HELP = { admin: "Does what a member does, changes the agents, the plugins and the settings of guri, and invites others", member: "Talks with the agents in private, creates channels and has agents run commands", guest: "Only talks in the channels where you add them, and no agent runs a command for them" };

function people(guri, { person: me }) {
  const isOwner = me === guri.owner();
  const roles = (isOwner ? ["admin", "member", "guest"] : ["member", "guest"]).map((value) => ({ value, title: value[0].toUpperCase() + value.slice(1) }));
  const risk = "Whoever is not a guest can make an agent run commands. Invite only who you trust with that";
  const invited = roles.map((one) => ({ ...one, help: one.value === "guest" ? ROLE_HELP.guest : `${ROLE_HELP[one.value]}. Invite only who you trust to run commands` }));
  const lost = guri.sealed ? `If they had a password before, ${ALONE}` : undefined;
  const confirm = [risk, lost].filter(Boolean).join(". ");
  const inviting = (input) => change("POST /invites", input);
  const isOfView = (path) => guri.views().some(({ channel }) => channel && `${path}/`.startsWith(`${channel}/`));
  const places = guri.channelsOf(me).filter(({ path }) => !guri.isPrivate(path) && !isOfView(path) && guri.isIn(me, path));

  function optionsOf({ name, password, salt }) {
    const role = guri.people.givenTo(name);
    if (!isOver(guri.people.givenTo(me), role)) return [text(`person.${name}`, "Role", role === "owner" ? "Who opened this guri for the first time. They cannot lose their access" : "Only the owner can change it", { value: role })];
    const inside = role === "guest" ? places.filter(({ path }) => guri.isIn(name, path)) : [];
    const free = role === "guest" ? places.filter((one) => !inside.includes(one)).map(({ id, path }) => ({ value: id, title: `#${path}` })) : [];
    return [
      choice(`person.${name}.role`, "Role", ROLE_HELP[role], { value: role, choices: roles, change: change("PUT /agents/:name/role", { name }, "role") }),
      free.length && action(`person.${name}.add`, "Add to a channel", "And to the ones inside it. They read all that was written there", { label: "Add", fields: [{ name: "channel", title: "The channel", type: "choice", value: free[0].value, choices: free }], change: change("PUT /channels/:channel/members/:name", { name }) }),
      ...inside.filter(({ path }) => !inside.some((one) => path.startsWith(`${one.path}/`))).map(({ id, path }) => ending(`person.${name}.out.${id}`, `#${path}`, "They read and write in it", "Take out", `@${name} does not see #${path} anymore`, change("DELETE /channels/:channel/members/:name", { name, channel: id }))),
      (isOwner || (!password && !salt)) && action(`person.${name}.invite`, password ? "Give a new password" : "Invite again", password ? "For who lost theirs. With it they lose the accounts that they connected, and their computers are disconnected" : "What they wrote is still there", { label: "Get a link", confirm: role === "guest" ? undefined : confirm, change: inviting({ name }) }),
      password && ending(`person.${name}.remove`, "Remove", "They cannot log in anymore, and what the agents do for them stops. What they wrote stays", "Remove", `@${name} loses their access now: their screens close, their computers are disconnected, and what they write from other services does not arrive. Only another invitation of the owner gives it back${guri.sealed ? `, and ${ALONE}` : ""}`, change("DELETE /agents/:name/password", { name })),
    ];
  }

  return [
    { options: [action("people.invite", "Invite somebody", "A link that works once, for a day. Who opens it chooses their password", { label: "Invite", confirm: lost, fields: [
      { name: "name", title: "Their name", help: "Without one, they choose it", type: "write", optional: true },
      { name: "role", title: "Their role", type: "choice", value: "member", choices: invited },
    ], change: inviting() })] },
    { options: [list("people", "People", guri.agents().filter(({ model }) => !model).map((one) => ({
      name: one.name, title: `@${one.name}`, help: `${guri.people.givenTo(one.name)}${one.password ? "" : ", cannot log in"}`, color: one.color ?? undefined, options: optionsOf(one),
    })))] },
  ];
}

function plugins(guri, _who, _isWanted, views) {
  const drafts = draftsOf(guri).map(({ name, folder, title, help, version, asks, problem }) => problem
    ? text(`draft.${name}`, title, `It cannot be used: ${problem}`, { value: folder })
    : action(`draft.${name}`, title, help, { label: "Use it", confirm: asks, folder: `It is in ${folder}.`, change: change("PUT /drafts/:name", { name, version }) }));
  return [{ title: "Waiting for your yes", options: drafts }, { title: drafts.length ? "The ones that guri has" : undefined, options: pluginsOf(guri).map((plugin) => {
    const { name, title, on, running, missing, whens, loses, help } = plugin;
    const needs = !on && missing.length ? `It needs ${missing.join(", ")} in "plugins.${whens[0]}" of config.json first` : undefined;
    const now = running === on ? undefined : running;
    const to = views.find((view) => view.name === viewOf(name))?.name;
    return option("switch")(`plugin.${name}`, title, help, { value: on, now, to, note: waitingOf(plugin) ?? needs, confirm: on && loses.length ? loses.join(" ") : undefined, change: change("PUT /plugins/:name", { name }, "on") });
  }) }];
}

const viewOf = (plugin) => `plugins/${plugin}`;

/** What each plugin has for who asks, in a section of its own. The menu has the ones with something to configure, and the others only have the way to take them away, if they can be. */
async function pluginViews(guri, who, wanted) {
  if (wanted && !wanted.startsWith("plugins")) return [];
  const views = await Promise.all(pluginsOf(guri).filter(({ name }) => !wanted || ["plugins", viewOf(name)].includes(wanted)).map(async ({ name, title, help, on, loses }) => {
    const given = on ? (await added(guri, who, "plugin", { plugin: name })).filter(({ options }) => options.length) : [];
    const [mine, everybody] = [true, false].map((isTheirs) => given.filter(({ by }) => allows("member", by) === isTheirs));
    const named = (groups, whose) => groups.map((group, i) => mine.length && everybody.length && !i ? { ...group, title: group.title ?? whose } : group);
    const taking = guri.plugins.isOwn(name) && ending(`own.${name}`, "Made for this guri", `It is in ${guri.plugins.folderOf(name)}`, "Take it away",
      guri.plugins.isIncluded(name) ? `The ${name} that comes with guri is used again. This one stays as a draft.` : ["It stays as a draft.", ...loses].join(" "), change("DELETE /plugins/:name", { name }));
    return {
      name: viewOf(name), title, help, part: given.length ? "Plugins" : undefined, under: guri.can(who, "admin") ? "plugins" : undefined, icon: [...guri.paths.values()].find(({ plugin, view, icon }) => plugin === name && view && icon)?.icon ?? "plug",
      groups: withOptions(guri, who, [...named(mine, "Only for you"), ...named(everybody, "For everybody"), { options: [taking] }]),
    };
  }));
  return views.filter(({ groups }) => groups.length);
}

/** Without the options that who asks could not change. */
function withOptions(guri, who, groups) {
  const canUse = ({ change }) => !change || guri.can(who, guri.paths.get(change.path)?.by);
  return groups.map(({ title, options }) => ({ title, options: options.filter((one) => one && canUse(one)) })).filter(({ options }) => options.length);
}

/** What a channel has if it does not say another thing. There is no option to choose where to run with only one place. */
function defaultOption(guri, name) {
  const { title, help, choices, titles, when, min, max } = DEFAULTS[name];
  if (when && !when(guri)) return undefined;
  const count = Object.values(guri.config.channels).filter((settings) => settings?.[name] !== undefined).length;
  const isHost = name === "host";
  const value = isHost ? guri.hosts.usual(guri.owner()) : guri.setting(name, "/");
  const all = (isHost ? choices(guri) : choices)?.map((one) => ({ value: one, title: isHost ? guri.hosts.titleOf(one) : titles?.[one] ?? one }));
  const facts = choices ? { choices: withNow(all, value, `${value}${isHost ? ", which is not there now" : ""}`) } : { kind: "number", min, max };
  if (isHost && facts.choices.length < 2) return undefined;
  return (choices ? choice : write)(`default.${name}`, title, help, { ...facts, value, change: change("PATCH /config", undefined, name), note: count ? `${count === 1 ? "1 channel has its own" : `${count} channels have their own`} in config.json, which stays` : undefined });
}

function advanced(guri) {
  const unknown = unknownIn(guri.config, guri);
  return [{ options: [unknown.length && text("config.unknown", "Not used in config.json", "Nothing uses these names now. They stay there until you take them out", { value: unknown.join(", ") })] }, { options: Object.keys(DEFAULTS).filter((name) => name !== "host").map((name) => defaultOption(guri, name)) }, { title: "Danger", options: [resetOption(guri)] }];
}

/** The owner sees what it protects and what not, gets a code, and writes it again: only then the messages are encrypted. */
function encryption(guri) {
  const copy = join(guri.dir, COPY);
  if (guri.sealed) return [{ options: [text("encryption.state", "The messages are encrypted", "Whoever gets the file of the database, or a copy of it, cannot read what they say", { value: "On", note: existsSync(copy) ? `The copy from before is still in clear, in ${copy}` : undefined }),
    action("encryption.stop", "Leave them in clear again", "No message is lost. The recovery codes of everybody stop working. If a channel is closed, nothing changes until one of its people logs in", { label: "Decrypt", danger: true, confirm: "Whoever gets the folder of the data, or a copy of it, reads all of the messages again, also the ones of the channels where you are not", fields: [MINE], change: change("DELETE /encryption") }),
  ] }];
  return [{ options: [
    text("encryption.state", "The messages are not encrypted", "Whoever has the folder of the data, or a copy of it, reads all of them", { value: "Off" }),
    text("encryption.protects", "What it protects", "What each message says, the goal and the description of each channel, what they said before each change, and what the agents did, from whoever gets the file of the database or a copy of it"),
    text("encryption.not", "What it does not", "Anybody with the file still reads the names, which can have the first words of a goal, the dates and who wrote. With the folder, also the pictures, the files of the agents, what waits in the bridges and the copies from before. What an agent reads goes to the provider of its model, and this computer opens by itself every channel where an agent reads. The others too, until one of their people logs in: from then on, only with the password or the recovery code of one of them. After an invitation gives somebody another password, whoever has the one from before and a copy of the file from then can also open what comes after, until that person uses their recovery code or gets a new one. And it does not stop whoever can change the files of this computer"),
    action("encryption.code", "Encrypt the messages", `First you get a recovery code, to keep outside this computer. ${LOSS}`, { label: "Get the code", fields: [MINE], change: change("POST /encryption") }),
    guri.sealing && action("encryption.start", "Encrypt now", `First a copy of the database as it is stays in ${copy}, in clear. Then every message is encrypted, which takes some seconds`, { label: "Encrypt", confirm: LOSS, fields: [{ name: "code", title: "The recovery code, again", type: "write" }], change: change("PUT /encryption") }),
  ] }];
}

const SECTIONS = [
  { name: "profile", title: "Profile", help: "How others see you here", part: "You", groups: profile, last: security },
  { name: "sessions", title: "Open sessions", help: "Where you are logged in", under: "profile", groups: sessions },
  { name: "accounts", title: "Accounts", help: "What you connect to guri. Nobody else sees it", part: "You", by: "member", groups: accounts },
  { name: "notifications", title: "Notifications", help: "What each channel notifies you of is in the options of that channel", part: "You", by: "member", groups: notifications },
  { name: "shortcuts", title: "Shortcuts", help: "The same in all your screens. Choose one to change its keys", part: "You", groups: shortcuts },
  { name: "sidebars", title: "Sidebars", help: "Where each part is, the same in all your screens", part: "You", by: "guest", groups: sidebars },
  { name: "machines", title: "Computers", help: "Where the agents run, and how loaded their computers are", part: "This guri", by: "member", live: 5_000, groups: overview },
  { name: "agents", title: "Agents", help: "Who answers, and how", part: "This guri", by: "member", groups: agents },
  { name: "people", title: "People", help: "Who can log in, and what they can do", part: "This guri", by: "admin", groups: people },
  { name: "plugins", title: "Plugins", help: "What guri has besides its core", part: "This guri", by: "admin", groups: plugins },
  { name: "advanced", title: "Advanced", help: "What each channel has, if it does not say another thing", part: "This guri", by: "admin", groups: advanced },
  { name: "encryption", title: "Encryption", help: "Who can read the messages in the folder of the data", part: "This guri", by: "owner", groups: encryption },
];

/**
 * An option of a plugin with only what a screen knows, and which who asks can use.
 * @param {string} plugin its name goes before the one of the option, so two plugins can have the same
 */
function checked(guri, { person }, plugin, option) {
  const reach = (change) => {
    const { path, input = {}, field } = change ?? {};
    if (!path?.includes(" ") || !guri.can({ person }, guri.paths.get(path)?.by)) throw new Error(`${option.name}: ${path ? `you cannot reach ${path}` : "it has no path"}`);
    return { path, input, field };
  };
  const { name, title, type, help, note, value, change, remove } = option;
  if (!name || !title || !Object.hasOwn(FACTS, type)) throw new Error("each option needs a name, a title and a type");
  const facts = Object.fromEntries(FACTS[type].map((fact) => [fact, option[fact]]));
  if (type === "choice" && !Array.isArray(option.choices)) throw new Error(`${name}: it has no choices`);
  if (type === "secret" && !option.fields?.length) throw new Error(`${name}: it has no fields`);
  if (type === "list") facts.items = (option.items ?? []).map((item) => ({ name: String(item.name), title: String(item.title), help: item.help, color: item.color, at: item.at, options: (item.options ?? []).map((one) => checked(guri, { person }, `${plugin}.${name}.${item.name}`, one)) }));
  if (remove) facts.remove = { label: String(remove.label), confirm: remove.confirm, change: reach(remove.change) };
  return { name: `${plugin}.${name}`, title: String(title), type, help, note, value: type === "secret" ? Boolean(value) : value, ...facts, ...(["text", "list"].includes(type) ? {} : { change: reach(change) }) };
}

/** The options that the plugins add to a section, to an `agent` of the section of the agents, or to the one of a `plugin`, a group for each path. What is wrong with one is said in its place. */
const added = (guri, who, section, { agent, plugin: only } = {}) => Promise.all([...guri.paths.values()].filter(({ settings, by, plugin }) => settings === section && (!only || plugin === only) && guri.can(who, by)).map(async ({ path, plugin, by }) => {
  const prefix = agent ? `agent.${agent}.${plugin}` : plugin;
  let title = only ? undefined : plugin; // its section has the name already
  try {
    if (!only) title = guri.plugins.about(plugin).title;
    const given = await Promise.race([guri.call(path, { agent }, who), Bun.sleep(PLUGIN_MS).then(() => { throw new Error("it did not answer"); })]);
    return { by, title: given.title === undefined ? title : String(given.title), options: given.options.map((option) => checked(guri, who, prefix, option)) };
  } catch (error) { return { by, title, options: [{ name: `${prefix}.wrong`, type: "text", title: agent ? `The options of ${title} cannot be shown` : "Its options cannot be shown", value: error.message }] }; }
}));

/** @returns {Promise<{ sections: Section[] }>} what a person can see and change, in order */
async function settingsFor(guri, who, wanted) {
  const views = await pluginViews(guri, who, wanted);
  const mine = SECTIONS.filter(({ name, by = "guest" }) => guri.can(who, by) && (!wanted || name === wanted));
  const sections = await Promise.all(mine.map(async ({ by: _, last = () => [], ...section }) => {
    const groups = [...await section.groups(guri, who, section.name === wanted, views), ...await added(guri, who, section.name), ...last(guri, who)];
    const help = [section.help, ...groups.map((one) => one.help)].filter(Boolean).join(" · "); // a group can add to the line under the title
    return { ...section, help, groups: withOptions(guri, who, groups) };
  }));
  return { sections: [...sections.filter(({ groups }) => groups.length), ...views.filter(({ name }) => !wanted || name === wanted)] };
}

function passOf(guri, who) {
  if (!guri.sealed) throw new Fatal("the messages are not encrypted", 409);
  return openOf(guri, who);
}

/** The key that the password of who asks gives, which opens their pair. Their screen asks for the password if its session began without it. */
function openOf(guri, who) {
  guri.sessions.needOpen(who);
  if (!guri.unlocked.has(who.person)) throw new Fatal("log in with your password first", 401);
  return guri.unlocked.get(who.person).key;
}

/** The paths of the settings, which createPaths() adds to the others. None of them is for a bot. */
export const settingsPaths = (guri) => ({
  ...arrangingPaths(guri),
  "GET /settings": {
    by: "guest", slash: "settings", params: ["section?"], help: "your settings, and the ones of guri: profile, accounts, notifications, shortcuts, machines, agents, people, plugins, advanced, encryption, and plugins/ with the name of one",
    /** As a message it comes from where there is no screen for them, like another service. */
    run: ({ section }, who) => who.work ? "The settings do not open from here. Open them on a screen of guri" : settingsFor(guri, who, section),
  },
  "PATCH /config": {
    by: "admin", params: Object.keys(DEFAULTS).map((name) => `${name}?`), help: "change what every channel has if it does not say another thing in config.json",
    run(values, who) {
      // An admin writes what the agents of the owner are told, so with this too they would run commands in the computer of the gateway.
      if (values.host !== undefined && !guri.can(who, "owner")) throw new Fatal("only the owner can choose where the agents run", 403);
      return setDefaults(guri, values);
    },
  },
  "PUT /keys": {
    by: "guest", params: ["name?", "keys?"], help: "change a shortcut of yours by its name, or the main key with main, which is ctrl, cmd or option. keys is like main+k or alt+up, and without it that one is the usual one again. Without a name all of them are",
    run: ({ name, keys }, { person }) => setKeys(guri, person, name, keys === undefined ? keys : String(keys)),
  },
  "config/save": { by: "plugin", params: ["name?", "values"], help: "change what config.json has for a plugin, in `plugins`. An empty value is taken away", run: ({ name, values }, { plugin = name }) => setOwn(guri, plugin, values) },
  "PUT /plugins/:name": {
    by: "admin", params: ["name", "on"], help: "turn a plugin on or off. What config.json has for it stays, and most of them change when the gateway opens again",
    run: ({ name, on }) => setPlugin(guri, name, on),
  },
  "PUT /drafts/:name": {
    by: "owner", params: ["name", "version"], help: "say yes to a plugin that waits in the folder drafts, with the version that GET /settings gave, so its code runs. It never does without this",
    run: ({ name, version }) => useDraft(guri, name, version),
  },
  "DELETE /plugins/:name": {
    by: "owner", params: ["name"], help: "stop using a plugin of the folder of the data. It goes back to the folder drafts",
    run: ({ name }) => takeAway(guri, name),
  },
  "POST /links": {
    by: "member", params: ["bridge", "channel"], help: "write to the bots from another service: get the code to send from there, and what you write there goes to that channel",
    run({ bridge, channel }, { person }) {
      const { code, text } = guri.bridges.start(String(bridge), person, guri.enter(channel, person));
      return { code, text, copy: code };
    },
  },
  "POST /encryption": {
    by: "owner", params: ["password"], help: "get the recovery code that encrypting the messages asks for: it starts when you write it again",
    async run({ password }, who) {
      if (guri.sealed) throw new Fatal("the messages are encrypted already", 409);
      await guri.sessions.verify(who.person, password, who);
      guri.sealing = newCode();
      guri.onSettings();
      return { text: `Write this code down outside this computer, and then write it again in Encrypt now: ${guri.sealing}`, copy: guri.sealing };
    },
  },
  "PUT /encryption": {
    by: "owner", params: ["code"], help: "encrypt the messages, with the recovery code that you got written again. A copy of the database stays next to it, in clear",
    async run({ code }, who) {
      const { person } = who;
      const digits = (written) => String(written).replace(/[^0-9a-f]/gi, "").toLowerCase();
      if (!guri.sealing || digits(code) !== digits(guri.sealing)) throw new Fatal("that is not the code that you got. Get it again, and write it down", 400);
      const [key, copy] = [newKey(), join(guri.dir, COPY)];
      openOf(guri, who); // or the code would be of nobody
      convert(guri, key, copy, () => {
        for (const [name, { key: pass }] of guri.unlocked) guri.locks.unlock(name, pass);
        guri.locks.code(person, { code: guri.sealing });
      });
      const kept = await guri.keepKey(key); // after: if it fails in between, the code of the owner opens the copy of the key that their row has
      guri.sealing = undefined;
      guri.onSettings();
      const where = kept ? "Its key is in the keychain of this computer" : `This computer has no keychain: before the gateway opens again, put this key in GURI_KEY, in its environment, or it will not open: ${key.toString("base64")}`;
      return { text: `The messages are encrypted. The copy from before is in clear, in ${copy}: take it somewhere safe, or delete it. ${where}`, copy: kept ? undefined : key.toString("base64") };
    },
  },
  "DELETE /encryption": {
    by: "owner", params: ["password"], help: "leave the messages in clear again. Nothing is lost, and nothing changes while a channel is closed",
    async run({ password }, who) {
      if (!guri.sealed) throw new Fatal("the messages are not encrypted", 409);
      await guri.sessions.verify(who.person, password, who);
      revert(guri);
      const dropped = await guri.dropKey();
      guri.onSettings();
      guri.onChange();
      const left = dropped ? "Their key is not in the keychain anymore. If it is also in GURI_KEY" : `Their key could not be taken out of the keychain. If it is there, as "messages of ${guri.dir}", or in GURI_KEY`;
      const copy = join(guri.dir, COPY);
      return { text: `The messages are in clear again. ${left}, take it out before the gateway opens again, or it will not open.${existsSync(copy) ? ` The copy from when you encrypted them is still in ${copy}: take it away before you encrypt them again` : ""}` };
    },
  },
  "POST /code": {
    by: "guest", params: ["password", "giveUp?", "renew?"], help: "get a new recovery code, which opens what you hold if you forget your password. The one before stops working, and with giveUp what only that one opens is lost. With renew each channel that you hold gets a new key too",
    async run({ password, giveUp, renew }, who) {
      if (!guri.sealed) throw new Fatal("the messages are not encrypted", 409);
      await guri.sessions.verify(who.person, password, who); // or whoever finds a session open could change the code
      const code = renew === true ? guri.locks.fresh(who.person, passOf(guri, who)) : guri.locks.code(who.person, { giveUp: giveUp === true });
      return { text: `Keep this code outside this computer. It is not shown again: ${code}`, copy: code };
    },
  },
  "PUT /code": {
    by: "guest", params: ["code"], help: "bring back, with your recovery code, what you held before an invitation gave you another password",
    run({ code }, who) {
      guri.locks.recover(who.person, String(code), passOf(guri, who));
      guri.chats.load();
      guri.onChange();
      return { text: "What you held is open again." };
    },
  },
  "DELETE /links/:bridge": { by: "guest", params: ["bridge"], help: "end your link with another service", run: ({ bridge }, who) => ({ text: guri.bridges.unlink(bridge, who) }) },
});
