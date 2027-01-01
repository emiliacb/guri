/**
 * Changes config.json for the settings. It is a file that a person also edits by hand, so each change starts from what the file says at
 * that moment, touches only its own value, and takes the place of the file whole or not at all.
 */
import { chmodSync, existsSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NAME_CHARS, isSafe } from "./client.js";
import { Fatal } from "./db.js";
import { KEYS, changed, warningOf } from "./keys.js";
import { PARTS, PRESETS } from "./palette.js";
import { fold } from "./places.js";

/** What the channels have in `defaults`. The ones with a `title` are in the settings. `first` is what they have until config.json says another thing, and a number has the least and the most that it can be. */
export const DEFAULTS = {
  host: { title: "Where agents run their commands", help: "The computer that they use when nobody chooses another one", choices: (guri) => guri.hosts.of(guri.owner()).map(({ name }) => name) },
  in_machine: { first: "agent", title: "What the computer of an agent does", help: "With all its work it starts at each message. With only its commands it starts when there is one to run, and the agent thinks where guri is", choices: ["agent", "commands"], titles: { agent: "All its work", commands: "Only its commands" }, when: (guri) => guri.hosts.haveTurn() },
  bash_seconds: { first: 110, title: "Longest command", help: "In seconds. A command of an agent that takes longer is stopped: give it more for slow builds or tests", min: 1, max: 3_600 },
  api_seconds: { first: 600, min: 10, max: 3_600 },
  bash_chars: { first: 25_000, min: 1_000, max: 1_000_000 },
};

/** The same, of what each agent has in `agents`, or in `defaults` until somebody chooses for it. */
export const OF_AGENTS = {
  effort: { first: "medium", title: "Effort", help: "How much it thinks before it answers. With more it takes longer and spends more", choices: ["low", "medium", "high", "xhigh", "max"] },
  max_steps: { first: 100, title: "Steps", help: "The most that it does for one answer. Then it stops and says what is left", min: 1, max: 1_000 },
  max_tokens: { first: 16_000, title: "Tokens of a step", help: "The most that it writes in one step, with what it thinks", min: 1_000, max: 128_000 },
  history_chars: { first: 80_000, title: "Memory", help: "How many characters of a private conversation it reads again each time", min: 1_000, max: 5_000_000 },
};

/** What config.json can say, besides the shortcuts, the sidebars, the colors and the private conversations of each person and what is of each plugin. skills/edit-config says what each one is. */
export const FIELDS = {
  server: ["name", "listen", "url", "proxies", "web"],
  defaults: ["bots", "private", ...Object.keys(DEFAULTS), ...Object.keys(OF_AGENTS)],
  shortcuts: ["move_key", "people"],
};

/** What a JSON file says, or `empty` if it is not there. */
export const readJson = (path, empty = {}) => existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : empty;

/** Writes a file at once: whoever reads it finds the one before or the new one. The file can be a link to another place, and without a `mode` it keeps its own. */
export function writeWhole(path, text, mode) {
  const place = existsSync(path) ? realpathSync(path) : path;
  const next = `${place}.new`;
  try {
    writeFileSync(next, text, { mode });
    if (mode || existsSync(place)) chmodSync(next, mode ?? statSync(place).mode & 0o777);
    renameSync(next, place);
  } catch (error) {
    rmSync(next, { force: true });
    throw error;
  }
}

/** Writes config.json with the indentation that its text of `before` has. */
export const writeConfig = (path, config, before) => writeWhole(path, `${JSON.stringify(config, null, before.match(/^([ \t]+)"/m)?.[1] ?? 2)}\n`);

/**
 * @param {import("./guri.js").Guri} guri
 * @param {(config: Record<string, any>) => void} change gets what the file says, without what guri adds to it, and changes it
 */
function changeConfig(guri, change) {
  const path = join(guri.dir, "config.json");
  const text = readFileSync(path, "utf8");
  let config;
  try { config = JSON.parse(text); } catch (error) { throw new Fatal(`config.json cannot be read, so nothing changed: ${error.message}`, 409); }
  change(config);
  for (const name of ["plugins", "shortcuts", "server", "colors"]) if (!Object.keys(config[name] ?? {}).length) delete config[name];
  writeConfig(path, config, text);
  guri.readConfig();
  guri.onSettings();
}

