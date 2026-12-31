/**
 * Tries a plugin before guri uses it, in the copy of the data that tryOut() of gateway.js opens. `read` runs nothing of the plugin, so it is
 * also for a draft that nobody said yes to. `run` runs it, and is only for after the yes.
 */
import { existsSync, readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, join, relative } from "node:path";
import vm from "node:vm";
import { pluginsOf, readJson } from "./config.js";
import { drawPage, looksOf } from "./drawing.js";
import { filesOf } from "./web.js";

const context = vm.createContext();
const pathsOf = ({ plugins }, name) => plugins.paths().filter(({ plugin }) => plugin === name);

/** A file for the engine that will run it, which only says in its trace the line where it stopped. What is not code has a default, and a .json its names too. */
function moduleOf(file, name) {
  if (!/\.m?js$/.test(file)) return new vm.SyntheticModule([...new Set(["default", ...(file.endsWith(".json") ? Object.keys(readJson(file)) : [])])], () => {}, { identifier: name, context });
  try { return new vm.SourceTextModule(readFileSync(file, "utf8"), { identifier: name, context }); } catch (error) {
    const [, line] = error.stack.match(/<parse> \(.*?:(\d+)/) ?? [];
    throw new Error(`${name}${line ? `:${line}` : ""}: ${error.message}`, { cause: error });
  }
}

/** What Bun and guri give, which is already loaded. */
async function given(what) {
  return new vm.SyntheticModule(Object.keys(await import(what)), () => {}, { identifier: what, context });
}

/**
 * Follows every import without running any: a file that is not there, or a name that another one does not export.
 * @param {string} folder what the names of the files leave out
 * @param {string} first the code that imports the rest
 * @param {(what: string, from: string | undefined) => string | undefined} find the file of an import
 */
async function link(folder, first, find) {
  const modules = new Map();
  const files = new Map();
  const main = new vm.SourceTextModule(first, { identifier: "plugin.json", context });
  await main.link((what, from) => {
    if (isBuiltin(what) || ["guri", "guri/ui"].includes(what)) return given(what);
    const file = find(what, files.get(from));
    if (!file) throw new Error(`${from.identifier} imports ${what}, which is not there`);
    if (!modules.has(file)) modules.set(file, moduleOf(file, relative(folder, file)));
    files.set(modules.get(file), file);
    return modules.get(file);
  });
}

/** The page that a plugin gives to the browsers, with the files that it changes over the ones of guri. */
async function readPage(guri, folder, page) {
  const files = filesOf(guri.plugins, page);
  if (!files.get("/")) throw new Error(`${page.path} needs ${page.browser}, which is not there`);
  const wanted = [];
  new HTMLRewriter()
    .on("link[rel=stylesheet]", { element: (one) => { wanted.push(one.getAttribute("href")); } })
    .on("script[src]", { element: (one) => { wanted.push(one.getAttribute("src")); } })
    .transform(readFileSync(files.get("/"), "utf8"));
  const missing = wanted.find((path) => !files.has(path));
  if (missing) throw new Error(`${page.browser} asks for ${missing}, which is not there`);
  const urls = new Map([...files].map(([url, file]) => [file, url]));
  await link(folder, wanted.filter((path) => path.endsWith(".js")).map((path) => `import ${JSON.stringify(path)};`).join("\n"), (what, from) => files.get(new URL(what, `http://guri${from ? urls.get(from) : "/"}`).pathname));
}

/** What can be known of a plugin without running it. @param {import("./guri.js").Guri} guri one that opened with it */
export async function read(guri, name) {
  const { plugins } = guri;
  if (!plugins.isOwn(name)) throw new Error(`it has no ${name}.js`);
  const { fields = [], title, help } = plugins.about(name); // the settings need them
  if (!Array.isArray(fields)) throw new Error("the fields of its about have to be a list");
  if (typeof title !== "string" || typeof help !== "string") throw new Error("the title and the help of its about have to be texts");
  pluginsOf(guri);
  const folder = plugins.folderOf(name);
  for (const file of new Bun.Glob("**/*.{js,mjs}").scanSync(folder)) if (!file.includes("node_modules/")) moduleOf(join(folder, file), file);
  const does = [...new Set(pathsOf(guri, name).map((one) => one.function).filter(Boolean))];
  const find = (what, from) => { try { return Bun.resolveSync(what, from ? dirname(from) : folder); } catch {} };
  const isOther = existsSync(join(folder, "node_modules")) || [...new Bun.Glob("**/*.{cjs,cts,jsx,mts,ts,tsx}").scanSync(folder)].length; // what only says what it exports when it runs, or that this engine does not read
  if (!isOther) await link(folder, `import { ${does.map((one, i) => `${JSON.stringify(one)} as f${i}`).join()} } from "./${name}.js"`, find);
  const page = pathsOf(guri, name).find(({ browser }) => browser);
  if (page) await readPage(guri, folder, page);
}

/** What a plugin does, with a gateway that answers. @returns {Promise<string>} what could not be looked at, for the person */
export async function run(guri, name, person, password) {
  const exported = await guri.programs.check(name, join(guri.plugins.folderOf(name), `${name}.js`));
  for (const { path, function: does } of pathsOf(guri, name)) if (does && !exported.includes(does)) throw new Error(`${path} needs ${does}, and it does not export it`);
  const { sections } = await guri.call("GET /settings", {}, { person: guri.owner() });
  const wrong = sections.flatMap(({ groups }) => groups).flatMap(({ options }) => options).find((one) => one.name.endsWith(".wrong") && [`${name}.`, `own.${name}.`].some((mine) => one.name.startsWith(mine)));
  if (wrong) throw new Error(`its options cannot be shown: ${wrong.value}`);
  const paths = pathsOf(guri, name);
  return paths.some(({ browser }) => browser) ? drawPage(guri, person, password) : looksOf(paths);
}
