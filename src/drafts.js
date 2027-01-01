/**
 * The plugins that somebody made for this guri and that wait for the yes of the owner. They are in the folder `drafts` of the data, where
 * nothing runs them. With the yes a copy of the folder is tried apart, and only if it works the folder goes to `plugins`. The one that it replaces, or one that
 * is taken away, goes to `used`, from where the owner can go back to it. A folder with a time after its name is not read. Only what the owner refuses is deleted.
 */
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { canOf, oneLine } from "./asks.js";
import { pluginsOf } from "./config.js";
import { Fatal } from "./db.js";
import { looksOf } from "./drawing.js";
import { pieceOf } from "./guides.js";
import { SELF, isFixed } from "./programs.js";
import { propose, refused } from "./refusing.js";

const NAME = /^[a-z0-9_-]+$/;
const TRY_MS = 90_000; // guri check gives up before
const PASSED = "This code works.";
const CHANGED = "it changed since you looked at it. Look at it again";
const OPENS = /^(bridge|service)\/|^agent\/[^/]+\/ask$/; // what only starts when the gateway opens

/** @returns {string[]} */
function filesOf(folder) {
  if (lstatSync(folder).isSymbolicLink()) throw new Fatal("it has a link to another place, whose files could change after your yes");
  return lstatSync(folder).isDirectory() ? readdirSync(folder).sort().flatMap((name) => filesOf(join(folder, name))) : [folder];
}

/** A file with the ones that it needs to load: the program of a page is not looked for in the one of guri, as its files are. @returns {Set<string>} */
function withImports(file, found = new Set()) {
  if (found.has(file)) return found;
  found.add(file);
  for (const { path } of new Bun.Transpiler({ loader: "js" }).scanImports(readFileSync(file, "utf8"))) if (path.startsWith(".")) withImports(join(dirname(file), path), found);
  return found;
}

/** It changes with any file, so a yes is only for what the owner was looking at. */
function versionOf(folder) {
  const hash = new Bun.CryptoHasher("sha256");
  for (const file of filesOf(folder)) {
    const content = readFileSync(file);
    hash.update(`${JSON.stringify(relative(folder, file))} ${content.length}\n`).update(content);
  }
  return hash.digest("hex");
}

const busy = new Map(); // the folder of each plugin with a yes that is being done
const failed = new Map(); // why the last try of each folder failed, for the version that it had
const whyOf = (folder, version) => failed.get(folder)?.version === version ? failed.get(folder) : undefined;
let last; // the try that is going on, because each one takes a browser and a copy of the messages

/**
 * Tries a folder with `guri check`, in a process apart. Without `runs` nothing of it runs. It throws why it does not work.
 * @param {string} [version] the one that it has to have
 * @returns {Promise<string>} what was not checked
 */
function tried(guri, folder, runs, version) {
  const go = async () => {
    const temporary = mkdtempSync(join(tmpdir(), "guri-")); // short, because the path of a socket fits in 104 characters
    try {
      const copy = join(temporary, basename(folder));
      cpSync(folder, copy, { recursive: true });
      const now = versionOf(copy);
      if (version && now !== version) throw new Fatal(CHANGED);
      const [stdout, stderr] = ["out", "error"].map((name) => Bun.file(join(temporary, `${name}.txt`)));
      const code = await Bun.spawn([...SELF, "check", copy, ...(runs ? ["--run"] : []), "--dir", guri.dir], {
        stdin: "ignore", stdout, stderr, timeout: TRY_MS, killSignal: "SIGKILL",
        env: { ...process.env, TMPDIR: temporary, ...(runs && guri.sealed && { GURI_KEY: guri.locks.key.toString("base64") }) },
      }).exited;
      const said = (await stdout.text()).trimEnd().split("\n");
      if (!code && said.at(-1) === PASSED) {
        failed.delete(folder);
        return said.slice(0, -1).join(" ");
      }
      const [, trace] = (await stderr.text()).split(/^guri: /m); // nothing if something ended it
      const why = trace?.trim() ?? `the check did not end in ${TRY_MS / 1000} s. If this computer is busy, try again`;
      failed.set(folder, { version: now, why, never: Boolean(trace) && !runs });
      throw new Fatal(runs ? why.split("\n")[0] : why);
    } finally { await rm(temporary, { recursive: true, force: true, maxRetries: 5 }); }
  };
  last = Promise.resolve(last).then(go, go);
  return last;
}

