/**
 * The settings: what each person can see and change of guri, as plain data that any screen draws its own way. GET /settings gives it, and
 * a screen never knows what an option is for: it shows it by its type, and changes it by asking for the path that it says.
 *
 * Who can do each thing is decided by that path, like for everybody else. Here an option is only left out when who asks could not use it.
 *
 * To add options of the core, add them to one of the SECTIONS, or a section with a function. A section without options is not there. A plugin adds
 * its own with a path that has `settings`, as Path in guri.js says.
 */
import { DEFAULTS, keysOf, pluginsOf, setDefaults, setKeys, setOwn, setPlugin, waitingOf } from "./config.js";
import { KEYS, textOf } from "./keys.js";
import { MIN_PASSWORD } from "./sessions.js";
import { seenBy } from "./rows.js";

const PLUGIN_MS = 3_000; // what a plugin can take to say its options

/**
 * What a change asks for: `path` with `input`, plus what the person wrote or chose in the name `field`, or in the ones of the `fields` of the option.
 * What it answers can have a `text` to show and a `copy` to copy. An invitation or a code is not said again, so the text stays until the person closes it.
 * @typedef {{ path: string, input?: Record<string, any>, field?: string }} Change
 */
/** @typedef {{ value: any, title: string, color?: string }} Choice */
/** @typedef {{ name: string, title: string, type: "write" | "secret" | "choice", help?: string, value?: any, choices?: Choice[], optional?: boolean, again?: boolean }} Field with `again` it is written twice */
/**
 * `name` never changes and no other option has it. `note` is something to know now, like what waits for the gateway to open again.
 *   - text: the `value` is only to read.
 *   - write: a text, of a "line" or "long", or a "number" from `min` to `max`, as `kind` says.
 *   - choice: one of the `choices`. With `other`, also anything that is written, and it says what.
 *   - switch: true or false. `confirm` is what to ask before the change that it can have now. With `now`, the `value` is only what it will be, and this is what it still is.
 *   - secret: the `value` only says whether there is one. The `fields` are what to write, `command` what to run before to get it, and `remove` how to take it away.
 *   - keys: a combination, like main+k or alt+up, which is pressed. `main` is the main key that the person has, and an empty one goes back to the usual one.
 *   - action: `label` is what its button says. It asks for its `fields` first, then for what `confirm` says, and `danger` is for what takes something away.
 *   - list: `items`, each one with its own `options`, and `at`, when it was used, in milliseconds.
 * @typedef {object} Option
 * @property {string} name
 * @property {string} title
 * @property {"text" | "write" | "choice" | "switch" | "secret" | "keys" | "action" | "list"} type
 * @property {string} [help]
 * @property {string} [note]
 * @property {any} [value]
 * @property {boolean} [now]
 * @property {Change} [change]
 * @property {"line" | "long" | "number"} [kind]
 * @property {number} [min]
 * @property {number} [max]
 * @property {Choice[]} [choices]
 * @property {string} [other]
 * @property {Field[]} [fields]
 * @property {string} [label]
 * @property {string} [confirm]
 * @property {boolean} [danger]
 * @property {string} [command]
 * @property {{ label: string, confirm?: string, change: Change }} [remove]
 * @property {{ name: string, title: string, help?: string, color?: string, at?: number, options: Option[] }[]} [items]
 */
/** @typedef {{ title?: string, options: Option[] }} Group */
/** @typedef {{ name: string, title: string, help: string, part: string, groups: Group[] }} Section `part` is the title that it shares with the ones next to it */

/** The facts of each type, so what a plugin says cannot bring anything else to a screen. */
const FACTS = { text: [], write: ["kind", "min", "max"], choice: ["choices", "other"], switch: ["confirm", "now"], secret: ["fields", "command", "remove"], keys: [], action: ["label", "fields", "confirm", "danger"], list: ["items"] };

const COLORS = { Teal: "#0b7285", Green: "#2b7a3d", Violet: "#6a3fd8", Orange: "#b8502f", Brown: "#8a5a00" };

/** The choices, with the one that it has now even if nobody offers it. */
const withNow = (choices, value, title = value) => value == null || choices.some((one) => one.value === value) ? choices : [...choices, { value, title }];

