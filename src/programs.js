/**
 * The programs that have the plugins, and how the gateway asks them for what they do: over HTTP, on a file of the folder of the data.
 * One has all the included plugins, and each plugin of the folder of the data has its own, away from the keys of the others. The gateway
 * imports none of them.
 *
 * A request is POST /<plugin>/<function> with { input, file, who, gateway } in JSON, where `file` is the code of the plugin, and the answer is what the function returns, or { error, name, stack, fatal, badAccount }.
 * DELETE / with the pass in that header, or closing the request, stops the function, whose answer still counts: its `who.signal` ends with either,
 * and its `who.signal.stopped` only with the DELETE, so what has to go on while the gateway is closed can tell them apart. A program opens with the first request, and again with the next one if it died: that is an error
 * that can pass, so the bot asks again. An answer that is not JSON is passed on as it comes, and its request goes on until it ends: if its program stops in the middle, a stream of events ends, and anything else fails.
 *
 * In `gateway` there is where the plugin can ask for other paths while it does that one, and a pass: a token that says for whom, so the plugin
 * never does. With it the plugin reaches its own paths, the ones that its "uses" names if that person or bot can, and the one that it is
 * doing, which is then the one that it replaced. The pass ends with the request, and so does all that was asked with it. For what comes after,
 * like a browser that comes back from a login, pass/keep gives another one of the same person, which ends on its own.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { connect } from "./client.js";
import { isAlways, isOff, needsKey, ownOf } from "./config.js";
import { COMBINATION, RESERVED } from "./keys.js";
import { allows, leastOf } from "./roles.js";
import { Fatal } from "./db.js";
import { errorOf, own, wired } from "./errors.js";
import { answer } from "./server.js";
import { checkUserName } from "./username.js";

const LIMITS = { idleTimeout: 0, maxRequestBodySize: 2 ** 30 }; // Bun closes a connection that is silent for 10 s, and a step has all the images of its conversation
export const NEVER = /password|:id\/offer$|\/(hearers|role|members|invites|sessions|links|errors|plugins|drafts|encryption|reset$|restart$|username$|code$|owner$)/; // what no plugin can ask for, whatever its "uses" says
const FIXED = /^GET \/(agents|channels(\/:channel)?)$|^\S+ \/(config|errors|events|health|messages|name|paths|settings)\b|^login\//; // what it can ask for, but not replace: with it a person gets in, reads, writes and takes a plugin away
const HEARING = ["message/before", "message/offer"]; // all that one can ask for while it hears what a person wrote
const STOP_MS = 30_000; // what a function has to end after it is stopped, before its request is closed
const LATE_MS = 60_000; // that a person waits for the first answer to what their screen asks. An agent can be stopped, and a model can say nothing for longer
const LOOP_MS = 5_000; // for a program to hear that it has to stop, or it is in a loop
const KEEP_MS = 15 * 60_000; // more than the ten minutes that a login of another service lasts
const PAGE = "guri-page"; // the header of an answer that is not JSON, but a page for a browser
/** What opens guri again in another process. */
export const SELF = [process.execPath, ...(typeof FILES === "undefined" ? [join(import.meta.dir, "main.js")] : [])];
let sockets = 0;
/** The name of the plugin is not in it, because the path of a socket fits in 104 characters. */
const newSocket = () => `plugins-${sockets++}.sock`;

/** What a plugin has to know of the turn of a bot: whether it was a person who `asked`, or a plugin in their name, and whether who began it is `alone`, so nobody else reads the answer. */
function askedBy(guri, { tool, work, channel, starter }) {
  if (!tool || !work) return {};
  const row = work.rows.find(({ asks }) => asks);
  return {
    asked: row?.person ? row.content.asked ? "plugin" : "person" : undefined,
    alone: guri.chats.placesOf(channel).every((path) => guri.pair(path) && path.split("/").slice(0, 2).includes(starter)),
  };
}

/** Whether no plugin can say a path of the core again, not even its `by`. */
export const isFixed = (guri, path) => Object.hasOwn(guri.core, path) && (NEVER.test(path) || FIXED.test(path));
const told = new Set(); // the paths are read again with each look at the settings