function checked(guri, known, name, value) {
  const { choices: given, min, max } = Object.hasOwn(known, name) ? known[name] : {};
  const choices = typeof given === "function" ? given(guri) : given;
  if (choices?.includes(value)) return value;
  if (choices) throw new Fatal(`${name} can be ${choices.join(", ")}`, 400);
  if (min === undefined) throw new Fatal(`${name} cannot be changed here. It can be ${Object.keys(known).join(", ")}`, 400);
  const number = /^\d{1,9}$/.test(String(value)) ? Number(value) : NaN;
  if (!(number >= min && number <= max)) throw new Fatal(`${name} is a whole number from ${min} to ${max}`, 400);
  return number;
}

/** Checks some of the `known` values and gives them to `put`. All of them, or none if one is wrong. */
function setValues(guri, known, values, put) {
  const given = Object.entries(values).filter(([, value]) => value !== undefined).map(([name, value]) => [name, checked(guri, known, name, value)]);
  if (!given.length) throw new Fatal("say what to change", 400);
  changeConfig(guri, (config) => put(config, Object.fromEntries(given)));
  return given.map(([name, value]) => `${name}: ${value}`).join("\n");
}

/** Changes what every channel has if it does not say another thing. */
export const setDefaults = (guri, values) => setValues(guri, DEFAULTS, values, (config, given) => { config.defaults = { ...config.defaults, ...given }; });

/** Changes how an agent works. */
export const setAgent = (guri, name, values) => setValues(guri, OF_AGENTS, values, (config, given) => { config.agents = { ...config.agents, [name]: { ...config.agents?.[name], ...given } }; });

/** What the screens call this guri. Without one they say its address. */
export function setName(guri, name = "") {
  const given = String(name).replace(/\s+/g, " ").trim();
  if (given.length > NAME_CHARS) throw new Fatal(`the name has at most ${NAME_CHARS} characters`, 400);
  changeConfig(guri, (config) => {
    const { name: _, ...server } = config.server ?? {};
    config.server = given ? { ...server, name: given } : server;
  });
}

/** The address that people open, or several split with commas. The web does not open with one that is not safe, so it is never written. */
export function setUrl(guri, url = "") {
  const given = String(url).split(",").map((one) => one.trim()).filter(Boolean);
  const origins = given.map((one) => {
    const { protocol, origin } = URL.canParse(one) ? new URL(one) : {};
    if (protocol !== "http:" && protocol !== "https:") throw new Fatal(`${one} is not an address of the web: write it like https://guri.example.com`, 400);
    if (!isSafe(origin)) throw new Fatal(`${one} has to be an address with https, or one of this computer`, 400);
    return origin;
  });
  changeConfig(guri, (config) => {
    const { url: _, ...server } = config.server ?? {};
    config.server = origins.length ? { ...server, url: origins.length > 1 ? origins : origins[0] } : server;
  });
}

/** Changes what a plugin has under a name of its own, but not whether it is on. An empty value goes away, and so does the name with its last one, because having it is what turns on a path with `when`. */
export const setOwn = (guri, name, values) => changeConfig(guri, (config) => {
  const before = ownOf(name, config);
  const given = Object.entries({ ...before, ...values, enabled: before?.enabled }).filter(([, value]) => value !== undefined && value !== "");
  config.plugins ??= {};
  if (given.length) config.plugins[name] = Object.fromEntries(given);
  else delete config.plugins[name];
});

/** Writes one option of a plugin without turning it on or off. */
export const setOwnField = (guri, { name, on, whens }, field, value) => changeConfig(guri, (config) => {
  const { enabled: _, [field]: __, ...own } = ownOf(name, config) ?? {};
  const given = value ? { ...own, [field]: value } : own;
  const some = Object.keys(given).length > 0;
  config.plugins ??= {};
  if (on && (some || whens.length)) config.plugins[name] = given;
  else if (!on && (some || !whens.length)) config.plugins[name] = { ...given, enabled: false };
  else delete config.plugins[name];
});

/** The shortcuts that a person changed. Somebody can have written anything else in there by hand. */
export const keysOf = ({ shortcuts }, person) => Object.fromEntries(Object.entries(shortcuts?.people?.[person] ?? {}).filter(([, value]) => typeof value === "string"));