function profile(guri, { person, screen }) {
  const { color, profile: about } = guri.agent(person);
  const agent = (field) => ({ path: "PATCH /agents/:name", input: { name: person }, field });
  const sessions = guri.sessions.list(person).toSorted((a, b) => (b.id === screen?.id) - (a.id === screen?.id) || b.used - a.used);
  const others = sessions.filter(({ id }) => id !== screen?.id).length;
  const closing = (id) => ({ path: "DELETE /sessions/:id", input: { id: String(id) } });
  const colors = withNow(Object.entries(COLORS).map(([title, value]) => ({ value, title })), color).map((one) => ({ ...one, color: one.value }));
  return [
    { options: [
      { name: "profile.name", type: "text", title: "Name", help: "It cannot be changed yet", value: `@${person}` },
      { name: "profile.color", type: "choice", title: "Color", help: "Of your name", value: color, choices: colors, other: "a color in English, or like #ff8800", change: agent("color") },
      { name: "profile.about", type: "write", kind: "long", title: "About you", help: "The agents read it to know who they talk to", value: about ?? "", change: agent("profile") },
    ] },
    { title: "Security", options: [
      {
        name: "security.password", type: "secret", title: "Password", help: "To log in. A new one closes your other sessions, and takes away the accounts of other services that you log in with: link them again after", value: true, change: { path: "PUT /agents/:name/password", input: { name: person } },
        fields: [{ name: "old", title: "The password that you have", type: "secret" }, { name: "password", title: "The new password", help: `${MIN_PASSWORD} characters or more`, type: "secret", again: true }],
      },
      {
        name: "security.sessions", type: "list", title: "Where you are logged in", items: sessions.map(({ id, device, used }) => ({
          name: String(id), title: device || "a script", help: id === screen?.id ? "this one" : "", at: used,
          options: [{ name: `session.${id}.close`, type: "action", title: "Log out there", help: "It has to log in again to go on", label: "Log out", danger: true, confirm: `${id === screen?.id ? "This screen closes. " : ""}Log out ${device || "that session"}?`, change: closing(id) }],
        })),
      },
      ...(others ? [{ name: "security.others", type: "action", title: "Log out everywhere else", help: others === 1 ? "1 other session is open" : `${others} other sessions are open`, label: "Log out", danger: true, confirm: "Close all your other sessions?", change: closing("others") }] : []),
      ...(screen ? [{ name: "security.logout", type: "action", title: "Log out", help: "This screen closes", label: "Log out", danger: true, confirm: "Log out here?", change: closing("current") }] : []),
    ] },
  ];
}

function accounts(guri, { person }) {
  const mine = guri.accountsFor(person);
  const models = [...new Set(mine.map(({ model }) => model))].map((model) => ({ ...mine.find((one) => one.model === model), bots: mine.filter((one) => one.model === model).map(({ bot }) => `@${bot}`) }));
  const { channel } = seenBy(guri, person).rows;
  const first = channel.find(({ name }) => name === `@${guri.setting("bots", "/").find((bot) => guri.agent(bot))}`) ?? channel[0];
  const links = guri.bridges.read().links.filter((link) => link.person === person);
  return [
    { title: models.length ? "Of the agents" : undefined, options: models.map(({ model, title, command, connected, bots }) => ({
      name: `account.${model}`, type: "secret", title, value: connected, command, change: { path: "PUT /agents/:name/accounts/:model", input: { name: person, model } },
      help: `${bots.join(" and ")} ${bots.length > 1 ? "answer" : "answers"} you with your own account. It is saved encrypted, and only used for you`,
      fields: [{ name: "secret", title: "The token", help: "What the command gives you", type: "secret" }],
      remove: connected ? { label: "Disconnect", confirm: `${bots.join(" and ")} will not answer you until you connect it again`, change: { path: "DELETE /agents/:name/accounts/:model", input: { name: person, model } } } : undefined,
    })) },
    ...guri.logins.ways().map(({ name, title }) => {
      const mine = guri.logins.of(person, name);
      return { title, options: [
        ...(mine ? [{ name: `login.${name}.who`, type: "text", title: "Linked", help: "Whoever has that account can log in as you", value: mine.name }] : []),
        {
          name: `login.${name}.link`, type: "action", title: mine ? "Link another one" : `Log in with ${title}`, help: `Write your password, and then choose your account of ${title} in the browser. From then on you can log in with it, and your password works as always${mine ? ". The one before cannot anymore, and your other sessions are closed" : ""}`, label: "Link",
          fields: [{ name: "password", title: "Your password", help: "To be sure that it is you", type: "secret" }], change: { path: `POST /logins/${name}` },
        },
        ...(mine ? [{ name: `login.${name}.end`, type: "action", title: `Stop logging in with ${title}`, help: "Your password works as always", label: "Unlink", danger: true, confirm: "That account cannot log in as you anymore, and your other sessions are closed", change: { path: "DELETE /logins/:way", input: { way: name } } }] : []),
      ] };
    }),
    ...guri.bridges.names().map((bridge) => {
      const { title } = guri.plugins.about(guri.paths.get(`bridge/${bridge}/open`).plugin);
      const linked = links.filter((link) => link.bridge === bridge);
      return { title, options: [
        ...(linked.length ? [{ name: `link.${bridge}.who`, type: "text", title: "Linked", help: "What arrives from there is written as you", value: linked.map((link) => `${link.name || link.from} writes in ${guri.bridges.nameOf(link)}`).join(", ") }] : []),
        {
          name: `link.${bridge}.start`, type: "action", title: linked.length ? "Link another one" : `Write from ${title}`, help: "You get a code to send from there, only once. Whoever sends it writes as you", label: "Get a code",
          fields: [{ name: "channel", title: "Where what you write there goes", type: "choice", value: first?.id, choices: channel.map(({ id, name }) => ({ value: id, title: name })) }],
          change: { path: "POST /links", input: { bridge } },
        },
        ...(linked.length ? [{ name: `link.${bridge}.end`, type: "action", title: `End the link with ${title}`, help: "What arrives from there is ignored", label: "Unlink", danger: true, confirm: `Nothing that you write from ${title} will arrive anymore`, change: { path: "DELETE /links/:bridge", input: { bridge } } }] : []),
      ] };
    }),
  ];
}

