/**
 * The programs that have the plugins, and how the gateway asks them for what they do: over HTTP, on a file of the folder of the data.
 * One has all the included plugins, and each plugin of the folder of the data has its own, away from the keys of the others. A plugin
 * without "uses" is still imported in the gateway, except its providers.
 *
 * A request is POST /<plugin>/<function> with { input, who, gateway } in JSON, and the answer is what the function returns, or { error, fatal, badAccount }.
 * Closing the request stops the function. A program opens with the first request, and again with the next one if it died: that is an error
 * that can pass, so the bot asks again.
 *
 * In `gateway` there is where the plugin can ask for other paths while it does that one, and a pass: a token that says for whom, so the plugin
 * never does. With it the plugin reaches its own paths, the ones that its "uses" names if that person or bot can, and the one that it is
 * doing, which is then the one that it replaced. The pass ends with the request, and so does all that was asked with it.
 */
import { rmSync } from "node:fs";
import { join } from "node:path";
import { connect } from "./client.js";
import { Fatal } from "./db.js";
import { answer } from "./server.js";

const LIMITS = { idleTimeout: 0, maxRequestBodySize: 2 ** 30 }; // Bun closes a connection that is silent for 10 s, and a step has all the images of its conversation
const NEVER = /password|\/(invites|sessions)/; // what no plugin can ask for, whatever its "uses" says
let sockets = 0;
/** The name of the plugin is not in it, because the path of a socket fits in 104 characters. */
const newSocket = () => `plugins-${sockets++}.sock`;

/** @param {import("./guri.js").Guri} guri */
export function createPrograms(guri) {
  const programs = new Map(); // where each one answers, or will
  const programOf = (plugin) => guri.plugins.isOwn(plugin) ? plugin : "";
  const passes = new Map(); // what each one is for
  let gateway; // where the plugins ask

  /** Who asks with a pass, as answer() wants it. */
  function enter(token, found) {
    const pass = passes.get(token);
    if (!pass) throw new Fatal("only a plugin can ask here, while it does something", 403);
    const { who, one } = pass;
    const { path, plugin, replaces } = found;
    const before = path === one.path ? one.before : undefined;
    const { by = "", run } = before ?? found;
    const can = /plugin|guest/.test(by) || (who.person && guri.can(who.person, by)) || (who.tool && by.includes("bot"));
    // One that it replaced is not its own, or it would reach any path only by replacing it. One without a method was asked for by guri.
    const has = plugin === one.plugin && !replaces;
    const may = before ? can || !path.includes(" ") : can && one.uses?.includes(path);
    if (!has && (!may || NEVER.test(path))) throw new Fatal(`the plugin ${one.plugin} cannot ask for ${path}`, 403);
    return { who, run };
  }

  function open() {
    const unix = join(guri.dir, newSocket());
    rmSync(unix, { force: true });
    Bun.serve({ ...LIMITS, unix, fetch: (request) => answer(guri, request, enter) });
    return unix;
  }

  function start(name) {
    const { promise, resolve, reject } = Promise.withResolvers();
    const secrets = guri.secrets(({ plugin }) => plugin && programOf(plugin) !== name);
    const program = Bun.spawn([process.execPath, ...(guri.plugins.packed ? [] : [join(import.meta.dir, "main.js")]), "run-plugins", newSocket(), "--dir", guri.dir], {
      stdio: ["ignore", "inherit", "inherit"],
      env: Object.fromEntries(Object.entries(process.env).filter(([variable]) => !secrets.includes(variable))),
      ipc: resolve,
      onExit() {
        guard.kill();
        programs.delete(name);
        reject(new Error("the program of the plugins could not open"));
      },
    });
    // Its input closes however the gateway ends, and a program that never stops working would not know it.
    const guard = Bun.spawn(["sh", "-c", `read _; kill -9 ${program.pid}`], { stdin: "pipe", stdout: "ignore", detached: true });
    programs.set(name, promise);
    return promise;
  }

  const me = {
    /** @returns {Promise<{ unix: string, token: string }>} where the program of a plugin answers */
    open: async (plugin) => programs.get(programOf(plugin)) ?? start(programOf(plugin)),
    /**
     * Runs the function that does a path, with what fits in JSON.
     * @param {{ path: string, plugin: string, function: string, uses?: string[], before?: import("./guri.js").Path }} one
     * @param {object} facts what the plugin knows besides who asks
     */
    async ask(one, input, { person, starter, bot, tool, channel, ...more }, facts) {
      const { unix, token } = await me.open(one.plugin);
      const pass = crypto.randomUUID();
      const ended = new AbortController();
      const signal = AbortSignal.any([ended.signal, more.signal].filter(Boolean));
      const who = { person, starter, bot, tool, channel };
      passes.set(pass, { one, who: { ...more, ...who, signal } });
      try {
        const response = await fetch(`http://guri/${one.plugin}/${one.function}`, {
          unix, signal, method: "POST", headers: { authorization: `Bearer ${token}` },
          body: JSON.stringify({ input, who: { ...who, ...facts }, gateway: { unix: gateway ??= open(), token: pass } }),
          timeout: false, // Bun cuts at five minutes by default, and a model can say nothing for longer
        }).catch(() => { throw new Error(`the program of the plugin ${one.plugin} stopped in the middle`); });
        const output = await response.json();
        if (response.ok) return output;
        throw Object.assign(new (output.fatal ? Fatal : Error)(output.error), { badAccount: output.badAccount, status: response.status });
      } finally {
        passes.delete(pass);
        ended.abort();
      }
    },
  };
  return me;
}

/**
 * What a program does.
 * @param {import("./plugins.js").Plugins} plugins
 * @param {string} unix the file, which nobody else is using
 * @returns {{ unix: string, token: string }} what the gateway needs to ask. Nothing else can have the token
 */
export function servePlugins(plugins, unix) {
  const token = crypto.randomUUID();
  rmSync(unix, { force: true });
  Bun.serve({
    ...LIMITS,
    unix,
    async fetch(request) {
      try {
        if (request.headers.get("authorization") !== `Bearer ${token}`) throw new Fatal("only the gateway can ask");
        const [, plugin, name] = new URL(request.url).pathname.split("/");
        const run = await plugins.functionOf(plugin, name);
        const { input, who, gateway } = await request.json();
        const { call } = Object.assign(connect(gateway), { token: gateway.token });
        return Response.json(await run(input, { ...who, signal: request.signal, call: (path, more) => call(path.includes(" ") ? path : `POST /${path}`, more) }) ?? null);
      } catch (error) {
        return Response.json({ error: error.message, fatal: error instanceof Fatal || error.fatal, badAccount: error.badAccount }, { status: error.status ?? 400 });
      }
    },
  });
  return { unix, token };
}
