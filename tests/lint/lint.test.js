/** The rules of this code that a machine can check. */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SENT } from "../../src/outside.js";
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
const importsOf = (code) => [...code.matchAll(/^import (?:.+? from )?"(.+?)"/gm)].map(([, from]) => ({ from }));
/** The files where something is wrong, to see them all at once. */
const wrong = (list, check) => list.filter(check).map(({ path }) => path);

test("bun lint finds nothing", () => {
  const { exitCode, stdout, stderr } = Bun.spawnSync([process.execPath, "lint", "--max-warnings=0"], { cwd: ROOT, env: { ...process.env, NO_COLOR: "1" } });
  expect({ exitCode, output: exitCode ? `${stdout}${stderr}` : "" }).toEqual({ exitCode: 0, output: "" });
}, 60_000);

test(`no file has more than ${MAX_LINES} lines of code`, () => {
  expect(paths).toContain("src/guri.js");
  expect(wrong(files.filter(({ path }) => !made(path)), ({ code }) => withoutComments(code).split("\n").filter((line) => line.trim()).length > MAX_LINES)).toEqual([]);
});

/** The arrows say one thing in every screen, so only these draw the one that opens in place. */
const DRAWS_ARROWS = ["src/arrows.js", "plugins/wui/icon.js", "plugins/desktop/elements.js", "plugins/desktop/icons.js"];
const screens = files.filter(({ path }) => /^(src|plugins)\/.*\.(js|css|rs)$/.test(path) && !made(path) && !DRAWS_ARROWS.includes(path));

