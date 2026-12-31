/**
 * How the outside reaches the gateway: HTTP, on a file that only the user who started it can open, and on a port when a UI is for
 * the browser or config.json says where to listen. How a request travels is only here: what each path does and who can reach it
 * is in paths.js and guri.js.
 *
 * A request is the route of a path, with what it takes in the query of a GET or in the body otherwise, in JSON or as a form, and the token of the
 * session in Authorization. The answer is JSON, and an error is { error } with its status. GET /events is a stream of server-sent
 * events: first `hello`, with the time there in `now`, then every row that the person sees and `ready`, and from then on what changed in a row, by the
 * name of its list (`channel`, `agent`, `work`), with the fields that it lost in `without`, and with `gone` when it is not there anymore, the `message` rows with
 * their id, and `notice`, `move` and `quit`. A screen that comes back says the last id that it got in Last-Event-ID, with the `at` of
 * that message after a colon, and gets what it missed before `ready`. If that message is not there, or is another one, the data is not
 * the one that it knew, as when a copy is put back: `other` in `hello` says it, and nothing that the screen has is good. connect() in client.js is the other end.
 */
import { rmSync } from "node:fs";
import { join } from "node:path";
import { Fatal } from "./db.js";
import { isExpected, saidOf } from "./errors.js";
import { need } from "./guri.js";
import { pushesOf } from "./pushes.js";
import { allows, leastOf } from "./roles.js";
import { seenBy } from "./rows.js";
import { PORT, json, listen, serveWeb } from "./web.js";

export const SOCKET = "guri.sock"; // in the folder of the data
const BEAT_MS = 15_000; // a proxy closes a stream that says nothing
const MAX_PENDING = 10_000; // events that a screen has not read. One that slow connects again
const MISSED = 1_000; // how many messages a screen that comes back is given. After more it starts from now, and `last` in hello says so
const TAKEN = 500; // how many messages that changed, and how many that were deleted, it is told of
const PORT_MS = 1_000; // between two tries of a port that another program has

/** What changed in a row since what a stream has of it. createJoin() in client.js puts it together. */
function changesOf(old, text) {
  const [before, now] = [old, text].map((one) => JSON.parse(one));
  const changed = Object.entries(now).filter(([field, value]) => field === "id" || JSON.stringify(value) !== JSON.stringify(before[field]));
  const without = Object.keys(before).filter((field) => !(field in now));
  return { ...Object.fromEntries(changed), ...(without.length && { without }) };
}

/**
 * The screens that are open, and what they are told. Until a gateway opens there are none.
 * @param {import("./guri.js").Guri} guri
 */
