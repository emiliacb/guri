/**
 * Changes config.json for the settings. It is a file that a person also edits by hand, so each change starts from what the file says at
 * that moment, touches only its own value, and takes the place of the file whole or not at all.
 */
import { chmodSync, existsSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Fatal } from "./db.js";
import { changed, warningOf } from "./keys.js";

/** What the channels have in "/" and can be changed from the settings. `first` is what they have until config.json says another thing, and a number has the least and the most that it can be. */
export const DEFAULTS = {
  host: { title: "Where it runs", help: "The place where the agents run their commands when nobody chooses another one", choices: (guri) => guri.hosts.of(guri.owner()).map(({ name }) => name) },
  in_machine: { first: "agent", title: "Where an agent runs", help: "If the place has a machine for each agent. All of it there while that machine is on, or always only its commands. The rest is where the gateway is", choices: ["agent", "commands"], titles: { agent: "All of it in its machine", commands: "Only its commands" }, when: (guri) => guri.hosts.haveTurn() },
  effort: { first: "medium", title: "Effort", help: "How much the agents think before they answer", choices: ["low", "medium", "high", "xhigh", "max"] },
  max_steps: { first: 100, title: "Steps", help: "The most that an agent does for one answer. Then it stops and says what is left", min: 1, max: 1_000 },
  max_tokens: { first: 16_000, title: "Tokens of a step", help: "The most that an agent can write in one step, with what it thinks", min: 1_000, max: 128_000 },
  history_chars: { first: 80_000, title: "Memory", help: "How many characters of a private conversation an agent reads again each time", min: 1_000, max: 5_000_000 },
  api_seconds: { first: 600, title: "Seconds of a step", help: "How long to wait for the model", min: 10, max: 3_600 },
  bash_seconds: { first: 110, title: "Seconds of a command", help: "After them a command of an agent is stopped", min: 1, max: 3_600 },
  bash_chars: { first: 25_000, title: "Output of a command", help: "How many characters of it an agent reads", min: 1_000, max: 1_000_000 },
};

/** Writes a file at once: whoever reads it finds the one before or the new one. The file can be a link to another place. */
export function writeWhole(path, text) {
  const place = existsSync(path) ? realpathSync(path) : path;
  const next = `${place}.new`;
  try {
    writeFileSync(next, text);
    if (existsSync(place)) chmodSync(next, statSync(place).mode & 0o777);
    renameSync(next, place);
  } catch (error) {
    rmSync(next, { force: true });
    throw error;
  }
}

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
  writeWhole(path, `${JSON.stringify(config, null, text.match(/^([ \t]+)"/m)?.[1] ?? 2)}\n`);
  guri.readConfig();
  guri.onSettings();
}

function checked(guri, name, value) {
  const { choices: given, min, max } = Object.hasOwn(DEFAULTS, name) ? DEFAULTS[name] : {};
  const choices = typeof given === "function" ? given(guri) : given;
  if (choices?.includes(value)) return value;
  if (choices) throw new Fatal(`${name} can be ${choices.join(", ")}`, 400);
  if (min === undefined) throw new Fatal(`${name} cannot be changed here. It can be ${Object.keys(DEFAULTS).join(", ")}`, 400);
  const number = /^\d{1,9}$/.test(String(value)) ? Number(value) : NaN;
  if (!(number >= min && number <= max)) throw new Fatal(`${name} is a whole number from ${min} to ${max}`, 400);
  return number;
}

/** Changes what every channel has if it does not say another thing. All of the values, or none if one is wrong. */
export function setDefaults(guri, values) {
  const given = Object.entries(values).filter(([, value]) => value !== undefined).map(([name, value]) => [name, checked(guri, name, value)]);
  if (!given.length) throw new Fatal("say what to change", 400);
  changeConfig(guri, (config) => Object.assign((config.channels ??= {})["/"] ??= {}, Object.fromEntries(given)));
  return given.map(([name, value]) => `${name}: ${value}`).join("\n");
}

/** Changes what a plugin has under a name of its own. An empty value goes away, and so does the name with its last one, because having it is what turns on a path with `when`. */
export const setOwn = (guri, name, values) => changeConfig(guri, (config) => {
  const given = Object.entries({ ...config[name], ...values }).filter(([, value]) => value !== "");
  if (given.length) config[name] = Object.fromEntries(given);
  else delete config[name];
});

/** The shortcuts that a person changed. Somebody can have written anything else in there by hand. */
export const keysOf = ({ keys }, person) => Object.fromEntries(Object.entries(keys?.[person] ?? {}).filter(([, value]) => typeof value === "string"));