/**
 * @param {import("./guri.js").Guri} guri
 * @param {string} parent the folder `drafts` or `used` of the data
 * @returns {{ name: string, folder: string, title: string, help: string, version?: string, asks?: string, problem?: string, trying?: boolean, why?: string }[]} `asks` is what the owner reads before their yes, in lines, one with a `problem` cannot be used, and `why` is what the last yes found
 */
export function foldersOf(guri, parent) {
  const { plugins } = guri;
  return readdirSync(parent).filter((name) => NAME.test(name)).sort().map((name) => {
    const folder = join(parent, name);
    try {
      const version = versionOf(folder);
      if (!existsSync(join(folder, `${name}.js`))) throw new Fatal(`it has no ${name}.js`);
      const { about, ...paths } = JSON.parse(readFileSync(join(folder, "plugin.json"), "utf8"));
      const does = Object.keys(paths);
      if (!does.length) throw new Fatal("its plugin.json has no paths");
      const fixed = does.filter((path) => isFixed(guri, path) || (path.startsWith("POST /") && Object.hasOwn(guri.core, path.slice(6))));
      if (fixed.length) throw new Fatal(`it replaces ${fixed.join(", ")}, which no plugin can`);
      const others = does.filter((path) => (guri.paths.get(path)?.plugin ?? name) !== name || Object.hasOwn(guri.core, path));
      const takes = does.map((path) => paths[path]?.channel).find(Boolean);
      const why = whyOf(folder, version);
      if (why?.never) throw new Fatal(why.why.split("\n")[0]);
      const looks = looksOf(does.map((path) => ({ path, browser: paths[path]?.browser })));
      const can = canOf(guri, about?.uses ?? [], does);
      const changes = [
        others.length && `It takes the place of ${others.join(", ")}.`,
        takes && `It takes the channel #${oneLine(takes)}, and what is inside it.`,
        does.some((path) => paths[path]?.browser) && "It changes the page of the browser. If that does not work after, open /safe at the same address: from there you can turn it off.",
        plugins.has(name) && (plugins.isOwn(name) ? `The ${name} that you have now is kept in Used before.` : `It is used in place of the ${name} that comes with guri, until you take it away.`),
      ].filter(Boolean);
      return {
        name, folder, version, trying: busy.get(name) === folder, why: why?.why.split("\n")[0], title: oneLine(about?.title ?? name), help: String(about?.help ?? paths[does[0]]?.help ?? ""),
        asks: [
          "Its code runs on the computer of the gateway as who opened guri, and can read, change and delete everything there and in guri.",
          ...(can.length ? ["", "It can:", ...can.map((one) => `• ${one}`)] : []),
          ...(changes.length ? ["", ...changes] : []),
          ...(looks ? ["", looks] : []),
        ].join("\n"),
      };
    } catch (error) { return { name, folder, title: name, help: "", problem: error.message }; }
  });
}

/** What a plugin does on its own only starts and ends with the gateway. From the source, the gateway opens again when a plugin changes. */
const waitsFor = ({ plugins }, name) => plugins.packed && plugins.paths().some(({ plugin, path }) => plugin === name && OPENS.test(path));

/** Moves folders, and moves them back if what comes after fails. */
async function moving(guri, name, moves, check, checkAfter) {
  const made = [];
  const read = () => { guri.programs.forget(name); guri.readPaths(); };
  try {
    await check?.(); // before any move, which opens the gateway again
    for (const [from, to] of moves) {
      renameSync(from, to);
      made.unshift([to, from]);
    }
    read();
    checkAfter?.();
  } catch (error) {
    for (const [from, to] of made) renameSync(from, to);
    read();
    throw new Fatal(`${name} stays as it was: ${error.message}`, 409);
  } finally {
    busy.delete(name);
    guri.onSettings();
  }
  guri.onChange();
}

