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

/** @type {Record<string, string | { base64: string }> | undefined} the files inside a binary, by path. build.js defines FILES */
const PACKED = typeof FILES === "undefined" ? undefined : FILES;

/** What the screens share: ui.js, and what it imports. */
export const SHARED = ["ui.js", "client.js", "named.js", "navigation.js", "keys.js", "additions.js", "alerts.js", "sidebar.js", "arrangement.js", "parts.js", "lists.js", "favorites.js", "moving.js", "inside.js", "view.js", "filters.js", "filtering.js", "into.js", "jobs.js", "opened.js", "unfolding.js", "words.js", "center.js", "profile.js", "page-text.js", "none-open.js", "question.js", "telling.js", "editing.js", "quoting.js", "writing.js", "links.js", "embeds.js", "blocks.js", "formats.js", "changes.js", "compare.js", "log.js", "places.js", "roles.js", "secrets.js", "panel.js", "shades.js", "palette.js", "seek.js", "operators.js", "options.js", "machines.js", "running.js", "thread.js", "drawn.js", "markdown.js", "previews.js", "who.js", "peeks.js", "works.js", "critters.js", "critters-art.js", "widths.js", "arrows.js", "rescue.js"];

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
  /** @type {Record<string, string>} the ones of the folder of the data that the gateway did not open with, and why: main.js opened it again without them */
  failed = JSON.parse(process.env.GURI_WITHOUT ?? "{}");
  /** @type {Record<string, string>} those, and the ones that are wrong. They are not used, and an included one with the same name is */
  without = { ...this.failed };

  /** @param {string} dir of the data */
  constructor(dir) {
    this.own = join(dir, "plugins");
    this.drafts = join(dir, "drafts"); // drafts.js says what is there. Nothing here reads it
    this.used = join(dir, "used"); // the last one of each name that was used before the one of now
    this.root = PACKED ? join(dir, "included") : join(import.meta.dir, "..");
    this.included = join(this.root, "plugins");
    for (const folder of [this.own, this.drafts, this.used]) mkdirSync(folder, { recursive: true });
    for (const [path, packed] of Object.entries(PACKED ?? {})) {
      const file = join(this.root, path);
      const bytes = typeof packed === "string" ? Buffer.from(packed) : Buffer.from(packed.base64, "base64");
      if (existsSync(file) && readFileSync(file).equals(bytes)) continue;
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, bytes);
    }
  }

  /** Not what is in the folder `included`: another binary may have left more. */
  isIncluded = (name) => PACKED ? Object.hasOwn(PACKED, `plugins/${name}/${name}.js`) : existsSync(join(this.included, name, `${name}.js`));

  comesWithGuri = (name) => this.isIncluded(name) && !this.isOwn(name);

  /** Whether it is in the folder of the data, and used. */
  isOwn = (name) => /^[a-z0-9_-]+$/.test(name) && !Object.hasOwn(this.without, name) && existsSync(join(this.own, name, `${name}.js`));

  /** @returns {string | undefined} nothing if there is no plugin with that name. None of them has to be */
  folderOf(name) {
    if (!/^[a-z0-9_-]+$/.test(name)) return undefined;
    if (this.isOwn(name)) return realpathSync(join(this.own, name));
    return this.isIncluded(name) ? realpathSync(join(this.included, name)) : undefined;
  }

  has = (name) => Boolean(this.folderOf(name));

  /** Whether one with that name can have only the files that it changes, over the ones that come with guri. Only a page for the browser: the others import their files from their own folder. */
  isOver = (name) => this.isIncluded(name) && Object.values(readJson(join(this.included, name, "plugin.json"))).some(({ browser }) => browser);

  /** Where the files of a plugin are, or of its draft in `first`. The first one that has a file counts. @returns {string[]} */
  foldersOf(name, first = this.folderOf(name)) {
    if (first === this.folderOf(name) && !this.isOwn(name)) return [first]; // the page asks this for each file, of all the plugins
    return [first, ...(this.isOver(name) ? [realpathSync(join(this.included, name))] : [])];
  }

  /** The included ones first: what a plugin of the folder of the data says of a path goes over what they say. */
  names() {
    const own = list(this.own).filter(this.has).sort();
    return [...list(this.included).filter((name) => this.has(name) && !own.includes(name)).sort(), ...own];
  }

  /** Goes on without one of the folder of the data. An included one that is wrong is a fault of guri. */
  leave(name, error) {
    if (!this.isOwn(name)) throw error;
    this.without[name] = error.message;
  }

  /** What the plugin.json of the ones that are left out says of each path, if it can be read: what is secret of them stays secret. */
  leftPaths = () => Object.keys(this.without).flatMap((plugin) => {
    try { return Object.values(readJson(join(this.own, plugin, "plugin.json"))).map((one) => ({ ...one, plugin })); } catch { return []; }
  });

  /** The page for the browser that comes with guri, and only the plugins that do. Nothing if there is none. */
  builtIn() {
    const plugins = Object.assign(new Plugins(dirname(this.own)), { isOwn: () => false });
    const page = plugins.paths().find(({ browser }) => browser);
    return page && { plugins, page };
  }

  fileOf(name) {
    if (!this.has(name)) throw new guri.Fatal(`there is no plugin called "${name}"`);
    return join(this.folderOf(name), `${name}.js`);
  }

  /** @returns {Promise<Record<string, any>>} what a plugin exports */
  load = async (name) => import(this.fileOf(name));

  /** So the next load() reads the files again, and the ones that the screens share too. */
  async forget() {
    this.without = { ...this.failed };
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
  paths = () => {
    const before = Object.keys(this.without).length;
    const found = this.names().flatMap((plugin) => this.pathsOf(plugin));
    return Object.keys(this.without).length > before ? this.paths() : found; // an included one can take the place of one that was left out
  };

  pathsOf(plugin) {
    try {
      const { about, ...paths } = this.manifest(plugin);
      for (const name of ["fields", "needs", "uses", "options"]) if (!Array.isArray(about?.[name] ?? [])) throw new Error(`the ${name} of its about have to be a list`);
      for (const name of ["title", "help"]) if (typeof (about?.[name] ?? "") !== "string") throw new Error("the title and the help of its about have to be texts");
      return Object.entries(paths).map(([path, one]) => {
        const facts = typeof one === "string" ? { function: one } : one;
        if (typeof facts?.function !== "string" && !facts?.help) throw new Error(`"${path}" has to be a path with the name of the function that does it`);
        return { ...facts, path, plugin, uses: about?.uses ?? [] };
      });
    } catch (error) {
      this.leave(plugin, new guri.Fatal(`plugin.json of ${plugin}: ${error.message}`));
      return [];
    }
  }

  /** The plugin that says a path before the others, also if it is off: what people trusted it with is not of one that says it again. */
  ownerOf = (path) => this.paths().find((one) => one.path === path)?.plugin;
}
