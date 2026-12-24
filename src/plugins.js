/**
 * Where the plugins are, and how to load them. The ones in the folder of the data replace the included ones with the same name.
 *
 * The included ones are in this project, or inside the binary that build.js makes. A binary writes what it has inside in the folder
 * `included` of the data each time that it opens, so whoever wants to change a plugin has its code to copy.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import * as guri from "./guri.js";
import * as firstUi from "./ui.js";

/** @type {Record<string, string> | undefined} the files inside a binary, by path. build.js defines FILES */
const PACKED = typeof FILES === "undefined" ? undefined : FILES;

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
    this.root = PACKED ? join(dir, "included") : join(import.meta.dir, "..");
    this.included = join(this.root, "plugins");
    mkdirSync(this.own, { recursive: true });
    for (const [path, text] of Object.entries(PACKED ?? {})) {
      const file = join(this.root, path);
      if (existsSync(file) && readFileSync(file, "utf8") === text) continue;
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
    }
  }

  /** Not what is in the folder `included`: another binary may have left more. */
  isIncluded = (name) => PACKED ? Object.hasOwn(PACKED, `plugins/${name}/${name}.js`) : existsSync(join(this.included, name, `${name}.js`));

  /** @returns {string | undefined} nothing if there is no plugin with that name. None of them has to be */
  folderOf(name) {
    if (!/^[a-z0-9_-]+$/.test(name)) return undefined;
    if (existsSync(join(this.own, name, `${name}.js`))) return realpathSync(join(this.own, name));
    return this.isIncluded(name) ? realpathSync(join(this.included, name)) : undefined;
  }

  has = (name) => Boolean(this.folderOf(name));
  names = () => [...new Set([...list(this.own), ...list(this.included)])].filter(this.has).sort();

  /** @returns {Promise<Record<string, any>>} what a plugin exports */
  async load(name) {
    if (!this.has(name)) throw new guri.Fatal(`there is no plugin called "${name}"`);
    return import(join(this.folderOf(name), `${name}.js`));
  }

  /** So the next load() reads the files again, and ui.js too. */
  async forget() {
    const folders = this.names().map((name) => this.folderOf(name) + sep);
    for (const path of Object.keys(require.cache)) if (folders.some((folder) => path.startsWith(folder))) delete require.cache[path];
    if (PACKED) return;
    const path = join(import.meta.dir, "ui.js");
    const before = require.cache[path];
    delete require.cache[path];
    delete require.cache["guri/ui"];
    try {
      ui = await import(path);
    } catch (error) {
      if (before) require.cache[path] = before;
      throw error;
    }
  }

  /** The plugin.json of each one: the `ui` features and the `models` it does, with the functions it exports for them. */
  manifests = () => this.names().filter((name) => existsSync(join(this.folderOf(name), "plugin.json"))).map((plugin) => {
    try { return { plugin, ...JSON.parse(readFileSync(join(this.folderOf(plugin), "plugin.json"), "utf8")) }; } catch (error) { throw new guri.Fatal(`plugin.json of ${plugin}: ${error.message}`); }
  });

  /** The environment variables that a plugin says are not for the commands of the bots. */
  secrets = () => this.manifests().flatMap(({ secrets = [] }) => secrets);

  /** @returns {{ name: string, plugin: string, function: string, personal?: boolean }[]} the first plugin that has a model keeps it */
  models() {
    const all = this.manifests().flatMap(({ plugin, models = {} }) => Object.entries(models).map(([name, model]) => ({ name, plugin, ...model })));
    return [...new Map(all.toReversed().map((model) => [model.name, model])).values()].reverse();
  }

  /**
   * @param {string} ui
   * @param {Row[]} changes the rows of the table ui, which go over what the plugins say
   * @returns {Row[]} what does each feature
   */
  rowsOf(ui, changes) {
    const all = this.manifests().flatMap(({ plugin, ui: screens = {} }) => Object.entries(screens[ui] ?? {}).map(([feature, run]) => ({ ui, feature, plugin, function: run })));
    return [...new Map([...all.toReversed(), ...changes.filter(({ plugin }) => this.has(plugin))].map((row) => [row.feature, row])).values()];
  }

  /** @returns {string} the path of each guide and what it is for */
  skills = () => list(join(this.root, "skills")).sort().map((name) => join(this.root, "skills", name, "SKILL.md")).filter(existsSync)
    .map((path) => `${path}: ${readFileSync(path, "utf8").match(/^description: (.+)/m)?.[1]}`).join("\n");
}