/** Changes a shortcut of a person, as changed() says, and what to know of it. */
export function setKeys(guri, person, name, keys) {
  let mine;
  changeConfig(guri, (config) => {
    try { mine = changed(keysOf(config, person), name, keys); } catch (error) { throw new Fatal(error.message, 400); }
    const { people, ...rest } = config.shortcuts ?? {};
    const all = { ...people, [person]: mine };
    if (!Object.keys(mine).length) delete all[person];
    config.shortcuts = Object.keys(all).length ? { ...rest, people: all } : rest;
  });
  guri.onChange();
  return warningOf(mine, name);
}

/**
 * The private conversations that a person moved, by the id of the channel: when it was put `at` its place, in milliseconds. They are here because the other person of one has their own.
 * @returns {Record<string, { at?: number }>}
 */
export const talksOf = ({ talks }, person) => talks?.[person] ?? {};

/** Who is a member is not there. */
export const setRole = (guri, person, role) => changeConfig(guri, (config) => {
  const { [person]: _, ...others } = config.roles ?? {};
  config.roles = role === "member" ? others : { ...others, [person]: role };
  if (!Object.keys(config.roles).length) delete config.roles;
});

export const setTalks = (guri, person, talks) => changeConfig(guri, (config) => { config.talks = { ...config.talks, [person]: { ...talksOf(config, person), ...talks } }; });

/**
 * What a person chose for their sidebars: the `places` of the parts, as arrangement.js says, and their `favorites`, as favorites.js says. And the `usual` channel of what they write while no conversation is open.
 * @returns {{ places?: any, favorites: (number | string)[], usual?: number }}
 */
export function sidebarsOf({ sidebars }, person) {
  const { places, favorites, usual } = sidebars?.[person] ?? {};
  return { places, usual, favorites: Array.isArray(favorites) ? [...new Set(favorites.filter((one) => Number.isInteger(one) || typeof one === "string"))] : [] };
}
/** The three colors that a person chose for their screens, as palette.js takes them, or nothing. */
export function colorsOf({ colors }, person) {
  const mine = colors?.[person];
  return PARTS.every(({ name }) => isColor(mine?.[name])) ? Object.fromEntries(PARTS.map(({ name }) => [name, mine[name]])) : undefined;
}
const isColor = (one) => /^#[0-9a-f]{6}$/.test(one);

/** Changes one of them, or more. Who had none starts from the usual ones, and with nothing given these are back. */
export function setColors(guri, person, given) {
  const some = Object.entries(given).filter(([, color]) => color !== undefined).map(([name, color]) => [name, String(color).toLowerCase()]);
  const wrong = some.find(([, color]) => !isColor(color));
  if (wrong) throw new Fatal(`${wrong[0]} is a color like #0b7285`, 400);
  changeConfig(guri, (config) => {
    const { [person]: _, ...others } = config.colors ?? {};
    config.colors = some.length ? { ...others, [person]: { ...(colorsOf(config, person) ?? PRESETS[0].colors), ...Object.fromEntries(some) } } : others;
  });
  guri.onChange();
}

export function setSidebars(guri, person, values) {
  changeConfig(guri, (config) => { config.sidebars = { ...config.sidebars, [person]: { ...config.sidebars?.[person], ...values } }; });
  guri.onChange();
}

// ─── The plugins ─────────────────────────────────────────────────────────────────────────────────

/** What config.json has for a plugin. */
export const ownOf = (name, config) => config.plugins?.[name];

/** Whether a path needs its key: with `when`, only if what its plugin has in config.json has that field. */
export const needsKey = ({ plugin, when, key }, config) => Boolean(key && (!key.when || ownOf(when ?? plugin, config)?.[key.when]));

/** Whether config.json turns a plugin off, whatever else it has for it. */
export const isOff = (plugin, config) => ownOf(plugin, config)?.enabled === false;

/** What a plugin has to take away what it keeps of channels, and of people and agents that are gone. */
export const RESET = /^[^/ ]+\/reset$/;
/** What a plugin does also while it is off: what it kept has to go, or it would be good again when it is on, for who lost it or for somebody new with the same name. */
export const isAlways = (path) => RESET.test(path) || path === "person/removed";