export function createScreens(guri) {
  const streams = new Set(); // the ones of GET /events, each with its `id`, its `person`, its `session`, the rows it has in `sent`, the `last` message and the channel that it is `looking` at
  const encoder = new TextEncoder();
  let changes = []; // the messages that changed or were deleted since the last time
  let queued;
  let opened = 0; // how many streams there were
  const began = Date.now();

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
  const tell = (event, data, to = () => true) => { for (const stream of streams) if (to(stream)) send(stream, event, data); };

  function close(stream) {
    forget(stream);
    try { stream.controller.close(); } catch {}
  }

  /** Sends to each stream the rows that changed since what it has, the messages that changed or were deleted, and the ones after its last one. */
  function flush(some, changed) {
    if (![...some].length) return;
    const old = [...changed, ...guri.quotes.of(changed)];
    const people = new Map(); // what each one sees, once
    for (const stream of some) {
      const seen = people.get(stream.person) ?? people.set(stream.person, seenBy(guri, stream.person)).get(stream.person);
      for (const [event, rows] of Object.entries(seen.rows)) {
        const sent = stream.sent[event] ??= new Map();
        const texts = new Map(rows.map((row) => [row.id, JSON.stringify(row)]));
        const news = rows.filter(({ id }) => sent.get(id) !== texts.get(id));
        for (const { id } of news) send(stream, event, sent.has(id) ? changesOf(sent.get(id), texts.get(id)) : texts.get(id));
        if (event === "channel" && sent.size && news.some(({ progress }) => progress)) for (const { path, chats } of guri.paths.values()) if (chats) send(stream, "refresh", { path });
        for (const id of sent.keys()) if (!texts.has(id)) send(stream, event, { id, gone: true });
        stream.sent[event] = texts;
      }
      for (const { id, channel } of old) if (id <= stream.last && seen.reads(channel)) send(stream, "message", seen.messages("m.id = ?", id)[0] ?? { id, channel, gone: true });
      const news = seen.messages("m.id > ?", stream.last);
      const { told = 0 } = news.length ? pushesOf(guri).find(({ id }) => id === stream.session) ?? {} : {}; // it was told of those while it was closed
      for (const message of news) send(stream, "message", { ...message, notify: message.id > told ? guri.attention.tell(stream.person, message.id) : undefined }, message.id);
      stream.last = guri.lastId();
    }
  }

  /** The stream of GET /events. */
  function events({ person, screen }, { after }) {
    const atOf = (id) => guri.sql("SELECT at FROM messages WHERE id = ?", id)[0]?.at;
    const [known, at] = String(after).split(":").map(Number);
    const other = at !== undefined && atOf(known) !== at;
    const back = !other && known <= guri.lastId() && guri.lastId() - known <= MISSED;
    const stream = { id: ++opened, person, session: screen.id, sent: {}, last: back ? known : guri.lastId() };
    const missed = back ? guri.sql(`
      SELECT * FROM (SELECT id, channel FROM messages WHERE log IS NOT NULL AND id <= $last ORDER BY id DESC LIMIT $most) UNION ALL
      SELECT * FROM (SELECT id, channel FROM messages WHERE content ->> '$.text' IS NULL AND author IN (SELECT name FROM agents WHERE model IS NULL) AND id <= $last ORDER BY id DESC LIMIT $most)`, { last: stream.last, most: TAKEN }) : [];
    const body = new ReadableStream({
      start(controller) {
        stream.controller = controller;
        send(stream, "hello", { person, holder: guri.holderOf(person), names: guri.renamedAt() || undefined, role: guri.people.roleOf(person), master: guri.master(), screen: stream.id, began, last: stream.last, at: atOf(stream.last), now: Date.now(), other: other || undefined, name: guri.config.server?.name });
        flush([stream], missed);
        send(stream, "ready", {});
        streams.add(stream);
      },
      cancel: () => forget(stream),
    });
    return new Response(body, { headers: { "content-type": "text/event-stream" } });
  }

  guri.sessions.onClose = (ids) => { for (const stream of streams) if (ids.includes(stream.session)) close(stream); };
  return {
    events,
    /** A screen says what it has in front of the person, and then they have seen the channel. A computer that sleeps with a channel open says nothing, so what arrives then is still new. */
    look(person, id, channel, message) {
      const stream = [...streams].find((one) => one.id === id && one.person === person);
      if (!stream) throw new Fatal("you have no screen with that number", 404);
      stream.looking = channel;
      if (channel) guri.attention.see(person, channel, message);
    },
    /** @type {(old?: { id: number, channel: number }) => void} there is something new to show, with the message that the screens may already have if it changed or was deleted */
    onChange(message) {
      if (message) changes.push(message);
      queued ??= setImmediate(() => {
        const now = changes;
        [queued, changes] = [undefined, []]; // first, or one that fails would fail again with each change
        flush(streams, now);
      });
    },
    /** @type {(channel: number | undefined, text: string, person?: string) => void} something went wrong in a channel and there is no message about it, with the only person who can know it if it is not for all */
    onNotice(channel, text, person) {
      console.error(text);
      tell("notice", { channel, text }, (stream) => (person ? person === stream.person : channel !== undefined || !guri.people.isGuest(stream.person)) && (channel === undefined || guri.isIn(stream.person, guri.channelPath(channel) ?? "")));
    },
    /** What a view returns is not the same anymore. */
    onRefresh: (path) => tell("refresh", { path }),
    /** What GET /settings gives to somebody is not the same anymore. */
    onSettings: () => tell("refresh", { path: "GET /settings", name: guri.config.server?.name }),
    /**
     * The ones that a person has open. A screen says which channel it shows to nobody, so each one gets where it was asked from, and moves only if it is there.
     * @type {(person: string, from?: number) => Screen[]}
     */
    screens: (person, from) => [...streams].filter((stream) => stream.person === person).map((stream) => ({
      looking: stream.looking,
      session: stream.session,
      join: (to) => send(stream, "move", { from, to }),
      quit: () => send(stream, "quit", { from }),
    })),
    beat() { for (const stream of streams) write(stream, ": still here\n\n"); },
  };
}

function decoded(part) {
  try { return decodeURIComponent(part); } catch { throw new Fatal("the address is not well encoded: write a % as %25", 400); }
}

async function inputOf(request, url, params) {
  if (request.method === "GET") return { ...Object.fromEntries(url.searchParams), ...params };
  const body = await request.text();
  const isForm = request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded") && /^\w+=/.test(body); // curl says the same type of any JSON
  let given;
  try { given = isForm ? Object.fromEntries(new URLSearchParams(body)) : body ? JSON.parse(body) : {}; } catch { throw new Fatal("the body has to be JSON", 400); }
  if (given === null || typeof given !== "object" || Array.isArray(given)) throw new Fatal("the body has to be an object", 400);
  return { ...given, ...params };
}

