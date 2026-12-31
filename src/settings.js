/**
 * The settings: what each person can see and change of guri, as plain data that any screen draws its own way. GET /settings gives it, and
 * a screen never knows what an option is for: it shows it by its type, and changes it by asking for the path that it says.
 *
 * Who can do each thing is decided by that path, like for everybody else. Here an option is only left out when who asks could not use it.
 *
 * To add options of the core, add them to one of the SECTIONS, or a section with a function. A section without options is not there. A plugin adds
 * its own with a path that has `settings`, as Path in types.js says, and each one that is on has a section for them.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { arranged, sidePartsOf, spotOf } from "./arrangement.js";
import { arrangingPaths } from "./arranging.js";
import { DEFAULTS, OF_AGENTS, isOff, keysOf, pluginsOf, colorsOf, setAgent, setColors, setDefaults, setKeys, setName, setOwn, setPlugin, setUrl, sidebarsOf, waitingOf } from "./config.js";
import { Fatal } from "./db.js";
import { foldersOf, refuseDraft, takeAway, useFolder } from "./drafts.js";
import { errorsSection } from "./errors.js";
import { KEYS, textOf } from "./keys.js";
import { convert, revert } from "./locks.js";
import { nameOf } from "./named.js";
import { overview } from "./overview.js";
import { PARTS, PRESETS, isPalette } from "./palette.js";
import { declaredGroups, missingKeys, pluginSettingsPaths } from "./plugin-settings.js";
import { accepted } from "./refusing.js";
import { resetOption } from "./reset.js";
import { restartOption } from "./restart.js";
import { newCode, newKey } from "./sealed.js";
import { MIN_PASSWORD } from "./sessions.js";
import { allows } from "./roles.js";
import { placeTitle, seenBy } from "./rows.js";
import { action, change, choice, color, colorChoices, colorHelp, ending, list, MINE, option, ownNote, palette, secret, text, withNow, write } from "./setting.js";
import { memberSections, team } from "./team.js";
import { REFUSES } from "./thread.js";
import { shownName, userName } from "./who.js";

const PLUGIN_MS = 3_000; // what a plugin can take to say its options
const COPY = "chat.before.db"; // the database as it was before it was encrypted, in the folder of the data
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
 *   - palette: the three colors of the screens of who asks, as palette.js takes them. Each of its `choices` has the three, which is shown with a picture of what comes out of it. The ones in `own` are chosen one by one, and each one says its `name` there.
 *   - switch: true or false. `confirm` is what to ask before the change that it can have now. With `now`, the `value` is only what it will be, and this is what it still is. With `to`, the name of a section, there is a way to it beside the switch.
 *   - picture: the one of `who`, and its `value` only says whether there is one. The `change` takes the bytes of an image in base64, and without it the picture is only seen.
 *   - secret: the `value` only says whether there is one. The `fields` are what to write, `command` what to run before to get it, and `remove` how to take it away.
 *   - keys: a combination, like main+k or alt+up, which is pressed. `main` is the main key that the person has, and an empty one goes back to the usual one. A `pair` is another option of keys in the same row.
 *   - action: `label` is what its button says. It asks for its `fields` first, then for what `confirm` says, and `danger` is for what takes something away. With `copy`, the command that its help has, it also has a button that copies it. With `here`, the name of a program of guri that does the same by itself, the window has a switch for it, if its computer has that program. With `remove` it has another button, for the other answer.
 *   - map: a picture of the computers: `middle`, the one of the gateway, and `around`, the others. Each box has a `name`, a `title`, its `state`, whether it is `off`, its `load`, parts of a whole with what each one is, and `agents`, each with a `title` and its `load`.
 *     A click opens a box, which then also says `about` it and the `help` of each agent, shows the ones that are `asleep`, and has its `options`.
 *   - list: `items`, each one with its own `options`, and `at`, when it was used, in milliseconds. One with `to`, the name of a section, has none and goes there.
 * @typedef {object} Option
 * @property {string} name
 * @property {string} title
 * @property {"text" | "write" | "choice" | "color" | "palette" | "switch" | "secret" | "keys" | "action" | "list" | "picture"} type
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
 * @property {{ name: string, title: string, help?: string, color?: string, at?: number, to?: string, options: Option[] }[]} [items]
 */
/** @typedef {{ title?: string, options: Option[] }} Group */
/** @typedef {{ name: string, title: string, help: string, part?: string, under?: string, icon?: string, groups: Group[] }} Section `part` is the title that it shares in the menu with the ones next to it, and one without it is not there. An option of the one that it is `under` goes to it, and then the way back is that one */