/**
 * Every plugin, and what turning it on or off means.
 * @param {import("./guri.js").Guri} guri
 * @returns {{ name: string, title: string, help: string, on: boolean, running: boolean, whens: string[], missing: string[], keys: string[], loses: string[] }[]}
 *   `on` is what config.json says, and `running` what is true until the gateway opens again. `missing` what it needs in config.json, `keys` the titles of the ones that
 *   the gateway may ask for, and `loses` what stops without it
 */
export function pluginsOf(guri) {
  const { config, plugins } = guri;
  const paths = plugins.paths();
  return plugins.names().map((name) => {
    const mine = paths.filter(({ plugin }) => plugin === name);
    const { title, help, needs, loses } = plugins.about(name);
    const own = mine.filter(({ path }) => !path.endsWith("/ui/open") && !isAlways(path)); // a screen has no "when", because it opens without the gateway
    const whens = own.every(({ when }) => when) ? [...new Set(own.map(({ when }) => when))] : [];
    const isOn = (from) => !isOff(name, from) && (!whens.length || whens.some((when) => ownOf(when, from)));
    const screens = mine.filter(({ path }) => path.endsWith("/ui/open"));
    const models = mine.flatMap(({ path, models = [path.match(/^agent\/([^/]+)\/ask$/)?.[1]] }) => /^(provider|agent)\/[^/]+\/ask$/.test(path) ? models : []);
    const bots = guri.agents().filter(({ model }) => model && models.includes(model)).map((agent) => `@${agent.name}`);
    const hosts = guri.hosts.all().filter((host) => mine.some(({ path }) => path === `host/${host.name}/run`));
    const isUnused = hosts.length > 0 && hosts.every(({ people }) => people?.length === 0);
    const replaced = mine.filter(({ path }) => Object.hasOwn(guri.core, path) && !isAlways(path) && guri.paths.get(path)?.plugin === name).map(({ path }) => path);
    return {
      name, title, help, whens, on: isOn(config),
      // The gateway has nothing of a screen that is only a program of its own.
      running: isOn(mine.length === screens.length && !screens.some(({ browser }) => browser) ? config : guri.opened ?? config),
      missing: needs.filter((field) => !whens.some((when) => [ownOf(when, config)?.[field] ?? []].flat().join(""))),
      keys: [...new Set(mine.flatMap((path) => needsKey(path, config) && !guri.keys[path.key.name] ? path.key.title : []))],
      loses: [
        ...screens.map(({ path, browser }) => browser ? 'The page in the browser will not open anymore. The port stays open for /safe, where you can turn it on again. To close it too, write "web": false in "server" of config.json.' : `guri ${path.split("/")[0]} will not open anymore, so turn it on again from another screen, or take "enabled": false out of "plugins.${name}" in config.json.`),
        ...(bots.length ? [`${bots.join(", ")} will not answer.`] : []),
        ...(mine.some(({ path }) => /^bridge\/[^/]+\/open$/.test(path)) ? ["What people write from there will not arrive."] : []),
        ...(isUnused ? [] : loses ? [loses] : replaced.length ? [`Without it guri does ${replaced.join(", ")} its own way.`] : []),
      ],
    };
  });
}

/** What waits for the gateway to open again, or nothing. */
export function waitingOf({ on, running, keys }) {
  if (on === running) return undefined;
  const asks = on && keys.length ? `, and it asks there, in its terminal, for the ${keys.join(" and the ")} if it does not have it` : "";
  return `It is still ${running ? "on" : "off"}. It is ${on ? "on" : "off"} when the gateway opens again${asks}`;
}

/** Turns a plugin on or off. What config.json has for it stays there, to turn it on again. */
export function setPlugin(guri, name, on) {
  const plugin = pluginsOf(guri).find((one) => one.name === name);
  if (!plugin) throw new Fatal(`there is no plugin called ${name}`, 404);
  if (typeof on !== "boolean") throw new Fatal("on is true or false", 400);
  if (on && plugin.missing.length) throw new Fatal(`${name} needs ${plugin.missing.join(", ")} first. Write it in the page of the plugin, in the settings`, 409);
  changeConfig(guri, (config) => {
    const { enabled, ...own } = ownOf(name, config) ?? {};
    const plugins = config.plugins ??= {};
    if (!on) plugins[name] = { ...own, enabled: false };
    else if (enabled !== undefined) plugins[name] = own;
    if (!Object.keys(plugins[name] ?? {}).length) delete plugins[name]; // an empty one would turn on what has it in `when`
    if (on && plugin.whens.length && !plugin.whens.some((when) => plugins[when])) plugins[plugin.whens[0]] = {}; // another one can do something that nobody asked for
  });
  const now = pluginsOf(guri).find((one) => one.name === name);
  return waitingOf(now) ?? `${name} is ${on ? "on" : "off"}.`;
}

