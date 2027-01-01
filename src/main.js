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
                   lets agents run commands in this computer, in a Linux machine of its own, for the gateway at that address

  --dir <folder>   where the data lives (~/.guri)
  --url <address>  with tui, wui or desktop, a gateway on another computer, like https://guri.example.com
  --key            ask again for the API keys, with gateway

  guri check [folder]
                   says if the code works, without opening anything, or if a plugin does, which runs only with --run`;

const PACKED = typeof FILES !== "undefined"; // inside a binary, where the code cannot change
const CHANGED = 75; // how the gateway ends when it has to open again
const ASKED = 76; // the same, when a person asked for it from a screen
const RELOAD_MS = 300; // without more changes in the code
const SELF = [process.execPath, ...(PACKED ? [] : [import.meta.path])];
const STEADY_MS = 10_000; // one that ends before was broken from the start, and opening it again would be useless

const { values: { dir: folder, key, help, url, run, died, gateway: opens }, positionals: [command, file] } = parseArgs({
  allowPositionals: true,
  options: { help: { type: "boolean" }, key: { type: "boolean" }, run: { type: "boolean" }, gateway: { type: "boolean" } /* of the app, own-gateway.js */, url: { type: "string" }, died: { type: "string" }, dir: { type: "string", default: join(homedir(), ".guri") } },
});
const dir = resolve(folder);

/** What nobody catches ends nothing: closing would cut everything else that is on its way. */
function onUncaught(note) {
  for (const event of ["uncaughtException", "unhandledRejection"]) process.on(event, note);
}

/** The gateway, in the process that has all of guri. */
async function runGateway() {
  const [{ Guri }, { openGateway, messagesKey }, { errorOf, own }] = await Promise.all([import("./guri.js"), import("./gateway.js"), import("./errors.js")]);
  process.on("disconnect", () => process.exit(0)); // the one that watches is not there anymore
  const { GURI_KEY: given, GURI_LISTEN: address } = process.env;
  let guri;
  try {
    const messages = await messagesKey(dir);
    guri = new Guri(dir, messages);
    if (given) guri.given = messages.equals(Buffer.from(given, "base64"));
  } catch (error) {
    if (error.status !== 423 || !address) throw error;
    console.error(`guri: ${error.message}`);
    return void (await import("./closed.js")).openClosed(address);
  }
  const note = (path, message, stack = "") => guri.errors.note(own(errorOf({ name: "Error", message, stack })), { path });

  onUncaught((error) => guri.errors.note(error));
  if (died) note("the gateway", `the gateway ended with ${died}, and it is open again${died === "SIGKILL" ? ". The computer does that when it has no memory left" : ""}`);
  guri.restart = () => process.exit(ASKED);
  let asked; // who waits to know if it can open again
  guri.check = () => {
    if (!asked) {
      asked = Promise.withResolvers();
      process.send("check"); // the other one has the whole environment, and this one took the keys out of its own
    }
    return asked.promise;
  };
  process.on("message", async ({ failed, stack }) => {
    if (asked) {
      asked.resolve(failed);
      asked = undefined;
      return;
    }
    if (failed) {
      note("the new code", `the new code does not work: ${failed}`, stack);
      return guri.onNotice(undefined, `the new code does not work, so the one before goes on: ${failed}`);
    }
    await guri.stop();
    process.exit(CHANGED);
  });
  await openGateway(guri, Boolean(key));
}

/** The plugins, in a program that the gateway opens, as programs.js says. */
async function runPlugins() {
  process.on("disconnect", () => process.exit(0)); // the gateway is not there anymore
  const [{ servePlugins, asking }, { wired }] = await Promise.all([import("./programs.js"), import("./errors.js")]);
  onUncaught((error) => { if (!asking.getStore()?.(error)) process.send({ failed: wired(error) }); });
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

  /** Without an `input` it asks for no key: who opened it again can be far from its terminal, and it would wait there. */
  function open(input, ...more) {
    opened = Date.now();
    gateway = Bun.spawn([...SELF, "run-gateway", "--dir", dir, ...more], { stdio: [input, "inherit", "inherit"], ipc: check, onExit: (_, code, signal) => ended(code, signal) });
  }

  function ended(code, signal) {
    gateway = undefined;
    if (code === ASKED) open("ignore");
    else if (code === CHANGED) open("inherit");
    else if (code !== 0 && Date.now() - opened > STEADY_MS) open("inherit", "--died", String(signal ?? code)); // one that was killed has no code
    else if (code === 0 || !changes) process.exit(code ?? 1);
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
    if (error) console.error(error.trim()); // also which plugins are left out
    if (gateway) gateway.send(code ? { failed: (error.trim().match(/^guri: ([^]+)/m)?.[1] ?? error.trim().split("\n").at(-1)) || `it ended with code ${code}`, stack: error } : {});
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
  open("inherit", ...(key ? ["--key"] : []));
}

async function main() {
  if (!command || help) return console.log(HELP);
  if (command === "gateway") return watchGateway();
  if (command === "run-file") return void await import(resolve(file)); // of a plugin, as asProgram() in plugins.js says

  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => process.exit(command === "check" ? 1 : 0)); // so what a bot was running ends too, and a check that did not end does not pass
  if (command === "run-gateway") return runGateway();
  if (command === "run-plugins") return runPlugins();
  const { openUi, tryOut, messagesKey } = await import("./gateway.js");
  if (command !== "check") return openUi(command, dir, command === "join" ? file : url, undefined, opens);
  const unseen = await tryOut(dir, file && !run ? undefined : await messagesKey(dir), file && resolve(file), run);
  console.log([unseen, "This code works."].filter(Boolean).join("\n"));
  process.exit(0);
}

main().catch(async (error) => {
  const isDraft = command === "check" && file; // drafts.js reads what comes after the last message
  if (!isDraft && ["check", "run-gateway"].includes(command) && error.constructor.name !== "Fatal") console.error(error.stack);
  if (command === "run-gateway" && error.constructor.name !== "Fatal") await import("./errors.js").then(({ keep, own }) => keep(dir, own(error), { path: "the gateway" })).catch(() => {}); // the next one that opens shows it
  console.error(`guri: ${error.message}${isDraft ? `\n${error.stack?.replace(error.message, "").match(/^ *at .*/gm)?.join("\n") ?? ""}` : ""}`); // the last line, which the one that watches tells the screens
  process.exit(1);
});
