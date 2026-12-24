/**
 * The secrets that a plugin keeps for a person, like a key that they have for a service. They are next to the accounts, in subscriptions,
 * sealed with the key of the person: only that person has one, guri can only read it after they log in, and a new password seals it again.
 *
 * The name of one is <plugin>/<what>, with a / so it is never the one of a model. An empty one was asked for and is still missing: the
 * screens let its person write it with /@<plugin>-<what>, where nobody sees it, and never in a channel.
 */
import { Fatal } from "./db.js";
import { seal } from "./vault.js";

const NAME = /^[a-z0-9_-]+\/[a-z0-9_-]+$/;
const titleOf = (name) => name.replace("/", "-");

/** Whether that is the name of a secret that a plugin keeps or asked for, and not of a model. */
export const isKept = (guri, person, name) => NAME.test(name) && name in guri.agent(person).subscriptions && !guri.models.some((model) => model.name === name);

/** The ones of a person as accountsFor() gives the accounts of the bots. Nothing if there are none. */
export function keptFor(guri, person) {
  const { subscriptions } = guri.agent(person);
  const opened = guri.unlocked.get(person)?.accounts ?? subscriptions;
  const names = Object.keys(subscriptions).filter((name) => isKept(guri, person, name));
  return names.length ? names.map((name) => ({ bot: titleOf(name), model: name, title: titleOf(name), command: `# the key of ${titleOf(name)}, from its own site`, connected: Boolean(opened[name]) })) : undefined;
}

/** @param {string | null} secret empty to ask the person for it, or null to forget it */
export function save(guri, person, name, secret) {
  if (!NAME.test(name)) throw new Fatal("the name of a secret is like <plugin>/<what>");
  if (!person || guri.agent(person)?.model !== null) throw new Fatal("only a person has secrets", 403);
  const { [name]: _, ...others } = guri.agent(person).subscriptions;
  const unlocked = guri.unlocked.get(person);
  if (secret && !unlocked) throw new Fatal(`${person} has to log in again with their password to save a secret`, 401);

  if (secret) unlocked.accounts[name] = secret;
  else delete unlocked?.accounts[name];
  if (secret !== null) others[name] = secret && seal(unlocked.key, `${person}/${name}`, secret);
  guri.sql("UPDATE agents SET subscriptions = ? WHERE name = ?", JSON.stringify(others), person);
  guri.onChange();
}

/** @returns {Promise<string | undefined>} nothing if there is none. It waits for the person to log in when the gateway has just opened, and throws if they do not */
export async function read(guri, person, name) {
  if (!guri.agent(person)?.subscriptions[name]) return undefined;
  return guri.accountOf(person, name, titleOf(name)).catch((error) => {
    if (!guri.unlocked.has(person)) throw error;
  });
}
