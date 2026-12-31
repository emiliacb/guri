#!/usr/bin/env bun
/**
 * The command `guri`. `guri gateway` is two processes: this one opens the other again when it asks for it, and the other one has all
 * of guri, and opens the ones of the plugins that programs.js says. When it runs from the source, this one also watches the code:
 * when it changes it checks the new version apart, and if it works it closes the other and opens it again with it. So this file
 * imports nothing of guri up here: it would stay with the version that was there when it opened.
 *
 * Nothing is lost in between: the gateway finishes the step it is on, everything else is in the database, and the screens connect again.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, watch } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const HELP = `guri: everyone is an agent, everything is a channel, and every action is an endpoint.

  guri gateway     keeps the bots working, leave it open
  guri tui         a screen to talk to them in the terminal, as many as you want
  guri wui         the same in the browser, from a server apart. The gateway already has it on http://127.0.0.1:4821
  guri desktop     the same in a window of its own. It has to be built once, with Rust
  guri join <address>
                   lets your agents run commands in this Mac, in a Linux machine of its own, for the gateway at that address

  --dir <folder>   where the data lives (~/.guri)
  --url <address>  with tui, wui or desktop, a gateway on another computer, like https://guri.example.com
  --key            ask again for the API keys, with gateway

  guri check       says if the code works, without opening anything`;

const PACKED = typeof FILES !== "undefined"; // inside a binary, where the code cannot change
const CHANGED = 75; // how the gateway ends when it has to open again
const ASKED = 76; // the same, when a person asked for it from a screen
const RELOAD_MS = 300; // without more changes in the code
const SELF = [process.execPath, ...(PACKED ? [] : [import.meta.path])];
const STEADY_MS = 10_000; // one that ends before was broken from the start, and opening it again would be useless

const { values: { dir: folder, key, help, url }, positionals: [command, file] } = parseArgs({
  allowPositionals: true,
  options: { help: { type: "boolean" }, key: { type: "boolean" }, url: { type: "string" }, dir: { type: "string", default: join(homedir(), ".guri") } },
});
const dir = resolve(folder);

/** The gateway, in the process that has all of guri. */
async function runGateway() {
  const [{ Guri }, { openGateway, messagesKey }] = await Promise.all([import("./guri.js"), import("./gateway.js")]);
  const guri = new Guri(dir, await messagesKey(dir));

  process.on("disconnect", () => process.exit(0)); // the one that watches is not there anymore
  guri.restart = () => process.exit(ASKED);
  let asked; // who waits to know if it can open again
  guri.check = () => {
    if (!asked) {
      asked = Promise.withResolvers();
      process.send("check"); // the other one has the whole environment, and this one took the keys out of its own
    }
    return asked.promise;
  };
  process.on("message", async ({ failed }) => {
    if (asked) {
      asked.resolve(failed);
      asked = undefined;
      return;
    }
    if (failed) return guri.onNotice(undefined, `the new code does not work, so the one before goes on: ${failed}`);
    await guri.stop();
    process.exit(CHANGED);
  });
  await openGateway(guri, Boolean(key));
}

/** The plugins, in a program that the gateway opens, as programs.js says. */
async function runPlugins() {
  process.on("disconnect", () => process.exit(0)); // the gateway is not there anymore
  const { servePlugins } = await import("./programs.js");
  process.send(servePlugins(join(dir, file)));
}