test("the arrow of what opens or closes is the one of src/arrows.js", () => {
  expect(wrong(screens, ({ code }) => /[▸▾▴]|chevron-(down|up)/.test(withoutComments(code)))).toEqual(["plugins/desktop/src/draw/sides.rs"]); // Rune draws the one of a section itself, and frame.rs turns it
  // An arrow to the right goes to another view or to a list at the side.
  expect(screens.filter(({ code }) => code.includes('"chevron-right"')).map(({ path }) => path).sort()).toEqual(["plugins/desktop/calendar.js", "plugins/desktop/chats.js", "plugins/desktop/menu.js", "plugins/desktop/settings.js", "plugins/wui/chats.js", "plugins/wui/filters.js", "plugins/wui/menu.js", "plugins/wui/settings.js"]);
  expect(wrong(screens.filter(({ path }) => path.startsWith("plugins/wui/") && path !== "plugins/wui/thread.css"), ({ code }) => /\.icon[^{}]*\{[^}]*rotate\(-?90deg/.test(code))).toEqual([]);
});

test("there are no dependencies, but the library of a plugin, which stays in its folder", () => {
  expect(wrong(scripts.filter(({ path }) => !Object.keys(LIBRARIES).some((plugin) => path === `${plugin}/sdk/entry.js`)), ({ code }) => importsOf(code).some(({ from }) => !/^(\.|\/(ui|client|palette)\.js$|node:|bun:|guri(\/ui)?$)/.test(from)))).toEqual([]);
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

test.each([["the screens share", SHARED], ["goes into a machine", SENT]])("what %s has every file that it loads, so a binary has it too", (_, names) => {
  const loaded = names.flatMap((name) => [...files.find(({ path }) => path === `src/${name}`).code.matchAll(/^(?:import|export) .*?from "\.\/(.+?)"/gm)].map((match) => match[1]));
  expect(loaded.filter((name) => !names.includes(name))).toEqual([]);
});

test("what is imported from another file is there, also in the tests that only run on a Mac", () => {
  const missing = scripts.flatMap(({ path, code }) => [...code.matchAll(/^import \{(.+?)\} from "(\..+?\.js)"/gm)].flatMap(([, names, from]) => {
    const file = join(path, "..", from);
    if (made(file)) return [];
    const given = files.find((one) => one.path === file)?.code ?? "";
    return names.split(",").map((name) => name.trim().split(" as ")[0]).filter((name) => !new RegExp(`^export [^(\\n]*\\b${name}\\b`, "m").test(given)).map((name) => `${path}: ${name}`);
  }));
  expect(missing).toEqual([]);
});

test("the core does not need any plugin, and a plugin only imports guri", () => {
  expect(wrong(scripts.filter(({ path }) => path.startsWith("src/")), ({ code }) => importsOf(code).some(({ from }) => from.includes("plugins/")))).toEqual([]);
  expect(wrong(scripts.filter(({ path }) => path.startsWith("plugins/")), ({ code }) => importsOf(code).some(({ from }) => from.startsWith("../")))).toEqual([]);
});

test("the core does not know any provider, or its models", () => {
  expect(wrong(files.filter(({ path }) => path.startsWith("src/")), ({ code }) => /claude|anthropic|opus|sonnet|haiku|fable/i.test(code))).toEqual([]);
});

test("only the plugin of a service of machines names it, and no host knows who answers for the bots", () => {
  expect(wrong(files.filter(({ path }) => /^(src|plugins\/(?!boat\/))/.test(path)), ({ code }) => /\bboat\b/i.test(code))).toEqual([]);
  expect(wrong(files.filter(({ path }) => /^plugins\/(boat|machine)\//.test(path)), ({ code }) => /claude|anthropic/i.test(code))).toEqual([]);
});

test("a plugin that is not a UI does not know any", () => {
  const manifests = files.filter(({ path }) => /^plugins\/[^/]+\/plugin\.json$/.test(path)).map(({ path, code }) => ({ folder: path.replace("plugin.json", ""), opened: code.match(/"([a-z0-9_-]+)\/ui\/open"/)?.[1] }));
  const uis = manifests.filter(({ opened }) => opened);
  expect(uis.map(({ opened }) => opened)).toEqual(["desktop", "join", "tui", "wui"]);
  const others = files.filter(({ path }) => path.startsWith("plugins/") && !uis.some(({ folder }) => path.startsWith(folder)));
  expect(wrong(others, ({ code }) => uis.some(({ opened }) => code.includes(`${opened}/`)))).toEqual([]);
});

test("the core does not know any service that a bridge reaches", () => {
  expect(wrong(files.filter(({ path }) => path.startsWith("src/")), ({ code }) => /telegram|whatsapp|\be-?mail\b|\bimap\b|\bsmtp\b/i.test(code))).toEqual([]);
});

test("the text is tidy", () => {
  expect(wrong(files, ({ code }) => /[ \t]+$/m.test(code) || /\r|\t/.test(code) || !code.endsWith("\n") || code.endsWith("\n\n"))).toEqual([]);
});

/** What one screen has and another does not, on purpose. */
const ON_PURPOSE = {
  "preview isVideo: wui,desktop": "the card of Rubric reads it there",
  "preview plays: desktop": "the window has a press open the video: the library that draws it plays one, but without controls",
  "preview still: tui": "the terminal draws no pictures",
  "setting terminal: wui": "src/panel.js takes those options out for a screen that is not a terminal",
  "offers listener: tui": "a terminal has no microphone",
  "offers listsAll: desktop,tui": "only a phone has room for every name: they go over the field of the others",
  "offers modes: wui": "the browser has every mode, which is what there is without it",
  "offers sure: wui": "the browser shows what is asked in its own dialog",
  "row folds: tui": "src/center.js opens what a row has inside, and only a click and an address have to know which rows do",
  "offers pickPicture: tui": "a terminal cannot choose a file: its path is written",
  "offers readPicture: wui,desktop": "they open the picker of files of the system, and a terminal takes the path of one",
};
/** What is missing today. A line goes when its screen has it. */
const MISSING = {
  "offers resize: desktop": "only the terminal has the keys + and - for more or fewer rows of a part of a sidebar",
};

test("what is defined once in src/ and a screen draws, the other screens draw too", () => {
  const codeOf = (path) => scripts.find((one) => one.path === path).code;
  const screens = Object.fromEntries(["wui", "desktop", "tui"].map((screen) => [screen, scripts.filter(({ path }) => path.startsWith(`plugins/${screen}/`)).map(({ code }) => withoutComments(code)).join("\n")]));
  const typeOf = (path, name) => codeOf(path).split("\n").find((line) => new RegExp(`@typedef .*\\}\\} ${name}\\b`).test(line));
  const properties = (path, name) => [...new Set([...typeOf(path, name).matchAll(/[{,;] (\w+)\??:/g)].map((match) => match[1]))];
  const option = codeOf("src/settings.js").match(/@typedef \{object\} Option[^]*?\*\//)[0];
  /** A property that is read or given, and a value that is compared or has its own function. */
  const read = (name) => new RegExp(`\\.${name}\\b|[{,(]\\s*(\\.\\.\\.)?${name}\\s*(?=[,}:=])|"${name}"`);
  const value = (name) => new RegExp(`["'\`]${name}["'\`]|^\\s*(async )?${name}\\s*[(:]|[{,] ?${name}[(:]`, "m");
  const defined = {
    view: [value, [...new Set([...typeOf("src/types.js", "View").matchAll(/kind\??: "(\w+)"/g), ...codeOf("src/center.js").matchAll(/kind: "(\w+)"/g)].map((match) => match[1]))]],
    preview: [read, properties("src/previews.js", "Card")],
    card: [read, properties("src/types.js", "Card")],
    row: [read, properties("src/types.js", "ViewRow")],
    action: [read, properties("src/types.js", "ViewAction")],
    setting: [read, [...option.matchAll(/@property \{.*\} \[?(\w+)/g)].map((match) => match[1])],
    type: [value, option.match(/@property \{(.*)\} type/)[1].match(/\w+/g)],
    field: [read, properties("src/settings.js", "Field")],
    menu: [read, properties("src/options.js", "Option")],
    offers: [(name) => new RegExp(`\\b${name}\\b`), codeOf("src/navigation.js").match(/createNavigation\(\{([^}]*)\}/)[1].match(/\w+/g)], // what a screen gives, to have it
  };
  const drift = Object.entries(defined).flatMap(([what, [pattern, names]]) => {
    expect(names.length, what).toBeGreaterThan(2);
    return names.flatMap((name) => {
      const without = Object.keys(screens).filter((screen) => !pattern(name).test(screens[screen]));
      return without.length && without.length < 3 ? [`${what} ${name}: ${without}`] : [];
    });
  });
  expect(drift.sort()).toEqual(Object.keys({ ...ON_PURPOSE, ...MISSING }).sort());
});
