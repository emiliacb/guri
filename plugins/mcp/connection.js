/**
 * The connections with the MCP servers. Each one opens the first time that it is needed, is shared by all the bots of its person, and closes
 * when nobody uses it for a while or when something goes wrong with it: the next time it opens again, and nothing tries on its own.
 */
import { Fatal, cut } from "guri";

const CONNECT_SECONDS = 60; // npx may have to download the server
const PROBE_SECONDS = 5; // for the first question, which old programs may leave without an answer
const FAR_PROBE_SECONDS = 20; // on the network that would be an error, and a server can need a while to wake up
const CALL_SECONDS = 120;
const GOODBYE_MS = 2_000;
const IDLE_MS = 10 * 60_000;
const MAX_PROBLEM = 600;
const QUIET = { debug() {}, info() {}, warn() {}, error() {}, log() {} }; // what the SDK would print can have what a server said

/** @typedef {{ id: string, ready: Promise<object>, transport?: object, busy: number, timer?: Timer, dropped?: boolean }} Connection */
/** @type {Map<string, Connection>} by the folder of the data, the person and the name */
const connections = new Map();
const idOf = ({ dir }, { person, name }) => JSON.stringify([dir, person, name]);

export const isOpen = (who, server) => connections.has(idOf(who, server));

async function transportOf(server) {
  if (server.command) return new (await import("./program.js")).Program(server);
  const [{ StreamableHTTPClientTransport }, { fetchFor }] = await Promise.all([import("./sdk.js"), import("./remote.js")]);
  return new StreamableHTTPClientTransport(new URL(server.url), { fetch: fetchFor(server.near) });
}

async function open(server, one) {
  const { Client } = await import("./sdk.js");
  const seconds = Math.min(CONNECT_SECONDS, server.seconds ?? CONNECT_SECONDS);

  async function connect(prior) {
    one.transport = await transportOf(server);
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

function connectionOf(who, server) {
  const id = idOf(who, server);
  const known = connections.get(id);
  if (known) return known;
  /** @type {Connection} */
  const one = { id, busy: 0 };
  connections.set(id, one);
  one.ready = open(server, one).then((client) => {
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
function explain(error, server, { transport = {} }) {
  const reasons = {
    REQUEST_TIMEOUT: "it did not answer in time. If it was doing something it may have been done: check it before you do it again",
    CONNECTION_CLOSED: "it ended before it answered. If it was doing something it may have been done: check it before you do it again",
  };
  const said = transport.trace?.trim();
  return new Fatal(`the MCP server ${server.name}: ${cut(transport.problem ?? reasons[error.code] ?? error.message, MAX_PROBLEM)}${said ? `\nThe last that it wrote: ${said}` : ""}`);
}

/**
 * Does something with a server, which opens if it was not.
 * @param {(client: object, options: object) => Promise<any>} work gets the client of the SDK and the options for its request
 */
export async function use(who, server, work, again = false) {
  const wasOpen = isOpen(who, server);
  const one = connectionOf(who, server);
  const { signal } = who;
  const stopped = new Promise((_, fail) => signal?.addEventListener("abort", () => fail(signal.reason)));

  clearTimeout(one.timer);
  one.busy++;
  try {
    const client = await Promise.race([one.ready, stopped]);
    return await work(client, { signal, timeout: (server.seconds ?? CALL_SECONDS) * 1_000 });
  } catch (error) {
    const { ProtocolError } = await import("./sdk.js");
    if (signal?.aborted) throw error;
    if (!ProtocolError.isInstance(error)) drop(one); // the server is well if it says itself what is wrong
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
