/** The rules of this code that a machine can check. */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SHARED } from "../../src/plugins.js";
import { ROOT } from "../setup.js";

const MAX_LINES = 500; // of code, without the blank ones and the comments
const paths = ["*.{js,md}", ...["src", "plugins", "skills", "tests"].map((folder) => `${folder}/**/*.{js,css,html,sql,json,md,rs}`)].flatMap((glob) => [...new Bun.Glob(glob).scanSync(ROOT)]).filter((path) => !path.includes("node_modules/")).sort();
/** The plugins with a library, which their sdk/build.js makes from the packages of its package.json. */
const LIBRARIES = { "plugins/wui": ["@ui-sdk/core", "@ui-sdk/web"], "plugins/mcp": ["@modelcontextprotocol/client"] };
const RUBRIC = /^plugins\/(wui\/rubric\.js$|desktop\/rubric\/src\/)/; // each one is made by the build.js of its plugin
const made = (path) => RUBRIC.test(path) || Object.keys(LIBRARIES).some((plugin) => path === `${plugin}/sdk.js`);
const files = paths.map((path) => ({ path, code: readFileSync(join(ROOT, path), "utf8") }));
const scripts = files.filter(({ path }) => path.endsWith(".js") && !made(path));

const withoutComments = (code) => code.replace(/^\s*\/\*[\s\S]*?\*\/\s*$/gm, "").replace(/^\s*(\/\/|--).*$/gm, "");
const importsOf = (code) => [...code.matchAll(/^import (?:(.+?) from )?"(.+?)"/gm)].map(([, names = "", from]) => ({ names, from }));
/** The files where something is wrong, to see them all at once. */
const wrong = (list, check) => list.filter(check).map(({ path }) => path);

test("every script can be read", () => {
  expect(paths).toContain("src/guri.js");
  for (const { path, code } of scripts) expect(() => new Bun.Transpiler({ loader: "js" }).scan(code), path).not.toThrow();
});

test(`no file has more than ${MAX_LINES} lines of code`, () => {
  expect(wrong(files.filter(({ path }) => !made(path)), ({ code }) => withoutComments(code).split("\n").filter((line) => line.trim()).length > MAX_LINES)).toEqual([]);
});

test("nothing is imported or declared without using it", () => {
  const unused = scripts.flatMap(({ path, code }) => {
    const body = withoutComments(code);
    const imported = importsOf(body).flatMap(({ names }) => names.replace(/\w+ as /g, "").match(/\w+/g) ?? []);
    const declared = [...body.matchAll(/^(?:const|let|function|async function|class) (\w+)/gm)].map((match) => match[1]);
    return [...imported, ...declared].filter((name) => body.match(new RegExp(`\\b${name}\\b`, "g")).length < 2).map((name) => `${path}: ${name}`);
  });
  expect(unused).toEqual([]);
});

test("there are no dependencies, but the library of a plugin, which stays in its folder", () => {
  expect(wrong(scripts.filter(({ path }) => !Object.keys(LIBRARIES).some((plugin) => path === `${plugin}/sdk/entry.js`)), ({ code }) => importsOf(code).some(({ from }) => !/^(\.|\/ui\.js$|node:|bun:|guri(\/ui)?$)/.test(from)))).toEqual([]);
});

test.each(Object.entries(LIBRARIES))("the library of %s has only its packages, and the one that was made is of those versions", (plugin, packages) => {
  const read = (path) => readFileSync(join(ROOT, plugin, path), "utf8");
  const { dependencies } = JSON.parse(read("sdk/package.json"));
  const versions = Object.entries(dependencies).map(([name, version]) => `${name}@${version}`);
  expect(Object.keys(dependencies)).toEqual(packages);
  expect(versions.filter((version) => !/@\d[\w.-]*$/.test(version))).toEqual([]);
  expect([...read("sdk/entry.js").matchAll(/(?:from|import) "(.+?)"/g)].filter(([, from]) => !packages.some((name) => `${from}/`.startsWith(`${name}/`)))).toEqual([]);
  expect(read("sdk.js")).toStartWith(`/* ${versions.join(" ")}, `);
  for (const version of versions) expect(read("sdk/bun.lock")).toContain(`["${version}", ""`);
});

test("what the screens share has every file that they load, so a binary has it too", () => {
  const loaded = SHARED.flatMap((name) => [...files.find(({ path }) => path === `src/${name}`).code.matchAll(/^(?:import|export) .*?from "\.\/(.+?)"/gm)].map((match) => match[1]));
  expect(loaded.filter((name) => !SHARED.includes(name))).toEqual([]);
});

test("the core does not need any plugin, and a plugin only imports guri", () => {
  expect(wrong(scripts.filter(({ path }) => path.startsWith("src/")), ({ code }) => importsOf(code).some(({ from }) => from.includes("plugins/")))).toEqual([]);
  expect(wrong(scripts.filter(({ path }) => path.startsWith("plugins/")), ({ code }) => importsOf(code).some(({ from }) => from.startsWith("../")))).toEqual([]);
});

test("the plugins that still run in the gateway are these, and no other one can be", () => {
  const manifests = files.filter(({ path }) => /^plugins\/[^/]+\/plugin\.json$/.test(path)).map(({ path, code }) => [path.split("/")[1], JSON.parse(code)]);
  const inGateway = manifests.filter(([, { about, ...paths }]) => !about.uses && Object.keys(paths).some((path) => !/^provider\/|\/ui\/open$/.test(path)));
  expect(inGateway.map(([name]) => name)).toEqual([]);
});

test("the core does not know any provider, or its models", () => {
  expect(wrong(files.filter(({ path }) => path.startsWith("src/")), ({ code }) => /claude|anthropic|opus|sonnet|haiku|fable/i.test(code))).toEqual([]);
});

test("only the plugin that has the machines names them, and it does not know who answers for the bots", () => {
  expect(wrong(files.filter(({ path }) => /^(src|plugins\/(?!boat\/))/.test(path)), ({ code }) => /\bboat\b/i.test(code))).toEqual([]);
  expect(wrong(files.filter(({ path }) => path.startsWith("plugins/boat/")), ({ code }) => /claude|anthropic/i.test(code))).toEqual([]);
});

test("a plugin that is not a UI does not know any", () => {
  const manifests = files.filter(({ path }) => /^plugins\/[^/]+\/plugin\.json$/.test(path)).map(({ path, code }) => ({ folder: path.replace("plugin.json", ""), opened: code.match(/"([a-z0-9_-]+)\/ui\/open"/)?.[1] }));
  const uis = manifests.filter(({ opened }) => opened);
  expect(uis.map(({ opened }) => opened)).toEqual(["desktop", "tui", "wui"]);
  const others = files.filter(({ path }) => path.startsWith("plugins/") && !uis.some(({ folder }) => path.startsWith(folder)));
  expect(wrong(others, ({ code }) => uis.some(({ opened }) => code.includes(`${opened}/`)))).toEqual([]);
});

test("the core does not know any service that a bridge reaches", () => {
  expect(wrong(files.filter(({ path }) => path.startsWith("src/")), ({ code }) => /telegram|whatsapp|\be-?mail\b|\bimap\b|\bsmtp\b/i.test(code))).toEqual([]);
});

test("the text is tidy", () => {
  expect(wrong(files, ({ code }) => /[ \t]+$/m.test(code) || /\r|\t/.test(code) || !code.endsWith("\n") || code.endsWith("\n\n"))).toEqual([]);
});