/** Opens the gateway in another process, and again each time that the code changes, or that it asks for it. */
function watchGateway() {
  const plugins = [join(dir, "plugins"), join(import.meta.dir, "..", "plugins")];
  let gateway;
  let opened;
  let timer;
  let checking = false;
  let again = false; // the code changed while the last change was checked
  let changes = 0;
  let input; // of the last one
  let without; // the plugins of the folder of the data that it was opened without, with why
  let failure; // what the one that ended said

  /** Without an `input` it asks for no key: who opened it again can be far from its terminal, and it would wait there. */
  function open(from, left = {}, more = []) {
    [opened, input, without, failure] = [Date.now(), from, left, "guri ended while it opened with it"];
    gateway = Bun.spawn([...SELF, "run-gateway", "--dir", dir, ...more], {
      stdio: [input, "inherit", "inherit"], env: { ...process.env, GURI_WITHOUT: JSON.stringify(without) }, onExit: (_, code) => ended(code),
      ipc: (said) => { if (said === "check") void check(); else failure = said.failed; },
    });
  }

  function ended(code) {
    gateway = undefined;
    const own = existsSync(plugins[0]) ? readdirSync(plugins[0]).filter((name) => existsSync(join(plugins[0], name, `${name}.js`))) : [];
    if (code === ASKED) open("ignore");
    else if (code === CHANGED || (code && Date.now() - opened > STEADY_MS)) open("inherit");
    else if (code && own.length && !Object.keys(without).length) open(input, Object.fromEntries(own.map((name) => [name, failure]))); // one of them can be why
    else if (!code || !changes) process.exit(code ?? 0);
    else console.error("The gateway cannot open. It tries again when the code changes.");
  }

  /** Says to the gateway if another one could open now. Without an error, it closes for that. */
  async function check() {
    again = checking;
    if (checking) return;
    checking = true;
    const { exited, stderr } = Bun.spawn([...SELF, "check", "--dir", dir], { stdin: "ignore", stdout: "ignore", stderr: "pipe" });
    const [code, error] = await Promise.all([exited, new Response(stderr).text()]);
    checking = false;
    if (again) return check();
    if (error) console.error(error.trim());
    if (gateway) gateway.send(code ? { failed: (error.trim().match(/^guri: ([^]+)/m)?.[1] ?? error.trim().split("\n").at(-1)) || `it ended with code ${code}` } : {});
    else if (!code) open("inherit");
  }

  const changed = () => {
    changes++;
    clearTimeout(timer);
    timer = setTimeout(check, RELOAD_MS);
  };
  if (!PACKED) watch(import.meta.dir, (_, name) => { if (/\.(js|sql)$/.test(name)) changed(); });
  // Of the plugins only the ones that have a path that is not of a screen: the screens are not in this process, and open again on their own.
  const reaches = (manifest) => {
    try {
      const paths = Object.keys(JSON.parse(readFileSync(manifest, "utf8"))).filter((path) => path !== "about");
      return paths.some((path) => !paths.includes(`${path.split("/")[0]}/ui/open`));
    } catch { return existsSync(manifest); } // one that cannot be read is for the check to say
  };
  for (const place of PACKED ? [] : plugins) {
    mkdirSync(place, { recursive: true });
    const reached = new Set(readdirSync(place).filter((plugin) => reaches(join(place, plugin, "plugin.json")))); // so one that is taken away ends too
    watch(place, { recursive: true }, (_, name) => {
      const [plugin] = name.split("/");
      const isReached = reaches(join(place, plugin, "plugin.json"));
      if (isReached || reached.has(plugin)) changed();
      reached[isReached ? "add" : "delete"](plugin);
    });
  }
  for (const signal of ["SIGTERM", "SIGHUP"]) process.on(signal, () => gateway ? gateway.kill() : process.exit(0));
  process.on("SIGINT", () => { if (!gateway) process.exit(0); }); // a terminal sends it to the gateway too, and this one ends after it
  open("inherit", {}, key ? ["--key"] : []);
}

async function main() {
  if (!command || help) return console.log(HELP);
  if (command === "gateway") return watchGateway();

  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => process.exit(0)); // so what a bot was running ends too
  if (command === "run-gateway") return runGateway().catch((error) => { process.send?.({ failed: error.message }); throw error; });
  if (command === "run-plugins") return runPlugins();
  const { openUi, tryOut, messagesKey } = await import("./gateway.js");
  if (command !== "check") return openUi(command, dir, command === "join" ? file : url);
  await tryOut(dir, await messagesKey(dir));
  console.log("This code works.");
  process.exit(0);
}

main().catch((error) => {
  console.error(`guri: ${error.message}`);
  process.exit(1);
});
