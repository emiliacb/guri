/**
 * How the outside reaches the gateway: HTTP, on a file that only the user who started it can open, and on a port when a UI is for
 * the browser or config.json says where to listen. How a request travels is only here: what each path does and who can reach it
 * is in paths.js and guri.js.
 *
 * A request is the route of a path, with what it takes in the query of a GET or in a JSON body otherwise, and the token of the
 * session in Authorization. The answer is JSON, and an error is { error } with its status. GET /events is a stream of server-sent
 * events: first `hello`, then every row that the person sees and `ready`, and from then on a row each time that one changes, by the
 * name of its list (`channel`, `agent`, `status`, `work`) and with `gone` when it is not there anymore, the `message` rows with
 * their id, and `notice`, `move` and `quit`. A screen that comes back says the last id that it got in Last-Event-ID, and gets what
 * it missed before `ready`. connect() in client.js is the other end.
 */
import { rmSync } from "node:fs";
import { join } from "node:path";
import { Fatal } from "./db.js";
import { need } from "./guri.js";
import { countsOf, readMachines, seenBy } from "./rows.js";
import { PORT, json, listen, serveWeb } from "./web.js";

export const SOCKET = "guri.sock"; // in the folder of the data
const BEAT_MS = 15_000; // a proxy closes a stream that says nothing
const MAX_PENDING = 10_000; // events that a screen has not read. One that slow connects again
const MISSED = 1_000; // how many messages a screen that comes back is given. After more it starts from now, and `last` in hello says so
const TAKEN = 500; // how many messages that changed, and how many that were taken back, it is told of

/**
 * @param {import("./guri.js").Guri} guri the only one working on its folder, so a socket file already there is from one that died
 * @returns {() => void} closes it
 */