const older = (folder) => `${folder}.${Date.now()}`;
/** The moves that keep the one of now in `used`, and the one that was there `aside`. */
const keeping = (used, own, aside = older(used)) => [[used, aside], [own, used]].filter(([from]) => existsSync(from));

/** The yes of the owner to the one of `drafts`, or of `used` to go back to it, for the `version` that they saw. */
export async function useFolder(guri, parent, name, version, who) {
  const { plugins } = guri;
  const [folder, own, used] = [parent, plugins.own, plugins.used].map((one) => join(one, name));
  if (!NAME.test(name) || !existsSync(folder)) throw new Fatal(folder === used ? `there is no ${name} from before` : `no ${name} waits for your yes`, 404);
  if (busy.has(name)) throw new Fatal(`${name} has a yes already, which is being done`, 409);
  const aside = older(used);
  const moves = [...(folder === used || existsSync(own) ? keeping(used, own, aside) : []), [folder === used ? aside : folder, own]];
  const waited = waitsFor(guri, name);
  busy.set(name, folder);
  guri.onSettings();
  const before = Object.keys(plugins.without);
  let unseen;
  await moving(guri, name, moves, async () => {
    unseen = await tried(guri, folder, true, version);
    guri.people.needOwner(who); // meanwhile
    if (versionOf(folder) !== version) throw new Fatal(CHANGED);
  }, () => {
    const [, wrong] = Object.entries(plugins.without).find(([one]) => one === name || !before.includes(one)) ?? []; // guri would open without it, or without another one
    if (wrong) throw new Fatal(wrong);
  });
  const { title, on, keys } = pluginsOf(guri).find((one) => one.name === name);
  if (!on) return [`${title} is there, but off. Turn it on here.`, unseen].filter(Boolean).join(" ");
  return [`${title} is on.`, unseen, keys.length && `The gateway asks in its terminal for the ${keys.join(" and the ")} when it opens again.`, (waited || waitsFor(guri, name)) && "Part of it changes only when the gateway opens again."].filter(Boolean).join(" ");
}

/** The no of the owner: its files are deleted. It is not an error if they are gone, because a line of the chat can still wait for it. */
export function refuseDraft(guri, name) {
  if (!NAME.test(name)) throw new Fatal(`no ${name} waits for your yes`, 404);
  if (busy.has(name)) throw new Fatal(`${name} has a yes already, which is being done`, 409);
  rmSync(join(guri.plugins.drafts, name), { recursive: true, force: true });
  refused(guri, name);
  guri.onSettings();
  return `${name} was refused.`;
}

/** Takes away one of the folder of the data. The included one with its name, if there is one, is used again. */
export async function takeAway(guri, name) {
  const { plugins } = guri;
  if (!plugins.isOwn(name) && !Object.hasOwn(plugins.without, name)) throw new Fatal(plugins.has(name) ? `${name} comes with guri, so it can only be turned off` : `there is no plugin called ${name}`, plugins.has(name) ? 409 : 404);
  const waited = waitsFor(guri, name);
  await moving(guri, name, keeping(join(plugins.used, name), join(plugins.own, name)));
  return `${name} is not used anymore${waited ? ", but what it does on its own only ends when the gateway opens again" : ""}. It is kept in Used before.`;
}