const secretsOf = ({ plugin, secrets = [], key }) => [...[secrets].flat().map((name) => ({ plugin, name })), ...(key ? [{ plugin, name: key.env ?? "", key: key.name }] : [])];

/**
 * Puts in `paths`, which has the ones of the core, what the plugins do. Their functions run in their programs.
 * @param {import("./guri.js").Guri} guri
 * @returns the variables of the environment that only a plugin can read, with its plugin, also of the ones that are off or left out
 */
export function pluginPaths(guri, paths) {
  const config = guri.opened ?? guri.config;
  const hidden = [];
  function add({ path, plugin, function: name, when, ...facts }) {
    const { key } = facts;
    const [, agent] = path.match(/^agent\/([^/]+)\/ask$/) ?? [];
    if (agent && !guri.agent(agent) && !guri.exists(agent)) checkUserName(guri, agent); // or guri would not open
    const other = key && hidden.find((one) => one.plugin !== plugin && (one.key === key.name || (key.env && one.name === key.env)));
    if (other && guri.plugins.isOwn(other.plugin)) guri.plugins.leave(other.plugin, new Error(`the plugin ${plugin} asks for its key too`)); // nobody says whose it is
    if (other) throw new Fatal(`${path}, of the plugin ${plugin}, asks for a key of the plugin ${other.plugin}`);
    hidden.push(...secretsOf({ plugin, ...facts }));
    if (isFixed(guri, path)) { // without an error, which would leave the gateway closed, and after its secrets, which are still its own
      if (!told.has(`${plugin} ${path}`)) console.error(`the plugin ${plugin} cannot replace ${path}, so guri goes on with its own`);
      told.add(`${plugin} ${path}`);
      return;
    }
    if (!isAlways(path) && (isOff(plugin, config) || (when && !ownOf(when, config)))) return;
    const before = paths.get(path);
    if (!facts.help && !before?.help) throw new Fatal(`${path}, of the plugin ${plugin}, needs a "help" that says what it does in one sentence`);
    const { view, plus, shortcut, by, kind, paths: asked } = { ...before, ...facts };
    if ((view || plus) && !(allows("owner", by) && path.includes(" "))) throw new Fatal(`${path}, of the plugin ${plugin}, is ${view ? "a view" : "in the + of the field"}, so it needs a role in "by", like "member", and a route, like "GET /${plugin}"`);
    if (shortcut && !COMBINATION.test(shortcut)) throw new Fatal(`${path}, of the plugin ${plugin}, has a "shortcut" that is not a letter with the main key, like "main+shift+u"`);
    if (RESERVED.test(shortcut)) throw new Fatal(`${path}, of the plugin ${plugin}, has the "shortcut" ${shortcut}, which the system or a terminal needs to copy, paste, cut, undo, select all, write or close`);
    const missing = view && kind === "pages" ? ["list", "create", "save", "delete", "mark", "verify"].filter((one) => !asked?.[one]) : [];
    if (missing.length) throw new Fatal(`${path}, of the plugin ${plugin}, is a view of pages, so it needs in "paths" what the screens ask for them, like the one of the plugin wiki: ${missing.join(", ")}`);
    const run = async (input, who = {}) => guri.programs.ask({ path, plugin, function: name, uses: facts.uses, before }, input, who, { key: key && guri.keys[key.name], settings: ownOf(when ?? plugin, guri.config) ?? ownOf(when ?? plugin, guri.opened ?? {}), dir: guri.dir, owner: guri.owner(), url: guri.url, origins: guri.origins }).catch((error) => { throw guri.errors.note(error, { path, plugin, who }); });
    if (!name && !before) throw new Fatal(`${path}, of the plugin ${plugin}, needs the "function" that does it`);
    paths.set(path, { ...before, ...facts, ...(key && !needsKey({ plugin, when, key }, config) ? { key: undefined } : {}), path, plugin, function: name, replaces: Boolean(before), run: name ? run : before.run });
  }
  for (const one of guri.plugins.paths()) {
    try { add(one); } catch (error) {
      guri.plugins.leave(one.plugin, error);
      break; // guri.js reads them again
    }
  }
  return [...hidden, ...guri.plugins.leftPaths().flatMap(secretsOf)];
}