/** Changes a shortcut of a person, as changed() says, and what to know of it. */
export function setKeys(guri, person, name, keys) {
  let mine;
  changeConfig(guri, (config) => {
    try { mine = changed(keysOf(config, person), name, keys); } catch (error) { throw new Fatal(error.message, 400); }
    config.keys = { ...config.keys, [person]: mine };
    if (!Object.keys(mine).length) delete config.keys[person];
    if (!Object.keys(config.keys).length) delete config.keys;
  });
  guri.onChange();
  return warningOf(mine, name);
}

/**
 * The private conversations that a person pinned or moved, by the id of the channel: whether it is `pinned`, and when it was put `at` its place, in milliseconds. They are here because the other person of one has their own.
 * @returns {Record<string, { pinned?: boolean, at?: number }>}
 */
export const talksOf = ({ talks }, person) => talks?.[person] ?? {};
export const setTalks = (guri, person, talks) => changeConfig(guri, (config) => { config.talks = { ...config.talks, [person]: { ...talksOf(config, person), ...talks } }; });

// ─── The plugins ─────────────────────────────────────────────────────────────────────────────────

/** Whether config.json turns a plugin off, without a word of what it has in there. */
export const isOff = (plugin, config) => [config.off ?? []].flat().includes(plugin);

/**
 * Every plugin, and what turning it on or off means.
 * @param {import("./guri.js").Guri} guri
 * @returns {{ name: string, title: string, help: string, on: boolean, running: boolean, whens: string[], missing: string[], keys: string[], loses: string[] }[]}
 *   `on` is what config.json says, and `running` what is true until the gateway opens again. `missing` is what it needs in config.json, `keys` the titles of the ones that
 *   the gateway may ask for, and `loses` what stops without it
 */
export function pluginsOf(guri) {
  const { config, plugins } = guri;
  const paths = plugins.paths();
  return plugins.names().map((name) => {
    const mine = paths.filter(({ plugin }) => plugin === name);
    const { title, help, needs, loses } = plugins.about(name);
    const whens = mine.every(({ when }) => when) ? [...new Set(mine.map(({ when }) => when))] : [];
    const isOn = (from) => !isOff(name, from) && (!whens.length || whens.some((when) => from[when]));
    const screens = mine.filter(({ path }) => path.endsWith("/ui/open"));
    const models = mine.flatMap(({ path, models = [path.match(/^agent\/([^/]+)\/ask$/)?.[1]] }) => /^(provider|agent)\/[^/]+\/ask$/.test(path) ? models : []);
    const bots = guri.agents().filter(({ model }) => model && models.includes(model)).map((agent) => `@${agent.name}`);
    const replaced = mine.filter(({ path }) => Object.hasOwn(guri.core, path)).map(({ path }) => path);
    return {
      name, title, help, whens, on: isOn(config),
      // The gateway has nothing of a screen that is only a program of its own.
      running: isOn(mine.length === screens.length && !screens.some(({ browser }) => browser) ? config : guri.opened ?? config),
      missing: needs.filter((field) => !whens.some((when) => [config[when]?.[field] ?? []].flat().join(""))),
      keys: [...new Set(mine.flatMap(({ key }) => key && !guri.keys[key.name] ? key.title : []))],
      loses: [
        ...screens.map(({ path, browser }) => `${browser ? "The page in the browser and guri" : "guri"} ${path.split("/")[0]} will not open anymore, so turn it on again from another screen, or take "${name}" out of "off" in config.json.`),
        ...(bots.length ? [`${bots.join(", ")} will not answer.`] : []),
        ...(mine.some(({ path }) => /^bridge\/[^/]+\/open$/.test(path)) ? ["What people write from there will not arrive."] : []),
        ...(loses ? [loses] : replaced.length ? [`Without it guri does ${replaced.join(", ")} its own way, on the computer of the gateway.`] : []),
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
  if (on && plugin.missing.length) throw new Fatal(`${name} needs ${plugin.missing.join(", ")} in "${plugin.whens[0]}" of config.json first. Its README says what to write`, 409);
  changeConfig(guri, (config) => {
    const others = [config.off ?? []].flat().filter((one) => one !== name);
    config.off = on ? others : [...others, name];
    if (!config.off.length) delete config.off;
    if (on) for (const when of plugin.whens) config[when] ||= {};
  });
  const now = pluginsOf(guri).find((one) => one.name === name);
  return waitingOf(now) ?? `${name} is ${on ? "on" : "off"}.`;
}