function notifications(guri, { person }) {
  const away = guri.attention.away.of(person) ?? "";
  const ways = guri.bridges.waysOf(person).map(({ bridge }) => bridge);
  const about = { name: "notifications.away", title: "If I do not see it, tell me" };
  if (!ways.length && !away) return [{ options: [{ ...about, type: "text", help: "To choose a service, link it in Accounts and write something from there", value: "Nowhere" }] }];
  const choices = ["", ...ways].map((bridge) => ({ value: bridge, title: bridge ? `In ${guri.plugins.about(guri.paths.get(`bridge/${bridge}/send`).plugin).title}` : "Nowhere" }));
  return [{ options: [{
    ...about, type: "choice", help: "At once if no screen of yours is open, and after a minute if one is. It only says who wrote and where", value: away,
    choices: withNow(choices, away, `In ${away}, which is not there now`), change: { path: "PUT /agents/:name/away", input: { name: person }, field: "bridge" },
  }] }];
}

function shortcuts(guri, { person }) {
  const mine = keysOf(guri.config, person);
  const change = (name) => ({ path: "PUT /keys", input: { name }, field: "keys" });
  const mains = { "": "The usual one", ctrl: "Ctrl", cmd: "Cmd", option: "Option, or Alt" };
  return [
    { options: [{ name: "keys.main", type: "choice", title: "Main key", help: "The one that goes with a letter in most shortcuts. The usual one is Cmd on a Mac and Ctrl in the rest. Cmd does not arrive to a terminal, so there it is Ctrl. With Option, many terminals of a Mac write a symbol until Option is set as Meta", value: mine.main ?? "", choices: Object.entries(mains).map(([value, title]) => ({ value, title })), change: change("main") }] },
    ...Object.entries(KEYS).map(([title, all]) => ({ title, options: all.filter(({ name }) => name).map(({ name, does, keys, terminal, fixed }) => ({ name: `keys.${name}`, type: "keys", title: does[0].toUpperCase() + does.slice(1), help: fixed ? `In the browser it is always ${textOf(keys.replace("main", "ctrl"))}` : terminal ? "Only in the terminal" : undefined, value: terminal && mine.main !== "option" ? (mine[name] ?? keys).replace("main", "ctrl") : mine[name] ?? keys, change: change(name) })) })),
    { options: Object.keys(mine).length ? [{ name: "keys.usual", type: "action", title: "Go back to the usual ones", label: "Go back", danger: true, confirm: "All your shortcuts are the usual ones again", change: { path: "PUT /keys" } }] : [] },
  ];
}