/** @param {import("./guri.js").Guri} guri */
export function createPrograms(guri) {
  const programs = new Map(); // where each one answers, or will
  const processes = new Map();
  const programOf = (plugin) => guri.plugins.isOwn(plugin) ? plugin : "";
  const passes = new Map(); // what each one is for
  let gateway; // where the plugins ask

  /** Who asks with a pass, as answer() wants it. */
  function enter(token, found) {
    const pass = passes.get(token);
    if (!pass) throw new Fatal("only a plugin can ask here, while it does something", 403);
    const { one } = pass;
    // Not for the session of a screen: what a person began there goes on after they close it. A new session can have the id of one that was closed.
    if (pass.who.screen?.outside && !guri.sql("SELECT 1 FROM sessions WHERE id = ? AND created = ?", pass.who.screen.id, pass.who.screen.created).length) throw new Fatal("that session was logged out", 401);
    const who = { ...pass.who, plugin: one.plugin, pass: token };
    const { path, plugin, replaces } = found;
    if (who.heard && !HEARING.includes(path)) throw new Fatal(`while it hears a message, the plugin ${one.plugin} can only ask for ${HEARING.join(" and ")}`, 403);
    const before = path === one.path ? one.before : undefined;
    const { by = "", run } = before ?? found;
    // For a bot it can also do what the person behind the turn can.
    const can = by.split(" ").includes("plugin") || guri.can(who, by) || guri.can({ person: who.tool ? who.starter ?? who.person : who.person }, by);
    // One that it replaced is not its own, or it would reach any path only by replacing it. One without a method was asked for by guri.
    const has = plugin === one.plugin && !replaces;
    const may = before ? can || !path.includes(" ") : can && one.uses.includes(path);
    if (!can && one.uses.includes(path) && !NEVER.test(path) && leastOf(by)) throw new Fatal(`only ${leastOf(by)} can do that`, 403);
    if (!has && (!may || NEVER.test(path))) throw new Fatal(`the plugin ${one.plugin} cannot ask for ${path}${!before && can && !NEVER.test(path) ? ': write it in "uses", in the "about" of its plugin.json' : ""}`, 403);
    return { who, run: who.heard ? guri.core[path].run : run }; // one that replaced it would get what was said
  }

  function open() {
    const unix = join(guri.dir, newSocket());
    rmSync(unix, { force: true });
    Bun.serve({ ...LIMITS, unix, fetch: (request) => answer(guri, request, enter) });
    return unix;
  }

  function start(name) {
    const { promise, resolve, reject } = Promise.withResolvers();
    const secrets = guri.secrets(({ plugin }) => programOf(plugin) !== name);
    const program = Bun.spawn([...SELF, "run-plugins", newSocket(), "--dir", guri.dir], {
      stdio: ["ignore", "inherit", "inherit"],
      env: Object.fromEntries(Object.entries(process.env).filter(([variable]) => !secrets.includes(variable))),
      ipc: ({ failed, ...place }) => failed ? guri.errors.note(errorOf(failed)) : resolve(place),
      onExit() {
        guard.kill();
        if (programs.get(name) === promise) programs.delete(name);
        reject(Object.assign(own(new Error("the program of the plugins could not open")), { stopped: true }));
      },
    });
    // Its input closes however the gateway ends, and a program that never stops working would not know it. The others have a second to end what they opened.
    const guard = Bun.spawn(["sh", "-c", `read _; sleep 1; kill -9 ${program.pid}`], { stdin: "pipe", stdout: "ignore", stderr: "ignore", detached: true });
    programs.set(name, promise);
    processes.set(name, () => { program.kill(); guard.stdin.end(); }); // a loop does not hear the first, and the guard ends it
    return promise;
  }

  const me = {
    lateMs: LATE_MS,
    /** @returns {Promise<{ unix: string, token: string }>} where the program of a plugin answers */
    open: async (plugin, name = programOf(plugin)) => programs.get(name) ?? start(name),
    /** The next request to a plugin of the folder of the data opens its program again, which reads its files again. */
    forget(plugin) {
      processes.get(plugin)?.();
      programs.delete(plugin);
    },
    /** @returns the names of the functions of a file, loaded in a program of its own */
    async check(plugin, file) {
      const name = `check of ${plugin}`;
      try {
        const { unix, token } = await me.open(plugin, name);
        const response = await fetch(`http://guri/?${new URLSearchParams({ file })}`, { unix, headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5_000) }).catch(() => { throw new Fatal("its code did not end loading"); });
        const output = await response.json();
        if (!response.ok) throw Object.assign(new Fatal(output.error), { stack: output.stack });
        return output;
      } finally { me.forget(name); }
    },
    /** Another pass for who has this one, that does not end with the request. */
    keep(token) {
      const { one, who: { signal, work, ...who }, kept } = passes.get(token);
      if (kept) throw new Fatal("that pass is already one that lasts", 403);
      const pass = crypto.randomUUID();
      passes.set(pass, { one, who, kept: true });
      setTimeout(() => passes.delete(pass), KEEP_MS).unref();
      return pass;
    },
    /**
     * Runs the function that does a path, with what fits in JSON.
     * @param {{ path: string, plugin: string, function: string, uses?: string[], before?: import("./guri.js").Path }} one
     * @param {object} facts what the plugin knows besides who asks
     */
    async ask(one, input, { person, starter, bot, tool, channel, address, screen, ...more }, facts) {
      const { unix, token } = await me.open(one.plugin);
      const pass = crypto.randomUUID();
      const ended = new AbortController();
      const signal = AbortSignal.any([ended.signal, more.signal].filter(Boolean));
      more.signal?.throwIfAborted();
      let late;
      const stop = () => {
        fetch("http://guri/", { unix, method: "DELETE", headers: { authorization: `Bearer ${token}`, pass } }).catch(() => {});
        late = setTimeout(() => ended.abort(), STOP_MS).unref(); // if it goes on, it is left behind
      };
      more.signal?.addEventListener("abort", stop);
      const { removed: last, since } = guri.sessions.accessOf(starter ?? person);
      const holder = (starter ?? person) && guri.holderOf(starter ?? person);
      const removed = "removed" in more ? more.removed : last; // what somebody began before they were removed never goes on as who has their name now
      const who = { person, starter, bot, tool, channel, host: more.host, wrote: more.wrote, address, screen: screen && { id: screen.id, created: screen.created, outside: screen.outside } }; // never its token
      passes.set(pass, { one, who: { ...more, ...who, holder, removed, signal } });
      const slow = screen && one.path.includes(" ") && setTimeout(() => {
        ended.abort(own(new Error(`the plugin ${one.plugin} did not answer in ${me.lateMs / 1_000} s`)));
        fetch("http://guri/", { unix, method: "DELETE", headers: { authorization: `Bearer ${token}`, pass }, signal: AbortSignal.timeout(LOOP_MS) }).catch(() => me.forget(programOf(one.plugin)));
      }, me.lateMs);
      const stopped = () => { throw ended.signal.aborted ? ended.signal.reason : Object.assign(own(new Error(`the program of the plugin ${one.plugin} stopped in the middle`)), { stopped: true }); };
      let lasts = false; // an answer that is passed on keeps its pass while it is read
      const through = (body, isEvents) => {
        const reader = body.getReader();
        const over = () => {
          setTimeout(() => passes.delete(pass), STOP_MS).unref(); // the plugin can still say that it ended
          ended.abort();
        };
        return new ReadableStream({
          async pull(to) {
            const { done, value, error } = await reader.read().catch((error) => ({ done: true, error }));
            if (!done) return to.enqueue(value);
            if (error && !isEvents) to.error(error); // or half a file would look like a whole one
            else to.close();
            over();
          },
          cancel: over,
        });
      };
      try {
        const response = await fetch(`http://guri/${one.plugin}/${one.function}`, {
          unix, signal: ended.signal, method: "POST", headers: { authorization: `Bearer ${token}`, pass },
          body: JSON.stringify({ input, file: guri.plugins.fileOf(one.plugin), who: { ...who, ...facts, holder, removed, out: since === Infinity || undefined, ...askedBy(guri, { tool, work: more.work, channel, starter }) }, gateway: { unix: gateway ??= open(), token: pass } }),
          redirect: "manual", // it is for the browser
          timeout: false, // Bun cuts at five minutes by default, and a model can say nothing for longer
        }).catch(stopped);
        if (response.headers.has(PAGE)) {
          clearTimeout(slow);
          response.headers.delete(PAGE);
          if (!response.body) return new Response(null, response);
          lasts = true;
          return new Response(through(response.body, response.headers.get("content-type") === "text/event-stream"), response);
        }
        const output = await response.json().catch(stopped);
        if (response.ok) return output;
        more.signal?.throwIfAborted();
        throw Object.assign(output.fatal ? new Fatal(output.error) : errorOf({ ...output, message: output.error }), { kept: output.kept, badAccount: output.badAccount, crowded: output.crowded, status: output.status });
      } finally {
        clearTimeout(late);
        clearTimeout(slow);
        more.signal?.removeEventListener("abort", stop);
        if (!lasts) {
          passes.delete(pass);
          ended.abort();
        }
      }
    },
  };
  return me;
}