/** For the agents that run in another machine, which reach no file of guri. They only read and write what waits for a yes. */
export function draftsPaths(guri) {
  const { plugins } = guri;
  /** Another person could change what the owner is about to use, and read what is only theirs. */
  function folderOf(name, { starter, person }) {
    if ((starter ?? person) !== guri.owner()) throw new Fatal(`only ${guri.owner()} can ask for the plugins of this guri`, 403);
    if (!NAME.test(name)) throw new Fatal("the name of a plugin only has a-z, 0-9, - and _", 400);
    return join(plugins.drafts, name);
  }
  const checkFile = (path) => { if (!/^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/.test(path)) throw new Fatal(`"${path}" cannot be the path of a file of a plugin`, 400); };

  /** What a file will have: a text, or the one that it has with one part changed. */
  function changed(folders, path, given) {
    checkFile(path);
    if (typeof given === "string") return given;
    const folder = folders.find((one) => existsSync(join(one, path)));
    const [before, ...more] = folder ? readFileSync(join(folder, path), "utf8").split(given?.old || undefined) : [];
    if (typeof given?.new !== "string" || more.length !== 1) throw new Fatal(`${path}: write all its text, or { old, new } with an old that is there once`, 400);
    return before + given.new + more[0];
  }

  return {
    "GET /drafts/:name/files": {
      by: "bot", params: ["name", "path?", "from?"], help: "read a plugin: the names of its files, with why it failed if guri tried it and it did not work, or one of them with path, and from which character if it is long. It is the draft with that name, and without one, the plugin that guri uses",
      run({ name, path, from: at = 0 }, who) {
        const draft = folderOf(name, who);
        const folder = existsSync(draft) ? draft : plugins.folderOf(name);
        if (!folder) throw new Fatal(`there is no plugin called ${name}`, 404);
        const from = new Map(plugins.foldersOf(name, folder).reverse().flatMap((one) => filesOf(one).map((file) => [relative(one, file), file])));
        const files = [...from.keys()].sort();
        if (path === undefined) return { is: folder === draft ? "a draft" : "the one that guri uses", files, failed: folder === draft ? whyOf(draft, versionOf(draft))?.why : undefined };
        if (!files.includes(path)) throw new Fatal(`${name} has no ${path}`, 404);
        return pieceOf(readFileSync(from.get(path), "utf8"), at, guri.setting("bash_chars", guri.channelPath(who.channel)));
      },
    },
    "PATCH /drafts/:name/files": {
      by: "bot", params: ["name", "files?", "copy?"], help: "write a draft of a plugin, which does not run until the owner says yes in the settings. files has by its path the text of each one, or { old, new } to change a part. Without a draft it starts from the plugin that guri uses with that name, if there is one: a copy of all of it, or of one with a page for the browser only the files that change. With copy true it does so also when there is a draft, which is put aside",
      async run({ name, files = {}, copy }, who) {
        const draft = folderOf(name, who);
        const now = plugins.folderOf(name);
        const from = copy === true || (!existsSync(draft) && now) ? now : draft;
        if (!from) throw new Fatal(`there is no plugin called ${name} to copy`, 404);
        if (existsSync(from)) filesOf(from); // it throws with a link, which would write out of the folder
        const texts = Object.entries(files).map(([path, given]) => [path, changed(plugins.foldersOf(name, from), path, given)]);
        if (from !== draft) {
          if (existsSync(draft)) renameSync(draft, older(draft));
          const least = plugins.isOver(name) && !plugins.isOwn(name) && [from, join(from, "plugin.json"), ...withImports(join(from, `${name}.js`))];
          cpSync(from, draft, { recursive: true, filter: (file) => !least || least.includes(file) });
        }
        for (const [path, text] of texts) {
          mkdirSync(dirname(join(draft, path)), { recursive: true });
          writeFileSync(join(draft, path), text);
        }
        const found = () => foldersOf(guri, plugins.drafts).find((one) => one.name === name) ?? { problem: "it has no files" };
        let { problem } = found();
        if (!problem) await tried(guri, draft, false).catch((error) => { problem = error.message; });
        guri.onSettings();
        const { title, problem: left } = found(); // the owner can have refused it meanwhile
        if (!(problem ??= left)) propose(guri, { name, title }, who);
        return { text: problem ? `Saved. It cannot be used yet: ${problem}` : `Saved. When it is ready tell ${guri.owner()} to look at it in the settings, in Plugins, and say Use it.` };
      },
    },
  };
}