async function agents(guri, who) {
  const models = guri.models.map(({ name }) => ({ value: name, title: name }));
  return [{ options: [{
    name: "agents", type: "list", title: "Agents", items: await Promise.all(guri.agents().filter(({ model }) => model).map(async ({ name, model, color, profile: about }) => {
      const change = (field) => ({ path: "PATCH /agents/:name", input: { name }, field });
      return { name, title: `@${name}`, help: model, color: color ?? undefined, options: [
        { name: `agent.${name}.model`, type: "choice", title: "Model", help: "The one that answers, for everybody", value: model, choices: withNow(models, model, `${model}, which is not there now`), change: change("model") },
        { name: `agent.${name}.color`, type: "text", title: "Color", help: "Each agent chooses its own: ask it for another one", value: color ?? "the usual one" },
        { name: `agent.${name}.profile`, type: "write", kind: "long", title: "Profile", help: "Its personality, what it is for and how it works", value: about ?? "", change: change("profile") },
        ...(await added(guri, who, "agent", name)).flatMap(({ options }) => options),
      ] };
    })),
  }] }];
}

function people(guri) {
  const owner = guri.owner();
  const risk = "Whoever can write to an agent can make it run commands on the computer of the gateway as you. Invite only who could use it";
  const inviting = { path: "POST /invites" };
  return [
    { options: [{ name: "people.invite", type: "action", title: "Invite somebody", help: "A link that works once, for a day. Who opens it chooses their password", label: "Invite", confirm: risk, fields: [{ name: "name", title: "Their name", help: "Without one, they choose it", type: "write", optional: true }], change: inviting }] },
    { options: [{
      name: "people", type: "list", title: "People", items: guri.agents().filter(({ model }) => !model).map(({ name, password, color }) => ({
        name, title: `@${name}`, help: name === owner ? "the owner" : password ? "can log in" : "cannot log in", color: color ?? undefined, options: name === owner ? [{ name: `person.${name}`, type: "text", title: "Owner", help: "Who opened this guri for the first time. They cannot lose their access", value: `@${name}` }] : [
          { name: `person.${name}.invite`, type: "action", title: password ? "Give a new password" : "Invite again", help: password ? "For who lost theirs. With it they lose the accounts that they connected" : "What they wrote is still there", label: "Get a link", confirm: risk, change: { ...inviting, input: { name } } },
          ...(password ? [{ name: `person.${name}.remove`, type: "action", title: "Remove", help: "They cannot log in anymore. What they wrote stays", label: "Remove", danger: true, confirm: `@${name} loses their access now: their screens close, and what they write from other services does not arrive. Only another invitation gives it back`, change: { path: "DELETE /agents/:name/password", input: { name } } }] : []),
        ],
      })),
    }] },
  ];
}

function plugins(guri) {
  return [{ options: pluginsOf(guri).map((plugin) => {
    const { name, title, help, on, missing, whens, loses } = plugin;
    const needs = !on && missing.length ? `It needs ${missing.join(", ")} in "${whens[0]}" of config.json first` : undefined;
    return { name: `plugin.${name}`, type: "switch", title, help, value: on, now: plugin.running === on ? undefined : plugin.running, note: waitingOf(plugin) ?? needs, confirm: on && loses.length ? loses.join(" ") : undefined, change: { path: "PUT /plugins/:name", input: { name }, field: "on" } };
  }) }];
}

function advanced(guri) {
  const own = (name) => Object.entries(guri.config.channels).filter(([path, settings]) => path !== "/" && settings?.[name] !== undefined).length;
  return [{ options: Object.entries(DEFAULTS).map(([name, { title, help, choices, min, max }]) => {
    const count = own(name);
    const value = guri.setting(name, "/");
    const facts = choices ? { type: "choice", choices: withNow(choices.map((one) => ({ value: one, title: one })), value) } : { type: "write", kind: "number", min, max };
    return { name: `default.${name}`, title, help, value, note: count ? `${count === 1 ? "1 channel has its own" : `${count} channels have their own`} in config.json, which stays` : undefined, ...facts, change: { path: "PATCH /config", field: name } };
  }) }];
}

const SECTIONS = [
  { name: "profile", title: "Profile", help: "How others see you here", part: "You", groups: profile },
  { name: "accounts", title: "Accounts", help: "What you connect to guri. Nobody else sees it", part: "You", groups: accounts },
  { name: "notifications", title: "Notifications", help: "What each channel notifies you of is in the options of that channel", part: "You", groups: notifications },
  { name: "shortcuts", title: "Shortcuts", help: "The keys that do something, the same in all your screens", part: "You", groups: shortcuts },
  { name: "agents", title: "Agents", help: "Who answers, and how", part: "This guri", groups: agents },
  { name: "people", title: "People", help: "Who can log in", part: "This guri", owner: true, groups: people },
  { name: "plugins", title: "Plugins", help: "What guri has besides its core", part: "This guri", owner: true, groups: plugins },
  { name: "advanced", title: "Advanced", help: "What each channel has, if it does not say another thing", part: "This guri", owner: true, groups: advanced },
];

