/**
 * The connections with the MCP servers. Each one opens the first time that it is needed, is shared by all the bots of its person, and closes
 * when nobody uses it for a while or when something goes wrong with it: the next time it opens again, and nothing tries on its own.
 */
import { Fatal, cut } from "guri";
import { checkLogin, optionsOf } from "./login.js";
import { fetchFor } from "./remote.js";
import { PLACE, accountOf, headersOf, lastingOf, saveSecret, secretOf, without } from "./secret.js";

const CONNECT_SECONDS = 60; // npx may have to download the server
const PROBE_SECONDS = 5; // for the first question, which old programs may leave without an answer
const FAR_PROBE_SECONDS = 20; // on the network that would be an error, and a server can need a while to wake up
const CALL_SECONDS = 120;
const GOODBYE_MS = 2_000;
const IDLE_MS = 10 * 60_000;
const MAX_PROBLEM = 600;
const QUIET = { debug() {}, info() {}, warn() {}, error() {}, log() {} }; // what the SDK would print can have what a server said

/** @typedef {{ id: string, who?: object, secret?: string, ready: Promise<object>, transport?: object, busy: number, timer?: Timer, dropped?: boolean }} Connection */
/** @type {Map<string, Connection>} by the folder of the data, the person, when its name was taken and the name */
const connections = new Map();
const idOf = ({ dir }, { person, removed, name }) => JSON.stringify([dir, person, removed, name]);

export const isOpen = (who, server) => connections.has(idOf(who, server));

async function transportOf(who, server, one) {
  const { secret } = one;
  if (server.command) return new (await import("./program.js")).Program({ command: server.command, env: { ...server.env, ...(secret && { [server.key]: secret }) } });
  const { StreamableHTTPClientTransport } = await import("./sdk.js");
  const account = accountOf(secret);
  if (secret && !account) return new StreamableHTTPClientTransport(new URL(server.url), { fetch: fetchFor(server.near), requestInit: { headers: headersOf(server, secret) } });
  checkLogin(who, server);
  return new StreamableHTTPClientTransport(new URL(server.url), optionsOf(who, server, account ?? {}, (next) => {
    one.secret = next;
    return saveSecret(one.who, server, next);
  }));
}

async function open(who, server, one) {
  const { Client } = await import("./sdk.js");
  const seconds = Math.min(CONNECT_SECONDS, server.seconds ?? CONNECT_SECONDS);

  async function connect(prior) {
    one.transport = await transportOf(who, server, one);
    if (one.dropped) throw new Fatal("it was closed while it opened");
    const client = new Client({ name: "guri", version: "1.0.0" }, { versionNegotiation: { mode: "auto", probe: { timeoutMs: Math.min(server.url ? FAR_PROBE_SECONDS : PROBE_SECONDS, seconds / 2) * 1_000 } }, logger: QUIET });
    try {
      await client.connect(one.transport, { timeout: seconds * 1_000, prior });
      return client;
    } catch (error) {
      one.transport.close().catch(() => {});
      throw error;
    }
  }
  return connect().catch((error) => {
    if (error.code !== "ERA_NEGOTIATION_FAILED" || one.dropped) throw error;
    return connect({ kind: "legacy" }); // some old ones end at the first question
  });
}

function connectionOf(who, server, secret) {
  const id = idOf(who, server);
  const known = connections.get(id);
  if (known && known.secret === secret) return known;
  if (known) drop(known); // its person changed the key
  /** @type {Connection} */
  const one = { id, secret, busy: 0 };
  connections.set(id, one);
  one.ready = open(who, server, one).then((client) => {
    client.onclose = () => drop(one);
    return client;
  });
  one.ready.catch(() => drop(one));
  return one;
}

/** Once: a transport that closes says it again, and that comes here. */
function drop(one) {
  if (one.dropped) return;
  one.dropped = true;
  clearTimeout(one.timer);
  if (connections.get(one.id) === one) connections.delete(one.id);
  const end = async () => {
    if (one.transport?.sessionId) await Promise.race([one.transport.terminateSession(), Bun.sleep(GOODBYE_MS)]).catch(() => {});
    await one.transport?.close();
  };
  end().catch(() => {});
}

export function close(who, server) {
  const one = connections.get(idOf(who, server));
  if (one) drop(one);
}

/** What went wrong, for a bot and its person. */
function explain(error, server, { transport = {}, secret }) {
  const keyless = server.url && !server.key && !secret && !["SdkError", "ProtocolError"].includes(error.name);
  const reasons = {
    401: !secret ? "it needs a key" : accountOf(secret) ? `it does not accept the login. Its person ends it ${PLACE}, and the next time guri asks for another one` : `it does not accept the key. Its person changes it ${PLACE}`,
    REQUEST_TIMEOUT: "it did not answer in time. If it was doing something it may have been done: check it before you do it again",
    CONNECTION_CLOSED: "it ended before it answered. If it was doing something it may have been done: check it before you do it again",
  };
  const said = without(secret, transport.trace ?? "").trim().slice(-MAX_PROBLEM);
  const problem = without(secret, transport.problem ?? reasons[error.status] ?? reasons[error.code] ?? error.message);
  return new Fatal(`the MCP server ${server.name}: ${cut(problem, MAX_PROBLEM)}${keyless ? ". If it takes a key instead of a login, add it with key" : ""}${said ? `\nThe last that it wrote: ${said}` : ""}`);
}

/**
 * Does something with a server, which opens if it was not.
 * @param {(client: object, options: object) => Promise<string>} work gets the client of the SDK and the options for its request, and returns a text, which never has the key
 */
export async function use(who, server, work, again = false) {
  const { signal } = who;
  const secret = await secretOf(who, server); // it can wait for the person to log in
  signal?.throwIfAborted();
  const lasting = server.url && !server.key ? await lastingOf(who) : who;
  const wasOpen = isOpen(who, server);
  const one = connectionOf(who, server, secret);
  one.who = lasting; // who asked last keeps the tokens that the server gives
  const stopped = new Promise((_, fail) => signal?.addEventListener("abort", () => fail(signal.reason)));

  clearTimeout(one.timer);
  one.busy++;
  try {
    const client = await Promise.race([one.ready, stopped]);
    const text = await work(client, { signal, timeout: (server.seconds ?? CALL_SECONDS) * 1_000 });
    return without(one.secret, without(secret, text)); // a login can change while it works
  } catch (error) {
    const { ProtocolError } = await import("./sdk.js");
    if (signal?.aborted) throw error;
    if (!ProtocolError.isInstance(error)) drop(one); // the server is well if it says itself what is wrong
    if (error.waiting) throw error;
    if (wasOpen && !again && error.status === 404) return use(who, server, work, true); // it forgot the session, so it did nothing
    throw explain(error, server, one);
  } finally {
    one.busy--;
    if (!one.busy && !one.dropped) {
      one.timer = setTimeout(() => drop(one), IDLE_MS);
      one.timer.unref();
    }
  }
}