export function serve(guri) {
  const streams = new Set(); // the ones of GET /events, each with its `id`, its `person`, its `session`, the rows it has in `sent`, the `last` message and the channel that it is `looking` at
  const encoder = new TextEncoder();
  let old = []; // the messages that changed or were taken back since the last time
  let queued;
  let opened = 0; // how many streams there were

  function forget(stream) {
    if (streams.delete(stream) && ![...streams].some(({ person }) => person === stream.person)) guri.attention.away.left(stream.person);
  }

  function write(stream, text) {
    try {
      stream.controller.enqueue(encoder.encode(text));
      if (stream.controller.desiredSize < -MAX_PENDING) close(stream);
    } catch { forget(stream); } // it went away
  }
  const send = (stream, event, data, id) => write(stream, `${id ? `id: ${id}\n` : ""}event: ${event}\ndata: ${typeof data === "string" ? data : JSON.stringify(data)}\n\n`);

  function close(stream) {
    forget(stream);
    try { stream.controller.close(); } catch {}
  }

  /** Sends to each stream the rows that changed since what it has, and the messages after its last one. */
  function flush(some = streams) {
    const people = new Map(); // what each one sees, once
    for (const stream of some) {
      const seen = people.get(stream.person) ?? people.set(stream.person, seenBy(guri, stream.person)).get(stream.person);
      for (const [event, rows] of Object.entries(seen.rows)) {
        const sent = stream.sent[event] ??= new Map();
        const texts = new Map(rows.map((row) => [row.id, JSON.stringify(row)]));
        const changed = rows.filter(({ id }) => sent.get(id) !== texts.get(id));
        for (const { id } of changed) send(stream, event, texts.get(id));
        if (event === "channel" && sent.size && changed.some(({ task }) => task)) for (const { path, tasks } of guri.paths.values()) if (tasks) send(stream, "refresh", { path });
        for (const id of sent.keys()) if (!texts.has(id)) send(stream, event, { id, gone: true });
        stream.sent[event] = texts;
      }
      for (const { id, channel } of old) if (id <= stream.last && seen.reads(channel)) send(stream, "message", seen.messages("m.id = ?", id)[0] ?? { id, channel, gone: true });
      for (const message of seen.messages("m.id > ?", stream.last)) send(stream, "message", { ...message, notify: guri.attention.tell(stream.person, message.id) }, message.id);
      stream.last = guri.lastId();
    }
  }

  guri.events = ({ person, screen }, { after }) => {
    const back = guri.lastId() - Number(after) <= MISSED; // the ids only grow
    const stream = { id: ++opened, person, session: screen.id, sent: {}, last: back ? Number(after) : guri.lastId() };
    const body = new ReadableStream({
      start(controller) {
        stream.controller = controller;
        send(stream, "hello", { person, owner: person === guri.owner(), master: guri.master(), screen: stream.id, last: stream.last });
        if (back) {
          const { reads, messages } = seenBy(guri, person);
          for (const message of messages("m.id IN (SELECT id FROM messages WHERE content -> '$.log' IS NOT NULL AND id <= ? ORDER BY id DESC LIMIT ?)", stream.last, TAKEN)) send(stream, "message", message);
          for (const { id, channel } of guri.sql("SELECT id, channel FROM messages WHERE content ->> '$.text' IS NULL AND author IN (SELECT id FROM agents WHERE model IS NULL) AND id <= ? ORDER BY id DESC LIMIT ?", stream.last, TAKEN)) if (reads(channel)) send(stream, "message", { id, channel, gone: true });
        }
        flush([stream]);
        send(stream, "ready", {});
        streams.add(stream);
      },
      cancel: () => forget(stream),
    });
    return new Response(body, { headers: { "content-type": "text/event-stream" } });
  };
  /** It is also when the person has seen the channel. A computer that sleeps with a channel open says nothing, so what arrives then is still new. */
  guri.look = (person, id, channel, message) => {
    const stream = [...streams].find((one) => one.id === id && one.person === person);
    if (!stream) throw new Fatal("you have no screen with that number", 404);
    stream.looking = channel;
    if (channel) guri.attention.see(person, channel, message);
  };
  guri.attention.isLooking = (person, channel) => [...streams].some((stream) => stream.person === person && stream.looking === channel);
  guri.onChange = (message) => {
    if (message) old.push(message);
    queued ??= setImmediate(() => {
      queued = undefined;
      if (old.length) countsOf(guri, true);
      flush();
      old = [];
    });
  };
  guri.onNotice = (channel, text, person) => {
    console.error(text);
    for (const stream of streams) if ((!person || person === stream.person) && (channel === undefined || guri.isIn(stream.person, guri.channelPath(channel) ?? ""))) send(stream, "notice", { channel, text });
  };
  // A screen says which channel it shows to nobody, so each one gets where it was asked from, and moves only if it is there.
  guri.onRefresh = (path) => { for (const stream of streams) send(stream, "refresh", { path }); };
  guri.onSettings = () => { for (const stream of streams) send(stream, "refresh", { path: "GET /settings" }); };
  guri.screens = (person, from) => [...streams].filter((stream) => stream.person === person).map((stream) => ({
    join: (to) => send(stream, "move", { from, to }),
    quit: () => send(stream, "quit", { from }),
  }));
  guri.sessions.onClose = (ids) => { for (const stream of streams) if (ids.includes(stream.session)) close(stream); };
  readMachines(guri);
  const beat = setInterval(() => { for (const stream of streams) write(stream, ": still here\n\n"); }, BEAT_MS);

  async function inputOf(request, url, params) {
    if (request.method === "GET") return { ...Object.fromEntries(url.searchParams), ...params };
    const body = await request.text();
    let given;
    try { given = body ? JSON.parse(body) : {}; } catch { throw new Fatal("the body has to be JSON", 400); }
    if (given === null || typeof given !== "object" || Array.isArray(given)) throw new Fatal("the body has to be an object", 400);
    return { ...given, ...params };
  }

  /** Runs the path of a request, if who asks can reach it: a guest is nobody, and the owner is the first person. */
  async function answer(request, address) {
    try {
      const url = new URL(request.url);
      const [path, match] = guri.routes.map(([route, path]) => [path, route.exec(`${request.method} ${url.pathname}`)]).find(([, match]) => match) ?? [];
      if (!path) throw new Fatal(`there is no ${request.method} ${url.pathname}`, 404);
      const found = guri.paths.get(path);
      const { by = "" } = found;
      const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
      const screen = token && guri.sessions.find(token);
      if (token && !screen) throw new Fatal("Log in again.", 401);
      const person = screen?.person;
      const can = by.includes("guest") || (person && guri.can(person, by));
      if (!can && !person) throw new Fatal("Log in first.", 401);
      if (!can) throw by.includes("owner") ? new Fatal("only the owner can do that", 403) : new Fatal(`there is no ${path}`, 404);
      const params = Object.fromEntries(Object.entries(match.groups ?? {}).map(([name, value]) => [name, decodeURIComponent(value)]));
      const input = { after: request.headers.get("last-event-id") ?? undefined, ...await inputOf(request, url, params) };
      need(found, input);
      guri.readConfig(); // it may have been edited by hand
      const output = await found.run(input, { person, screen, address });
      if (output instanceof Response) return output;
      return output instanceof Blob ? new Response(output) : json(typeof output === "string" ? { text: output } : output ?? {});
    } catch (error) {
      return json({ error: error.message, account: error.account }, error.status ?? 400);
    }
  }

  const socket = join(guri.dir, SOCKET);
  rmSync(socket, { force: true });
  const mask = process.umask(0o177); // the file is created already closed to everybody else
  const file = listen({ unix: socket }, answer);
  const proxies = () => guri.config.proxies ?? [];
  // Behind a proxy that config.json does not name, everybody comes from its address, and a stranger could make them all wait.
  const fromPort = (request, address) => answer(request, process.env.GURI_PROXIED && !proxies().length ? undefined : address);
  process.umask(mask);
  const stops = [() => clearInterval(beat), () => file.stop(true)];

  const page = guri.config.web === false ? undefined : [...guri.paths.values()].find(({ browser }) => browser);
  const address = process.env.GURI_LISTEN ?? guri.config.listen ?? (page && `127.0.0.1:${PORT}`);
  try {
    if (address) {
      const web = serveWeb({ listen: address, url: process.env.GURI_URL ?? guri.config.url, plugins: guri.plugins, page, api: fromPort, proxies });
      Object.assign(guri, { url: web.url, origins: web.origins });
      stops.push(web.stop);
    }
  } catch (error) { console.error(`The gateway does not listen on ${address}, only on its file: ${error.message}`); }
  return () => stops.forEach((stop) => stop());
}