// ─── The channels that get a name ────────────────────────────────────────────────────────────────

const isInside = (path, above) => `${path}/`.startsWith(`${above}/`);

/** The settings of the channels, each one by its path as `placed` writes it. Of two that are of the same channel, each value of its own spelling wins, and it is private if any says so. */
export function placedSettings(channels, placed) {
  const all = Object.create(null); // in any other object a channel called __proto__ would lose what it has
  for (const [path, own] of Object.entries(channels)) {
    const at = placed(path);
    all[at] = at in all ? { ...(at === path ? { ...all[at], ...own } : { ...own, ...all[at] }), ...((own?.private || all[at]?.private) && { private: true }) } : own;
  }
  return all;
}

/** What config.json has for the channels, for a path that gets one: without what is left there of another one, which it would get. Only what makes it private stays, because the owner can write it before there is a channel, and it must not begin open. */
export const settingsFor = (guri, path) => Object.fromEntries(Object.entries(guri.config.channels)
  .map(([one, own]) => !isInside(fold(one), fold(path)) || guri.exists(one) ? [one, own] : [[path, ...one.split("/").slice(path.split("/").length)].join("/"), own?.private && { private: true }]).filter(([, own]) => own));

/** The same when a channel changes its path, and the ones inside. */
export function renamedSettings(guri, from, to) {
  const all = Object.entries(settingsFor(guri, to));
  const renamed = Object.fromEntries(all.filter(([path]) => isInside(path, from)).map(([path, own]) => [to + path.slice(from.length), own]));
  const others = all.filter(([path]) => !isInside(path, from)).map(([path, own]) => [path, { ...renamed[path], ...own }]); // private if it was in either
  return { ...renamed, ...Object.fromEntries(others) };
}

// ─── What nobody reads ───────────────────────────────────────────────────────────────────────────

/** The names in config.json that nothing uses, like "channels.terminal.color", or a channel that is not there. Only the names: a value can be private. */
export function unknownIn(config, guri) {
  const { plugins } = guri;
  const paths = plugins.paths();
  const names = new Set([...plugins.names(), ...paths.flatMap(({ path, when }) => [when, path.match(/^([^/]+)\/ui\/open$/)?.[1]])]);
  const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  /** The ones of an object that are not known, or itself if it is not one. */
  const others = (place, value, known) => value === undefined ? [] : isObject(value) ? Object.keys(value).filter((name) => !known.includes(name)).map((name) => `${place}${name}`) : [place.slice(0, -1)];
  return [
    ...others("", config, [...Object.keys(FIELDS), "channels", "agents", "plugins", "talks", "sidebars", "colors", "roles"]),
    ...Object.entries(FIELDS).flatMap(([name, known]) => others(`${name}.`, config[name], known)),
    ...Object.entries(config.shortcuts?.people ?? {}).flatMap(([person, keys]) => others(`shortcuts.people.${person}.`, keys, ["main", ...Object.values(KEYS).flat().map(({ name }) => name)])),
    ...Object.entries(config.channels).flatMap(([path, own]) => guri.exists(path) ? others(`channels.${path}.`, own, [...FIELDS.defaults, "only"]) : [`channels.${path}`]),
    ...Object.entries(config.agents ?? {}).flatMap(([name, own]) => guri.agent(name)?.model ? others(`agents.${name}.`, own, Object.keys(OF_AGENTS)) : [`agents.${name}`]),
    ...Object.entries(config.plugins ?? {}).flatMap(([name, own]) => {
      if (!names.has(name)) return [`plugins.${name}`];
      const { fields, needs } = plugins.has(name) ? plugins.about(name) : {};
      return fields && isObject(own) ? others(`plugins.${name}.`, own, ["enabled", ...needs, ...fields]) : [];
    }),
  ];
}