/** The facts of each type, so what a plugin says cannot bring anything else to a screen. */
const FACTS = { text: [], write: ["kind", "min", "max"], choice: ["choices"], color: ["choices", "who"], switch: ["confirm", "now", "opens"], secret: ["fields", "command", "remove"], keys: [], action: ["label", "fields", "confirm", "folder", "danger", "copy", "here"], list: ["items"] };

function profile(guri, { person }) {
  const { fullname, color: value, picture, profile: about } = guri.agent(person);
  const mine = (field) => change("PATCH /agents/:name", { name: person }, field);
  const choices = withNow(colorChoices, value).map((one) => ({ ...one, color: one.value }));
  return [
    { options: [
      action("profile.name", "User name", `You are ${userName(person)}, which is what others write to mention you`, { label: "Change", fields: [{ name: "name", title: "Your new user name", help: "Lowercase letters, numbers, - and _", type: "write" }], confirm: "What you wrote, your mentions and your settings go with you. Who takes the name that you leave gets nothing of yours. guri opens again to do it, which takes a moment", change: change("PUT /username") }),
      write("profile.fullname", "Full name", "What others see as your name. Without one they see your user name", { kind: "line", value: fullname ?? "", change: mine("fullname") }),
      color("profile.color", "Color", colorHelp(Boolean(picture)), { value, choices, who: person, change: mine("color") }),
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

async function accounts(guri, who) {
  const { person } = who;
  const mine = Object.entries(Object.groupBy(guri.accountsFor(person), ({ model }) => model));
  const { channel } = seenBy(guri, person).rows;
  const first = channel.find(({ name }) => name === `@${guri.setting("bots", "/").find((bot) => guri.agent(bot))}`) ?? channel[0];
  const links = guri.bridges.read().links.filter((link) => link.person === person);
  return [
    { title: mine.length ? "Of the agents" : undefined, options: mine.map(([model, all]) => {
      const [{ title, command, connected }] = all;
      const bots = all.map(({ bot }) => shownName(guri, bot)).join(" and ");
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
    ...await Promise.all(guri.bridges.names().map(async (bridge) => {
      const { plugin } = guri.paths.get(`bridge/${bridge}/open`);
      const { title } = guri.plugins.about(plugin);
      const linked = links.filter((link) => link.bridge === bridge);
      return { title, options: [
        linked.length && text(`link.${bridge}.who`, "Linked", "What arrives from there is written as you", { value: linked.map((link) => `${link.name || link.from} writes in ${guri.bridges.nameOf(link)}`).join(", ") }),
        ...(linked.length ? await added(guri, who, "bridge", { plugin }) : []).flatMap(({ options }) => options),
        action(`link.${bridge}.start`, linked.length ? "Link another one" : `Write from ${title}`, "You get a code to send from there, only once. Whoever sends it writes as you", {
          label: "Get a code", change: change("POST /links", { bridge }),
          fields: [{ name: "channel", title: "Where what you write there goes", type: "choice", value: first?.id, choices: channel.map(({ id, path }) => ({ value: id, title: placeTitle(guri, path, person) })) }],
        }),
        linked.length && ending(`link.${bridge}.end`, `End the link with ${title}`, "What arrives from there is ignored", "Unlink", `Nothing that you write from ${title} will arrive anymore`, change("DELETE /links/:bridge", { bridge })),
      ] };
    })),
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
  return [{ options: [choice(name, title, "Besides the browsers where you turned it on. At once if no screen of yours is open, and after a minute if one is. It only says who wrote and where", {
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

function colors(guri, { person }) {
  const value = colorsOf(guri.config, person) ?? PRESETS[0].colors;
  return [
    { options: [palette("colors", "Colors", undefined, {
      value, change: change("PUT /colors"),
      choices: PRESETS.map(({ title, colors }) => ({ title, value: colors })),
      own: { title: "Your own", isChosen: !PRESETS.some(({ colors }) => isPalette(colors, value)), parts: PARTS },
    })] },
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

const switchOf = (guri, { name, title, help, on, running, loses }, facts) => option("switch")(`plugin.${name}`, title, help, { value: on, now: running === on ? undefined : running, confirm: !on ? undefined : isCopy(guri, name) ? keptText(guri, name) : loses.join(" ") || undefined, change: change("PUT /plugins/:name", { name }, "on"), ...facts });

/** The plugins with a place for the agents, to turn them on or off next to the map. One that asks for something first is only in the section of the plugins, which has the way to it. */
function hostSwitches(guri) {
  const places = new Set(guri.plugins.paths().filter(({ path }) => /^host\/[^/]+\/run$/.test(path)).map(({ plugin }) => plugin));
  const all = pluginsOf(guri).filter(({ name, on, missing, keys }) => places.has(name) && (on || !(missing.length || keys.length)));
  return [{ title: "Where the agents can run", options: all.map((plugin) => switchOf(guri, plugin, { name: `machines.plugin.${plugin.name}`, note: waitingOf(plugin) })) }];
}

async function plugins(guri, who, _isWanted, views) {
  const from = (parent, is, label, path, refuse) => foldersOf(guri, parent).map(({ name, folder, title, help, version, asks, problem, trying, why }) => {
    if (trying) return text(`${is}.${name}`, title, "guri is trying it. This can take a minute");
    const [remove, wrong, where] = [refuse?.(name), `It cannot be used: ${problem}`, `It is in ${folder}.`];
    if (!problem) return action(`${is}.${name}`, title, why ? `It was not used: ${why}` : help, { label, confirm: asks, folder: where, change: change(path, { name, version }), remove });
    return remove ? action(`${is}.${name}`, title, wrong, { ...remove, folder: where, danger: true }) : text(`${is}.${name}`, title, wrong, { value: folder });
  });
  const drafts = from(guri.plugins.drafts, "draft", "Use it", "PUT /drafts/:name", (name) => ({ label: "Refuse", confirm: REFUSES, change: change("DELETE /drafts/:name", { name }) }));
  const used = from(guri.plugins.used, "used", "Go back to it", "POST /plugins/:name/back");
  const left = Object.entries(guri.plugins.without).map(([name, why]) => ending(`left.${name}`, name, why, "Take it away", keptText(guri, name), change("DELETE /plugins/:name", { name })));
  const had = await Promise.all(pluginsOf(guri).map(async (plugin) => {
    const { name, on } = plugin;
    const missing = on ? [] : [...plugin.missing, ...await missingKeys(guri, name)];
    const to = views.find((view) => view.name === viewOf(name))?.name;
    const needs = missing.length ? `${guri.can(who, "owner") ? "It needs" : `Only @${guri.owner()} can set it up. It needs`} ${missing.join(", ")}` : undefined;
    return switchOf(guri, plugin, { to, opens: Boolean(needs && to), note: waitingOf(plugin) ?? needs ?? (guri.errors.broken.has(name) ? "It stopped. It runs again when the gateway opens again" : undefined) });
  }));
  return [{ title: "guri opened without these", options: left }, { title: "Waiting for your yes", options: drafts }, { title: left.length || drafts.length ? "The ones that guri has" : undefined, options: had }, { title: "Used before", options: used }];
}

/** Whether it is used in the place of one that comes with guri. */
const isCopy = ({ plugins }, name) => plugins.isOwn(name) && plugins.isIncluded(name);
const keptText = ({ plugins }, name) => `${plugins.isIncluded(name) ? `The ${name} that comes with guri is used again. This one` : "It"} is kept in Used before, in Plugins.`;

const viewOf = (plugin) => `plugins/${plugin}`;

/** What each plugin has for who asks, in a section of its own. The menu has the ones that are on with something to configure. One that is off can have what it needs to be turned on, and it is only opened from its switch. */
async function pluginViews(guri, who, wanted) {
  if (wanted && !wanted.startsWith("plugins")) return [];
  const views = await Promise.all(pluginsOf(guri).filter(({ name }) => !wanted || ["plugins", viewOf(name)].includes(wanted)).map(async ({ name, title, help, on, loses }) => {
    const given = on ? (await added(guri, who, "plugin", { plugin: name })).filter(({ options }) => options.length) : [];
    const declared = guri.can(who, "owner") ? (await apart(guri, `own.${name}`, () => declaredGroups(guri, name))).filter(({ options }) => options.length) : [];
    const [mine, everybody] = [true, false].map((isTheirs) => given.filter(({ by }) => allows("member", by) === isTheirs));
    const named = (groups, whose) => groups.map((group, i) => mine.length && everybody.length && !i ? { ...group, title: group.title ?? whose } : group);
    const taking = guri.plugins.isOwn(name) && ending(`own.${name}`, "Made for this guri", `It is in ${guri.plugins.folderOf(name)}`, "Take it away",
      [keptText(guri, name), ...(isCopy(guri, name) ? [] : loses)].join(" "), change("DELETE /plugins/:name", { name }));
    return {
      name: viewOf(name), title, help, part: on && (given.length || declared.length) ? "Plugins" : undefined, under: guri.can(who, "admin") ? "plugins" : undefined, icon: [...guri.paths.values()].find(({ plugin, view, icon }) => plugin === name && view && icon)?.icon ?? "plug",
      groups: withOptions(guri, who, [...declared, ...named(mine, "Only for you"), ...named(everybody, "For everybody"), { options: [taking] }]),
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
  const isHost = name === "host";
  const value = isHost ? guri.hosts.usual(guri.owner()) : guri.setting(name, "/");
  const all = (isHost ? choices(guri) : choices)?.map((one) => ({ value: one, title: isHost ? guri.hosts.titleOf(one) : titles?.[one] ?? one }));
  const facts = choices ? { choices: withNow(all, value, `${value}${isHost ? ", which is not there now" : ""}`) } : { kind: "number", min, max };
  if (isHost && (!value || facts.choices.length < 2)) return undefined;
  return (choices ? choice : write)(`default.${name}`, title, help, { ...facts, value, change: change("PATCH /config", undefined, name), note: ownNote(guri, name) });
}

/** Only the owner chooses where the agents run. */
const advanced = (guri, who) => [
  { options: Object.keys(DEFAULTS).filter((name) => DEFAULTS[name].title && (name !== "host" || guri.can(who, "owner"))).map((name) => defaultOption(guri, name)) },
  { options: [write("server.name", "Name of this guri", "Whoever has more than one tells them apart with it. Without a name it is its address", { kind: "line", value: guri.config.server?.name ?? "", change: change("PUT /name", undefined, "name") }),
    write("server.url", "Address of this guri", "What people open, like https://guri.example.com. It is used when the gateway opens again", { kind: "line", value: [guri.config.server?.url ?? []].flat().join(", "), change: change("PUT /url", undefined, "url") })] },
  { options: [restartOption()] },
  { title: "Danger", options: [resetOption(guri)] },
];

/** The owner sees what it protects and what not, gets a code, and writes it again: only then the messages are encrypted. */
function encryption(guri) {
  const copy = join(guri.dir, COPY);
  if (guri.sealed) return [{ options: [text("encryption.state", "The messages are encrypted", "Whoever gets the file of the database, or a copy of it, cannot read what they say", { value: "On", note: existsSync(copy) ? `The copy from before is still in clear, in ${copy}` : undefined }),
    guri.unkept && action("encryption.key", "The key of the messages", "This computer has no keychain. Put the key in GURI_KEY, in the environment of the server", { note: "Without it guri does not open again, also after a new version or a restart of the server", label: "Get the key", fields: [MINE], change: change("POST /encryption/key") }),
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
  { name: "colors", title: "Colors", help: "The same in all your screens, by day and by night", part: "You", by: "guest", groups: colors },
  { name: "sidebars", title: "Sidebars", help: "Where each part is, the same in all your screens", part: "You", by: "guest", groups: sidebars },
  { name: "machines", title: "Computers", help: "Where the agents run, and how loaded their computers are", part: "This guri", by: "member", live: 5_000, groups: overview, last: hostSwitches },
  { name: "team", title: "Team", help: "The agents and the people who are here", part: "This guri", by: "member", groups: team },
  { name: "plugins", title: "Plugins", help: "What guri has besides its core", part: "This guri", by: "admin", groups: plugins },
  { name: "advanced", title: "Advanced", help: "How the commands of all the agents run, and how to start over", part: "This guri", by: "admin", groups: advanced },
  { name: "encryption", title: "Encryption", help: "Who can read the messages in the folder of the data", part: "This guri", by: "owner", groups: encryption },
  { name: "errors", title: "Errors", help: "What broke without anybody expecting it. Nothing that people wrote is here", part: "This guri", by: "owner", groups: errorsSection },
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
  if (["choice", "color"].includes(type) && !(Array.isArray(option.choices) && option.choices.every((one) => one?.title))) throw new Error(`${name}: it needs choices, each one with its title`);
  if (type === "secret" && !option.fields?.length) throw new Error(`${name}: it has no fields`);
  if (type === "list") facts.items = (option.items ?? []).map((item) => ({ name: String(item.name), title: String(item.title), help: item.help, color: item.color, at: item.at, options: (item.options ?? []).map((one) => checked(guri, { person }, `${plugin}.${name}.${item.name}`, one)) }));
  if (remove) facts.remove = { label: String(remove.label), confirm: remove.confirm, change: reach(remove.change) };
  return { name: `${plugin}.${name}`, title: String(title), type, help: help && String(help), note: note && String(note), value: type === "secret" ? Boolean(value) : value, ...facts, ...(["text", "list"].includes(type) ? {} : { change: reach(change) }) };
}

/** The options that the plugins add to a section, to an `agent`, or to the one of a `plugin`, a group for each path. What is wrong with one is said in its place. */
const added = (guri, who, section, { agent, plugin: only } = {}) => Promise.all([...guri.paths.values()].filter(({ settings, by, plugin }) => settings === section && (!only || plugin === only) && guri.can(who, by)).map(async ({ path, plugin, by }) => {
  const prefix = agent ? `agent.${agent}.${plugin}` : plugin;
  let title = only ? undefined : plugin; // its section has the name already
  try {
    if (!only) title = guri.plugins.about(plugin).title;
    const given = await Promise.race([guri.call(path, { agent }, who), Bun.sleep(PLUGIN_MS).then(() => { throw new Error("it did not answer"); })]);
    return { by, title: given.title === undefined ? title : String(given.title), options: given.options.map((option) => checked(guri, who, prefix, option)) };
  } catch (error) { return { by, title, options: [{ name: `${prefix}.wrong`, type: "text", title: agent ? `The options of ${title} cannot be shown` : "Its options cannot be shown", value: error.message }] }; }
}));

/** The groups that `make` gives, or why not in their place, so the others are still there: the way to take a plugin away is one of them. */
async function apart(guri, name, make) {
  try { return await make(); } catch (error) {
    guri.errors.note(error, { path: `settings ${name}` });
    return [{ options: [text(`${name}.wrong`, "This cannot be shown", undefined, { value: error.message })] }];
  }
}

/** @returns {Promise<{ sections: Section[] }>} what a person can see and change, in order */
async function settingsFor(guri, who, wanted) {
  const views = await pluginViews(guri, who, wanted).catch(() => []); // the section of the plugins says why
  const members = memberSections(guri, who, (name) => added(guri, who, "agent", { agent: name }));
  const mine = [...SECTIONS, ...members].filter(({ name, by = "guest" }) => guri.can(who, by) && (!wanted || name === wanted));
  const sections = await Promise.all(mine.map(async ({ by: _, last = () => [], ...section }) => {
    const groups = await apart(guri, section.name, async () => [...await section.groups(guri, who, section.name === wanted, views), ...await added(guri, who, section.name), ...last(guri, who)]);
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

/** The paths of the settings, which createPaths() adds to the others. Of them a bot only has the one of the favorites. `ways` is what paths.js knows of who asks. */
export const settingsPaths = (guri, ways) => ({
  ...arrangingPaths(guri, ways),
  ...pluginSettingsPaths(guri),
  "GET /settings": {
    by: "guest", slash: "settings", params: ["section?"], help: "your settings, and the ones of guri: profile, accounts, notifications, shortcuts, colors, machines, team, plugins, advanced, encryption and errors, with plugins/ the ones of a plugin, and with @ the ones of an agent or a person",
    /** As a message it comes from where there is no screen for them, like another service. */
    run: ({ section }, who) => who.work ? "The settings do not open from here. Open them on a screen of guri" : settingsFor(guri, who, section),
  },
  "PATCH /config": {
    by: "admin", params: Object.keys(DEFAULTS).map((name) => `${name}?`), help: "change what every channel has if it does not say another thing in config.json",
    run(values, who) {
      if (values.host !== undefined && !guri.can(who, "owner")) throw new Fatal("only the owner can choose where the agents run", 403);
      return setDefaults(guri, values);
    },
  },
  "PATCH /agents/:name/config": {
    by: "admin", params: ["name", ...Object.keys(OF_AGENTS).map((name) => `${name}?`)], help: "change how an agent works, where its channel does not say another thing in config.json",
    run({ name: written, ...values }) {
      const name = nameOf(written);
      if (!guri.agent(name)?.model) throw new Fatal(`there is no agent called ${name}`, 404);
      return setAgent(guri, name, values);
    },
  },
  "GET /name": { by: "anyone", help: "the name of this guri, if it has one, and nothing else. A page of any other address can read it too", run: () => ({ name: guri.config.server?.name }) },
  "PUT /name": { by: "admin", params: ["name?"], help: "change the name of this guri, which its screens show. Without one it has none", run: ({ name }) => setName(guri, name) },
  "PUT /url": { by: "owner", params: ["url?"], help: "say the address that people open guri with, which other services send the browser back to", run: ({ url }) => setUrl(guri, url) },
  "PUT /keys": {
    by: "guest", params: ["name?", "keys?"], help: "change a shortcut of yours by its name, or the main key with main, which is ctrl, cmd or option. keys is like main+k or alt+up, and without it that one is the usual one again. Without a name all of them are",
    run: ({ name, keys }, { person }) => setKeys(guri, person, name, keys === undefined ? keys : String(keys)),
  },
  "PUT /colors": {
    by: "guest bot", params: PARTS.map(({ name }) => `${name}?`), help: "change the three colors that your page is made of, like #0b7285: start and end are the ones of the gradient of the surfaces, from what is behind to what is in front, and accent the one of what waits for you. Without any they are the usual ones again",
    run({ start, end, accent }, who) { setColors(guri, ways.personOf(who), { start, end, accent }); },
  },
  "config/save": { by: "plugin", params: ["name?", "values"], help: "change what config.json has for a plugin, in `plugins`. An empty value is taken away", run: ({ name, values }, { plugin = name }) => setOwn(guri, plugin, values) },
  "PUT /plugins/:name": {
    by: "admin", params: ["name", "on"], help: "turn a plugin on or off. One that is used in the place of one that comes with guri goes to the folder used, and the one of guri is back. What config.json has for it stays, and most of them change when the gateway opens again",
    run({ name, on }, who) {
      if (on !== false || !isCopy(guri, name) || isOff(name, guri.config)) return setPlugin(guri, name, on);
      if (!guri.can(who, "owner")) throw new Fatal(`only the owner can take away their ${name}, and bring it back`, 403);
      return takeAway(guri, name);
    },
  },
  "PUT /drafts/:name": {
    by: "owner", params: ["name", "version"], help: "say yes to a plugin that waits in the folder drafts, with the version that GET /settings gave, so its code runs. It never does without this",
    async run({ name, version }, who) {
      const text = await useFolder(guri, guri.plugins.drafts, name, version, who);
      accepted(guri, name);
      return text;
    },
  },
  "DELETE /drafts/:name": {
    by: "owner", params: ["name"], help: "say no to a plugin that waits in the folder drafts. Its files are deleted, and the agent that made it is told not to propose it again",
    run: ({ name }) => refuseDraft(guri, name),
  },
  "POST /plugins/:name/back": {
    by: "owner", params: ["name", "version"], help: "go back to the plugin of the folder used, which is the one from before or one that was taken away, with the version that GET /settings gave. The one of now takes its place there",
    run: ({ name, version }, who) => useFolder(guri, guri.plugins.used, name, version, who),
  },
  "DELETE /plugins/:name": {
    by: "owner", params: ["name"], help: "stop using a plugin of the folder of the data. It goes to the folder used",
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
      guri.people.needOwner(who);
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
      guri.unkept = !kept;
      guri.sealing = undefined;
      guri.onSettings();
      const where = kept ? "Its key is in the keychain of this computer" : `This computer has no keychain: before the gateway opens again, put this key in GURI_KEY, in its environment, or it will not open: ${key.toString("base64")}`;
      return { text: `The messages are encrypted. The copy from before is in clear, in ${copy}: take it somewhere safe, or delete it. ${where}`, copy: kept ? undefined : key.toString("base64") };
    },
  },
  "POST /encryption/key": {
    by: "owner", params: ["password"], help: "get the key of the messages, while there is no keychain that has it and guri does not open again without it",
    async run({ password }, who) {
      if (!guri.unkept) throw new Fatal("the key of the messages is kept already", 409);
      await guri.sessions.verify(who.person, password, who);
      guri.people.needOwner(who);
      const key = guri.locks.key.toString("base64");
      return { text: `Put this key in GURI_KEY, in the environment of the server: ${key}`, copy: key };
    },
  },
  "DELETE /encryption": {
    by: "owner", params: ["password"], help: "leave the messages in clear again. Nothing is lost, and nothing changes while a channel is closed",
    async run({ password }, who) {
      if (!guri.sealed) throw new Fatal("the messages are not encrypted", 409);
      await guri.sessions.verify(who.person, password, who);
      guri.people.needOwner(who);
      revert(guri);
      guri.unkept = false;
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