/**
 * Runs the path of a request. One without a method is asked for as POST /<its name>, which only a plugin can do.
 * @param {import("./guri.js").Guri} guri
 * @param {Request} request
 * @param {(token: string | undefined, found: import("./guri.js").Path) => { who: import("./guri.js").Who, run?: Function }} enter who asks with
 *   that token, and what to run if it is not the path. It throws if they cannot reach it
 */
export async function answer(guri, request, enter) {
  const asked = {};
  try {
    const url = new URL(request.url);
    const wanted = `${request.method} ${url.pathname}`;
    const bare = wanted.replace("POST /", "");
    const [route, match] = Object.hasOwn(guri.core, bare) ? [bare] // before the routes, or one of a plugin could get in front of login/check
      : guri.routes.map(([route, path]) => [path, route.exec(wanted)]).find(([, match]) => match) ?? [];
    const found = guri.paths.get(route ?? bare);
    if (!found) throw new Fatal(`there is no ${wanted}`, 404);
    Object.assign(asked, { path: found.path, plugin: found.plugin });
    const { who, run = found.run } = enter(request.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1], found);
    const params = Object.fromEntries(Object.entries(match?.groups ?? {}).filter(([, value]) => value !== ":").map(([name, value]) => [name, decoded(value)]));
    asked.who = who;
    const input = { after: request.headers.get("last-event-id") ?? undefined, ...await inputOf(request, url, params) };
    need(found, input, who.tool);
    guri.readConfig(); // it may have been edited by hand
    const output = await run(input, who);
    if (output instanceof Response) return output;
    return output instanceof Blob ? new Response(output) : json(typeof output === "string" ? { text: output } : output ?? {});
  } catch (error) {
    return refused(guri, error, asked);
  }
}

/** The answer to who asked for what failed. What nobody expected is kept for the owner, and is a 500. */
function refused(guri, error, asked) {
  guri.errors.note(error, asked);
  const isFatal = isExpected(error);
  return json({ error: asked.who?.tool ? error.message : saidOf(error), kept: error.kept, account: error.account, needs: error.needs, join: error.join, badAccount: error.badAccount, fatal: isFatal || undefined }, error.status ?? (isFatal ? 400 : 500));
}

/**
 * @param {import("./guri.js").Guri} guri the only one working on its folder, so a socket file already there is from one that died
 * @returns {() => void} closes it
 */
export function serve(guri) {
  const beat = setInterval(guri.beat, BEAT_MS);

  /** With the token of a session, or without one, who is nobody. */
  const reply = (request, address) => answer(guri, request, (token, { path, plugin, by = "" }) => {
    if (!path.includes(" ")) throw new Fatal(`there is no POST /${path}`, 404);
    const screen = token && guri.sessions.find(token);
    if (token && !screen) throw new Fatal("Log in again.", 401);
    if (screen?.only && screen.only !== plugin) throw new Fatal(`that token is only for the plugin ${screen.only}`, 403);
    const person = screen?.person;
    const can = guri.can({ person }, by);
    if (!can && !person) throw new Fatal("Log in first.", 401);
    if (!can) throw allows("owner", by) ? new Fatal(`only ${leastOf(by)} can do that`, 403) : new Fatal(`there is no ${path}`, 404);
    return { who: { person, screen, address } };
  });
  const failed = (error) => refused(guri, error, { path: "the web" });

  const socket = join(guri.dir, SOCKET);
  rmSync(socket, { force: true });
  const mask = process.umask(0o177); // the file is created already closed to everybody else
  const file = listen({ unix: socket }, reply, undefined, failed);
  const proxies = () => guri.config.server?.proxies ?? [];
  process.umask(mask);
  const stops = [() => clearInterval(beat), () => file.stop(true)];

  const hasWeb = guri.config.server?.web !== false;
  const page = hasWeb ? [...guri.paths.values()].find(({ browser }) => browser) : undefined;
  const safe = hasWeb ? guri.plugins.builtIn() : undefined;
  const address = process.env.GURI_LISTEN ?? guri.config.server?.listen ?? ((page ?? safe) && `127.0.0.1:${PORT}`);
  /** While another program has the port, it goes on without it and tries again, or the page would not answer until the next time it is opened. */
  function listenOnPort(waited) {
    try {
      const web = serveWeb({ listen: address, url: process.env.GURI_URL ?? guri.config.server?.url, plugins: guri.plugins, page, safe, api: reply, proxies, failed });
      Object.assign(guri, { url: web.url, origins: web.origins });
      stops[2] = web.stop;
      if (waited) console.log(`The gateway listens on ${address} now.`);
    } catch (error) {
      if (!waited) console.error(`The gateway does not listen on ${address}, only on its file: ${error.message}`);
      if (error.code !== "EADDRINUSE") return;
      const again = setTimeout(listenOnPort, PORT_MS, true);
      stops[2] = () => clearTimeout(again);
    }
  }
  if (address) listenOnPort();
  return () => stops.forEach((stop) => stop());
}
