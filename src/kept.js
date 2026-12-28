/**
 * The secrets that a plugin keeps for a person, like a key that they have for a service. They are next to the accounts, in subscriptions,
 * sealed with the key of the person: only that person has one, guri can only read it after they log in, and a new password seals it again.
 *
 * The name of one is <plugin>/<what>, with a / so it is never the one of a model. An empty one was asked for and is still missing: its
 * person writes it in the settings, in an option that the plugin adds, and never in a channel.
 */
import { Fatal } from "./db.js";

const NAME = /^[a-z0-9_-]+\/[a-z0-9_-]+$/;
const titleOf = (name) => name.replace("/", "-");

/** Whether that is the name of a secret that a plugin keeps or asked for, and not of a model. */
export const isKept = (guri, person, name) => NAME.test(name) && name in guri.agent(person).subscriptions && !guri.models.some((model) => model.name === name);

/** @returns {string} the person, who has something with that name to remove */
export function needKept(guri, person, name) {
  if (!guri.agent(person).subscriptions[name]) throw new Fatal(`you have not connected ${name}`, 404);
  return person;
}

/** @param {string | null} secret empty to ask the person for it, or null to forget it */
export function save(guri, person, name, secret) {
  if (!NAME.test(name)) throw new Fatal("the name of a secret is like <plugin>/<what>");
  if (!person || guri.agent(person)?.model !== null) throw new Fatal("only a person has secrets", 403);
  if (secret && !guri.unlocked.has(person)) throw new Fatal(`${person} has to log in again with their password to save a secret`, 401);
  guri.keepAccount(person, name, secret);
}

/** @returns {Promise<string | undefined>} nothing if there is none. It waits for the person to log in when the gateway has just opened, and throws if they do not */
export async function read(guri, person, name) {
  if (!guri.agent(person)?.subscriptions[name]) return undefined;
  return guri.accountOf(person, name, titleOf(name)).catch((error) => {
    if (!guri.unlocked.has(person)) throw error;
  });
}

/** @param {import("./guri.js").Guri} guri */
export function keptPaths(guri) {
  /** Whose secret a plugin asks for: of who began the turn, also when another bot gave the task, or of the owner. Never the one of another plugin. */
  function keeperOf({ name, owner }, { plugin, bot, starter, person }) {
    if (plugin && !name.startsWith(`${plugin}/`)) throw new Fatal(`the secrets of the plugin ${plugin} start with ${plugin}/`, 403);
    return owner ? guri.owner() : bot ? starter ?? person : person;
  }
  return {
    "secret/read": { by: "plugin", params: ["name", "owner?"], help: "read a secret that it keeps for the person who asks, or for the owner", run: (input, who) => read(guri, keeperOf(input, who), input.name) },
    "secret/save": { by: "plugin", params: ["name", "secret?", "owner?"], help: "keep a secret for the person who asks, or for the owner", run: ({ secret = "", ...input }, who) => save(guri, keeperOf(input, who), input.name, secret) },
  };
}
