/** The key of a server. The person writes it on a screen, in a field that nobody sees, and guri keeps it encrypted: no file, message or error has it. */
import { Fatal } from "guri";

const HIDDEN = "[the key]";
const nameOf = (server) => `mcp/${server.name}`;

/** Where the person writes the key. */
export const askedWith = (server) => `/@mcp-${server.name}`;

/** An error that says what a server waits for from its person. It is not wrong, so it stays. */
export const waiting = (message) => Object.assign(new Fatal(message), { waiting: true });

/** @returns {Promise<string | undefined>} nothing if the server does not use one. Without it, its person is asked for it */
export async function secretOf({ call, person }, server) {
  const secret = server.key || server.url ? await call("secret/read", { name: nameOf(server) }, { person }) : undefined;
  if (secret || !server.key) return secret;
  await call("secret/save", { name: nameOf(server) }, { person });
  throw waiting(`the MCP server ${server.name} needs a key. ${person} has to write ${askedWith(server)} on a screen of guri, and paste it in the field that opens: never in a message`);
}

export const forgetSecret = ({ call, person }, server) => call("secret/save", { name: nameOf(server), secret: null }, { person });

/** The headers of a server on the network. */
export const headersOf = ({ key = "Authorization" }, secret) => secret ? { [key]: key.toLowerCase() === "authorization" ? `Bearer ${secret}` : secret } : {};

/** A text of a server without its key, which it can repeat in an error. */
export const without = (secret, text) => secret ? text.replaceAll(secret, HIDDEN) : text;
