/** The key of a server. The person writes it on a screen, in a field that nobody sees, and guri keeps it encrypted: no file, message or error has it. */
import { Fatal } from "guri";

const HIDDEN = "[the key]";
const WAIT_MS = 1_000; // the settings do not wait long for a plugin
const nameOf = (server) => `mcp/${server.name}`;

/** Where the person writes the key, or ends a login. */
export const PLACE = "in the settings, in Tools from other services";

/** An error that says what a server waits for from its person. It is not wrong, so it stays. */
export const waiting = (message) => Object.assign(new Fatal(message), { waiting: true });

/** Who asks, but with a `call` that goes on after what they asked for ends: a login comes back later, and the connection is used again. */
export async function lastingOf(who) {
  const { text: pass } = await who.call("pass/keep");
  return { ...who, call: (path, input) => who.call(path, input, pass) };
}

/** @returns {Promise<string | undefined>} nothing if the server does not use one. Without it, its person is asked for it */
export async function secretOf({ call, person }, server) {
  const { text: secret } = server.key || server.url ? await call("secret/read", { name: nameOf(server) }) : {};
  if (secret || !server.key) return secret;
  await call("secret/save", { name: nameOf(server) });
  throw waiting(`the MCP server ${server.name} needs a key. ${person} has to write it ${PLACE}: never in a message`);
}

export const saveSecret = ({ call }, server, secret) => call("secret/save", { name: nameOf(server), secret });
export const forgetSecret = (who, server) => saveSecret(who, server, null);

/** The option of the settings where a person writes the key of a server, or ends the login in it. Nothing if it needs neither. */
export async function optionOf({ call, person }, server) {
  const change = (path) => ({ path: `${path} /agents/:name/accounts/:model`, input: { name: person, model: nameOf(server) } });
  const { text: has } = await Promise.race([call("secret/read", { name: nameOf(server) }), Bun.sleep(WAIT_MS).then(() => ({ text: true }))]).catch(() => ({ text: true })); // true if it is there and cannot be opened yet
  if (server.key) return {
    name: server.name, type: "secret", title: `The key of ${server.name}`, help: "It is saved encrypted, and only used for you", value: Boolean(has), change: change("PUT"),
    fields: [{ name: "secret", title: "The key", help: "The service that it is for gives it to you", type: "secret" }],
    remove: has ? { label: "Forget", confirm: `The agents will not be able to use ${server.name} until you write it again`, change: change("DELETE") } : undefined,
  };
  return has ? { name: server.name, type: "action", title: `Your login in ${server.name}`, help: "The next time that an agent uses it, you log in again", label: "End", danger: true, confirm: `The agents will not be able to use ${server.name} until you log in again`, change: change("DELETE") } : undefined;
}

/** What a login gave, when that is what is kept and not a key. */
export const accountOf = (secret) => secret?.startsWith('{"oauth":') ? JSON.parse(secret).oauth : undefined;

/** The headers of a server on the network. */
export const headersOf = ({ key = "Authorization" }, secret) => secret ? { [key]: key.toLowerCase() === "authorization" ? `Bearer ${secret}` : secret } : {};

/** A text of a server without its key, which it can repeat in an error. */
export function without(secret, text) {
  const { tokens, client } = accountOf(secret) ?? {};
  const keys = tokens ? [tokens.access_token, tokens.refresh_token, tokens.id_token, client?.client_secret] : [secret];
  return keys.filter(Boolean).reduce((rest, key) => rest.replaceAll(key, HIDDEN), text);
}