/** What ends the request that a piece of code began in, for an error that nobody catches: without it, who asked would wait forever. It gives if the request was still going on. */
export const asking = new AsyncLocalStorage();

/**
 * What a program does.
 * @param {string} unix the file, which nobody else is using
 * @returns {{ unix: string, token: string }} what the gateway needs to ask. Nothing else can have the token
 */
export function servePlugins(unix) {
  const token = crypto.randomUUID();
  const running = new Map(); // what stops each request, by its pass
  rmSync(unix, { force: true });
  Bun.serve({
    ...LIMITS,
    unix,
    async fetch(request) {
      try {
        if (request.headers.get("authorization") !== `Bearer ${token}`) throw new Fatal("only the gateway can ask");
        if (request.method === "DELETE") {
          running.get(request.headers.get("pass"))?.abort();
          return Response.json({});
        }
        const { pathname, searchParams } = new URL(request.url);
        if (request.method === "GET") return Response.json(Object.entries(await import(searchParams.get("file"))).flatMap(([name, one]) => typeof one === "function" ? [name] : []));
        const [, plugin, name] = pathname.split("/");
        const pass = request.headers.get("pass");
        const stopped = new AbortController();
        const broken = Promise.withResolvers();
        const breaks = (error) => {
          if (!running.has(pass)) return false;
          broken.reject(error);
          stopped.abort(); // or a bridge that opens again would listen twice
          return true;
        };
        running.set(pass, stopped); // before any await, or a stop that comes meanwhile is lost
        try {
          const { input, file, who, gateway } = await request.json();
          const { [name]: run } = await import(file);
          if (typeof run !== "function") throw new Fatal(`the plugin ${plugin} does not export ${name}`);
          stopped.signal.throwIfAborted();
          const call = (path, more, token = gateway.token) => Object.assign(connect(gateway), { token }).call(path.includes(" ") ? path : `POST /${path}`, more);
          const whole = { ...who, signal: Object.assign(AbortSignal.any([request.signal, stopped.signal]), { stopped: stopped.signal }), call };
          const output = await Promise.race([broken.promise, asking.run(breaks, async () => run(input, whole))]);
          if (!(output instanceof Response)) return Response.json(output ?? null);
          output.headers.set(PAGE, "1");
          return output;
        } finally { running.delete(pass); }
      } catch (error) {
        const { message, ...where } = wired(error);
        return Response.json({ error: message, ...where, kept: error.kept, fatal: error instanceof Fatal || error.fatal, badAccount: error.badAccount, crowded: error.crowded }, { status: error.status ?? 500 });
      }
    },
  });
  return { unix, token };
}
