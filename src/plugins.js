/**
 * Where the plugins are, what paths each one does, and how to load them. One in the folder of the data replaces the included one with the same name.
 *
 * The included ones are in this project, or inside the binary that build.js makes. A binary writes what it has inside in the folder
 * `included` of the data each time that it opens, so whoever wants to change a plugin has its code to copy.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { readJson } from "./config.js";
import * as guri from "./guri.js";
import * as firstUi from "./ui.js";

/** @type {Record<string, string> | undefined} the files inside a binary, by path. build.js defines FILES */
const PACKED = typeof FILES === "undefined" ? undefined : FILES;

/** What the screens share: ui.js, and what it imports. */
export const SHARED = ["ui.js", "client.js", "navigation.js", "keys.js", "alerts.js", "sidebar.js", "pages.js", "inside.js", "view.js", "jobs.js", "words.js", "center.js", "question.js", "editing.js", "quoting.js", "writing.js", "changes.js", "places.js", "secrets.js", "panel.js", "seek.js", "options.js", "machines.js", "thread.js", "markdown.js", "who.js", "peeks.js", "works.js", "critters.js", "critters-art.js", "home.js", "widths.js"];

let ui = firstUi;

// What a plugin imports, wherever it is.
Bun.plugin({
  name: "guri",
  setup(build) {
    build.module("guri", () => ({ exports: guri, loader: "object" }));
    build.module("guri/ui", () => ({ exports: ui, loader: "object" }));
  },
});

const list = (folder) => existsSync(folder) ? readdirSync(folder) : [];

export class Plugins {
  packed = Boolean(PACKED);

  /** @param {string} dir of the data */
  constructor(dir) {
    this.own = join(dir, "plugins");
    this.drafts = join(dir, "drafts"); // drafts.js says what is there. Nothing here reads it
    this.root = PACKED ? join(dir, "included") : join(import.meta.dir, "..");
    this.included = join(this.root, "plugins");
    for (const folder of [this.own, this.drafts]) mkdirSync(folder, { recursive: true });
    for (const [path, text] of Object.entries(PACKED ?? {})) {
      const file = join(this.root, path);
      if (existsSync(file) && readFileSync(file, "utf8") === text) continue;
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
    }
  }

  /** Not what is in the folder `included`: another binary may have left more. */
  isIncluded = (name) => PACKED ? Object.hasOwn(PACKED, `plugins/${name}/${name}.js`) : existsSync(join(this.included, name, `${name}.js`));

  /** Whether it is in the folder of the data. */
  isOwn = (name) => /^[a-z0-9_-]+$/.test(name) && existsSync(join(this.own, name, `${name}.js`));

  /** @returns {string | undefined} nothing if there is no plugin with that name. None of them has to be */
  folderOf(name) {
    if (!/^[a-z0-9_-]+$/.test(name)) return undefined;
    if (this.isOwn(name)) return realpathSync(join(this.own, name));
    return this.isIncluded(name) ? realpathSync(join(this.included, name)) : undefined;
  }

  has = (name) => Boolean(this.folderOf(name));
  /** The included ones first: what a plugin of the folder of the data says of a path goes over what they say. */
  names() {
    const own = list(this.own).filter(this.has).sort();
    return [...list(this.included).filter((name) => this.has(name) && !own.includes(name)).sort(), ...own];
  }

  /** @returns {Promise<Record<string, any>>} what a plugin exports */
  async load(name) {
    if (!this.has(name)) throw new guri.Fatal(`there is no plugin called "${name}"`);
    return import(join(this.folderOf(name), `${name}.js`));
  }

  /** @returns {Promise<Function>} */
  async functionOf(plugin, name) {
    const { [name]: run } = await this.load(plugin);
    if (typeof run !== "function") throw new guri.Fatal(`the plugin ${plugin} does not export ${name}`);
    return run;
  }

  /** So the next load() of a plugin reads its files again. The others keep what they know. */
  forgetOne(name) {
    const folder = join(realpathSync(this.own), name) + sep;
    for (const path of Object.keys(require.cache)) if (path.startsWith(folder)) delete require.cache[path];
  }

  /** So the next load() reads the files again, and the ones that the screens share too. */
  async forget() {
    const folders = this.names().map((name) => this.folderOf(name) + sep);
    for (const path of Object.keys(require.cache)) if (folders.some((folder) => path.startsWith(folder))) delete require.cache[path];
    if (PACKED) return;
    const shared = SHARED.map((name) => join(import.meta.dir, name));
    const before = shared.map((path) => require.cache[path]);
    for (const path of [...shared, "guri/ui"]) delete require.cache[path];
    try {
      ui = await import(shared[0]);
    } catch (error) {
      shared.forEach((path, i) => { if (before[i]) require.cache[path] = before[i]; });
      throw error;
    }
  }

  manifest = (name) => readJson(join(this.folderOf(name), "plugin.json"));

  /** What a plugin says of itself in "about": its name for people, what it does, the `fields` that it reads there in config.json, what it `needs` in config.json to be turned on, what somebody `loses` without it, and the paths that it `uses`, as programs.js says. */
  about(name) {
    const { about, ...paths } = this.manifest(name);
    const [help = ""] = Object.values(paths).flatMap((one) => one?.help ?? []);
    return { title: name, help, needs: [], uses: [], ...about };
  }

  /**
   * What each plugin.json says: the path, the function of its plugin that does it, and what that path says of itself.
   * @returns {{ path: string, plugin: string, function: string, [fact: string]: any }[]}
   */
  paths = () => this.names().flatMap((plugin) => {
    try {
      const { about, ...paths } = this.manifest(plugin);
      return Object.entries(paths).map(([path, one]) => {
        const facts = typeof one === "string" ? { function: one } : one;
        if (typeof facts?.function !== "string" && !facts?.help) throw new Error(`"${path}" has to be a path with the name of the function that does it`);
        return { ...facts, path, plugin, uses: about?.uses };
      });
    } catch (error) { throw new guri.Fatal(`plugin.json of ${plugin}: ${error.message}`); }
  });

  /** The plugin that says a path before the others, also if it is off: what people trusted it with is not of one that says it again. */
  ownerOf = (path) => this.paths().find((one) => one.path === path)?.plugin;

  /** @returns {string} the path of each guide and what it is for */
  skills = () => list(join(this.root, "skills")).sort().map((name) => join(this.root, "skills", name, "SKILL.md")).filter(existsSync)
    .map((path) => `${path}: ${readFileSync(path, "utf8").match(/^description: (.+)/m)?.[1]}`).join("\n");
}