/**
 * An option of a plugin with only what a screen knows, and which who asks can use.
 * @param {string} plugin its name goes before the one of the option, so two plugins can have the same
 */
function checked(guri, { person }, plugin, option) {
  const reach = (change) => {
    const { path, input = {}, field } = change ?? {};
    if (!path?.includes(" ") || !guri.can(person, guri.paths.get(path)?.by)) throw new Error(`${option.name}: ${path ? `you cannot reach ${path}` : "it has no path"}`);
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

/** The options that the plugins add to a section, or to an agent of the section of the agents, a group for each path. What is wrong with one is said in its place. */
const added = (guri, who, section, agent) => Promise.all([...guri.paths.values()].filter(({ settings, by }) => settings === section && guri.can(who.person, by)).map(async ({ path, plugin }) => {
  const prefix = agent ? `agent.${agent}.${plugin}` : plugin;
  let title = plugin;
  try {
    title = guri.plugins.about(plugin).title;
    const given = await Promise.race([guri.call(path, { agent }, who), Bun.sleep(PLUGIN_MS).then(() => { throw new Error("it did not answer"); })]);
    return { title: String(given.title ?? title), options: given.options.map((option) => checked(guri, who, prefix, option)) };
  } catch (error) { return { title, options: [{ name: `${prefix}.wrong`, type: "text", title: agent ? `The options of ${title} cannot be shown` : "Its options cannot be shown", value: error.message }] }; }
}));

/** @returns {Promise<{ sections: Section[] }>} what a person can see and change, in order */
async function settingsFor(guri, who, wanted) {
  const isOwner = who.person === guri.owner();
  const mine = SECTIONS.filter(({ name, owner }) => (isOwner || !owner) && (!wanted || name === wanted));
  const sections = await Promise.all(mine.map(async ({ owner: _, ...section }) => {
    const groups = [...await section.groups(guri, who), ...await added(guri, who, section.name)];
    return { ...section, groups: groups.filter(({ options }) => options.length) };
  }));
  return { sections: sections.filter(({ groups }) => groups.length) };
}

/** The paths of the settings, which createPaths() adds to the others. None of them is for a bot. */
export const settingsPaths = (guri) => ({
  "GET /settings": {
    by: "person", slash: "settings", params: ["section?"], help: "your settings, and the ones of guri: profile, accounts, notifications, shortcuts, agents, people, plugins and advanced",
    /** As a message it comes from where there is no screen for them, like another service. */
    run: ({ section }, who) => who.work ? "The settings do not open from here. Open them on a screen of guri" : settingsFor(guri, who, section),
  },
  "PATCH /config": {
    by: "owner", params: Object.keys(DEFAULTS).map((name) => `${name}?`), help: "change what every channel has if it does not say another thing in config.json",
    run: (values) => ({ text: setDefaults(guri, values) }),
  },
  "PUT /keys": {
    by: "person", params: ["name?", "keys?"], help: "change a shortcut of yours by its name, or the main key with main, which is ctrl, cmd or option. keys is like main+k or alt+up, and without it that one is the usual one again. Without a name all of them are",
    run: ({ name, keys }, { person }) => ({ text: setKeys(guri, person, name, keys === undefined ? keys : String(keys)) }),
  },
  "config/save": { params: ["name", "values"], help: "change what config.json has for a plugin under that name, for a path of the plugin that already knows who asks. An empty value is taken away", run: ({ name, values }) => setOwn(guri, name, values) },
  "PUT /plugins/:name": {
    by: "owner", params: ["name", "on"], help: "turn a plugin on or off. What config.json has for it stays, and most of them change when the gateway opens again",
    run: ({ name, on }) => ({ text: setPlugin(guri, name, on) }),
  },
  "POST /links": {
    by: "person", params: ["bridge", "channel"], help: "write to the bots from another service: get the code to send from there, and what you write there goes to that channel",
    run({ bridge, channel }, { person }) {
      const { code, text } = guri.bridges.start(String(bridge), person, guri.enter(channel, person));
      return { code, text, copy: code };
    },
  },
  "DELETE /links/:bridge": { by: "person", params: ["bridge"], help: "end your link with another service", run: ({ bridge }, who) => ({ text: guri.bridges.unlink(bridge, who) }) },
});
