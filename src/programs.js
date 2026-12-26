/**
 * The programs that have the plugins, and how the gateway asks them for what they do: over HTTP, on a file of the folder of the data.
 * One has all the included plugins, and each plugin of the folder of the data has its own, away from the keys of the others.
 *
 * A request is POST /<plugin>/<function> with { input, who } in JSON, and the answer is what the function returns, or { error, fatal, badAccount }.
 * Closing the request stops the function. A program opens with the first request, and again with the next one if it died: that is an error
 * that can pass, so the bot asks again.
 */
import { rmSync } from "node:fs";
import { join } from "node:path";
import { Fatal } from "./db.js";

const MAX_BODY = 2 ** 30; // a step has all the images of its conversation

/** @param {import("./guri.js").Guri} guri */
export function createPrograms(guri) {
  const programs = new Map(); // where each one answers, or will
  const programOf = (plugin) => guri.plugins.isOwn(plugin) ? plugin : "";
  let started = 0;

  function start(name) {
    const { promise, resolve, reject } = Promise.withResolvers();
    const secrets = guri.secrets(({ plugin }) => plugin && programOf(plugin) !== name);
    // The name of the plugin is not in the one of the file, because the path of a socket fits in 104 characters.
    const program = Bun.spawn([process.execPath, ...(guri.plugins.packed ? [] : [join(import.meta.dir, "main.js")]), "run-plugins", `plugins-${started++}.sock`, "--dir", guri.dir], {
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
    /** Runs a function of a plugin, with what fits in JSON. */
    async ask(plugin, name, given, signal) {
      const { unix, token } = await me.open(plugin);
      const response = await fetch(`http://guri/${plugin}/${name}`, {
        unix, signal, method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(given),
        timeout: false, // Bun cuts at five minutes by default, and a model can say nothing for longer
      }).catch(() => { throw new Error(`the program of the plugin ${plugin} stopped before it answered`); });
      const output = await response.json();
      if (response.ok) return output;
      throw Object.assign(new (output.fatal ? Fatal : Error)(output.error), { badAccount: output.badAccount });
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
    unix,
    idleTimeout: 0, // Bun closes a connection that is silent for 10 s
    maxRequestBodySize: MAX_BODY,
    async fetch(request) {
      try {
        if (request.headers.get("authorization") !== `Bearer ${token}`) throw new Fatal("only the gateway can ask");
        const [, plugin, name] = new URL(request.url).pathname.split("/");
        const run = await plugins.functionOf(plugin, name);
        const { input, who } = await request.json();
        return Response.json(await run(input, { ...who, signal: request.signal }) ?? null);
      } catch (error) {
        return Response.json({ error: error.message, fatal: error instanceof Fatal, badAccount: error.badAccount }, { status: 500 });
      }
    },
  });
  return { unix, token };
}
