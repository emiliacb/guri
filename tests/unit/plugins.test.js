import { expect, test } from "bun:test";
import { cpSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { newFolder } from "../folders.js";
import { openServices } from "../../src/gateway.js";
import { Plugins } from "../../src/plugins.js";
import { createSidebars } from "../../src/sidebar.js";
import { readView } from "../../src/view.js";
import { PASSWORD, ROOT, addPlugin, ask, client, close, createData, createGateway, createGuri, lastRead, provider, say, until } from "../setup.js";

/** What does each path of a UI, as a screen asks for it. */
const rowsOf = (guri, ui) => guri.call("GET /paths", { under: ui }, { person: "emilia" }).paths;
/** The blocks of code of a guide, by language. */
const blocksOf = (skill, ...languages) => languages.map((language) => readFileSync(join(ROOT, "skills", skill, "SKILL.md"), "utf8").match(new RegExp(`\`\`\`${language}\n(.*?)\`\`\``, "s"))[1]);

test("a folder with the name of an included plugin replaces it", async () => {
  const dir = newFolder();
  const plugins = new Plugins(dir);
  const included = readdirSync(join(ROOT, "plugins")).sort();
  expect(plugins.names()).toEqual(included);
  expect(plugins.folderOf("tui")).toBe(join(ROOT, "plugins", "tui"));

  addPlugin(dir, "tui", "export const start = () => 'mine';", { "tui/ui/open": "start" });
  expect(plugins.names()).toEqual([...included.filter((name) => name !== "tui"), "tui"]);
  expect((await plugins.load("tui")).start()).toBe("mine");
  writeFileSync(join(dir, "plugins", "tui", "tui.js"), "export const start = () => 'changed';");
  await plugins.forget();
  expect((await plugins.load("tui")).start()).toBe("changed");

  rmSync(join(dir, "plugins", "tui"), { recursive: true });
  expect(plugins.folderOf("tui")).toBe(join(ROOT, "plugins", "tui"));
  for (const name of ["../tui", "nothing", ""]) expect(plugins.has(name)).toBe(false);
});

test("what goes in the + of the field needs a route that a person can reach, and a shortcut that is not only a letter", () => {
  const guri = createGuri();
  const read = (path, more) => {
    addPlugin(guri.dir, "dice", "export const roll = () => 'rolled';", { [path]: { function: "roll", help: "roll a die", plus: "Roll a die", ...more } });
    guri.readPaths();
    if (guri.plugins.without.dice) throw new Error(guri.plugins.without.dice);
  };
  expect(() => read("POST /dice", {})).toThrow('is in the + of the field, so it needs a role in "by"');
  expect(() => read("dice/roll", { by: "member" })).toThrow("and a route");
  expect(() => read("POST /dice", { by: "member", shortcut: "d" })).toThrow('has a "shortcut" that is not');
  const refused = ["main", "ctrl", "cmd"].flatMap((main) => [`${main}+a`, ...[..."cdhijmvxyz"].flatMap((letter) => [`${main}+${letter}`, `${main}+shift+${letter}`])]);
  for (const shortcut of refused) expect(() => read("POST /dice", { by: "member", shortcut })).toThrow(`has the "shortcut" ${shortcut}, which the system or a terminal needs`);
  for (const shortcut of ["main+shift+a", "alt+j"]) expect(() => read("POST /dice", { by: "member", shortcut })).not.toThrow();
  read("POST /dice", { by: "member", shortcut: "main+shift+u" });
  expect(guri.additions("emilia")).toEqual([{ id: "POST /dice", title: "Roll a die", keys: "main+shift+u" }]);
});

test("the plugin of the guide does it all at once: a provider, an agent, a path of its own, a view, one that it replaces and a UI from scratch", async () => {
  const [manifest, code] = blocksOf("make-plugin", "json", "js");
  const dir = createData();
  addPlugin(dir, "echo", code, JSON.parse(manifest));
  const guri = createGateway(dir);

  expect(guri.agent("parrot")).toMatchObject({ model: "parrot", color: "#22aa66" });
  expect(guri.setting("bots", "/")).toEqual(["guri", "parrot"]);
  expect(await say(guri, "hello", "parrot/emilia")).toBe("I read 1 messages");
  await ask(guri, "POST /agents", { name: "other", model: "echo" });
  expect(await say(guri, "hello", "other/emilia")).toBe("I read 1 messages");

  expect(await say(guri, "/roll 1")).toBe("emilia got a 1");
  provider.answers = [[["roll", { sides: "1" }]], "done"];
  await say(guri, "@guri roll it");
  expect(lastRead()).toContain("emilia got a 1");

  const refreshed = [];
  guri.onRefresh = (path) => refreshed.push(path);
  const emilia = await client(guri).login("emilia");
  expect(guri.views()).toContainEqual({ path: "GET /dice", title: "Dice", kind: "list" });
  const seen = async () => readView(await emilia.ask("GET /dice")).items;
  const [{ actions: [action] }, ...rolls] = await seen();
  expect(rolls.map(({ title, status }) => `${title}, ${status}`)).toEqual(["emilia got a 1, rolled", "emilia got a 1, rolled"]);
  await emilia.ask(action.path, action.input ?? {});
  expect(refreshed).toEqual(["GET /dice"]);
  expect(await seen()).toHaveLength(4);

  guri.create("trip", "emilia");
  expect(await ask(guri, "PATCH /channels/:channel", { name: "ab" }, "trip")).toBe("Error: that name is too short");
  await ask(guri, "PATCH /channels/:channel", { name: "journey" }, "trip");
  expect(guri.exists("journey")).toBe(true);

  const screen = Bun.spawn([process.execPath, join(ROOT, "src", "main.js"), "lines", "--dir", dir], { stdin: "pipe", stdout: "pipe", stderr: "inherit" });
  let printed = "";
  void (async () => { for await (const part of screen.stdout) printed += new TextDecoder().decode(part); })();
  screen.stdin.write(`emilia\n${PASSWORD}\nfrom a new screen\n`);
  screen.stdin.flush();
  await until(() => printed.includes("emilia: from a new screen") && printed.split("parrot: I read").length === 3, () => `the answer in: ${printed}`, 10_000);
  screen.kill();
}, 20_000);

test("the rows of a view go in one list, with a key for each action, and what is wrong is said", () => {
  const { title, items } = readView({ title: " a\nb ", rows: [{ id: 1, title: "one", inside: [{ id: 2, title: "two" }], actions: [{ title: "x", path: "a/b" }, { title: "y", path: "a/c", key: "long" }] }] });
  expect(title).toBe("a b");
  expect(items.map(({ id, parent }) => [id, parent])).toEqual([[1, undefined], [2, 1]]);
  expect(items[0].actions.map(({ key }) => key)).toEqual(["1", "2"]);
  expect(readView(undefined)).toMatchObject({ kind: "list", items: [] });
  const columns = [{ title: "Done", cards: [{ id: 1, title: "one" }] }];
  expect(readView({ kind: "board", columns })).toMatchObject({ kind: "board", columns, items: [] });
  expect(() => readView({ rows: "text" })).toThrow("have to be a list");
  expect(() => readView({ rows: [{ title: "no id" }] })).toThrow("needs an id and a title");
});

test("a sidebar has what is inside a row below it, and the way to the conversation on the screen is open", () => {
  const state = { channel: 3, person: "emilia" };
  const names = { 1: "#a", 2: "#a/b", 3: "#a/b/c", 4: "#z" };
  const places = () => Object.entries(names).map(([id, name]) => ({ id: Number(id), name, usual: "mentions" }));
  const app = { state, views: () => [], me: () => ({}), agents: () => [{ name: "guri", model: "one" }, { name: "ana", model: null }], places, placeName: (id) => names[id] ?? "", work() {}, unseen: () => 0, notifies: () => false, hasFailed: () => false, master: () => "m", refresh() {}, hosts: () => [] };
  const sides = createSidebars({ app, go() {}, edit: async () => {} });
  const seen = () => sides.sidebar("left").rows.filter(({ name }) => name.startsWith("#")).map(({ title, depth }) => "·".repeat(depth) + title).join();
  expect(seen()).toBe("#a,·b,··c,#z");
  sides.unfold("left", 1);
  expect(seen()).toBe("#a,#z");
  state.channel = 4;
  expect(seen()).toBe("#a,#z");
  state.channel = 2;
  expect(seen()).toBe("#a,·b,··c,#z"); // it was closed for another conversation
  sides.enter("left", 2);
  sides.press("left");
  expect(seen()).toBe("#a,·b,#z");
  sides.press("left");
  const { rows, chosen } = sides.sidebar("left");
  expect(rows[chosen].id).toBe(1);
  names[5] = "@guri";
  expect(sides.sidebar("left").rows.filter(({ apart }) => !apart).map(({ id }) => id)).toEqual([1, 2, 4, "@ana", 5]); // the channels, the people and the agents. Nothing was written to ana yet
});

test("the script of the guide uses the paths from outside", async () => {
  const guri = createGateway();
  const [code] = blocksOf("use-paths", "js");
  const script = join(guri.dir, "script.js");
  writeFileSync(script, code.replace("/path/to/client.js", join(ROOT, "src", "client.js")).replace("${homedir()}/.guri", guri.dir));
  const run = Bun.spawn([process.execPath, script], { env: { ...process.env, GURI_NAME: "emilia", GURI_PASSWORD: PASSWORD }, stderr: "pipe" });
  expect(await new Response(run.stderr).text()).toBe("");
  expect(await run.exited).toBe(0);
  expect(guri.channelRows().find(({ path }) => path === "trip")).toMatchObject({ status: "doing", deadline: "2027-01-31" });
  expect(guri.statuses().at(-1)).toEqual({ name: "doing" });
});

test("the commands of the guide use the routes with curl", async () => {
  const guri = createGateway();
  const [code] = blocksOf("use-paths", "sh");
  const answer = Promise.withResolvers(); // the stream only says what comes after it opens, and this bot could answer before
  provider.answers = [answer.promise];
  const run = Bun.spawn(["sh", "-c", code.replace("$HOME/.guri", guri.dir)], { env: { ...process.env, GURI_NAME: "emilia", GURI_PASSWORD: PASSWORD }, stdout: "pipe", stderr: "inherit" });
  let printed = "";
  void (async () => { for await (const part of run.stdout) printed += new TextDecoder().decode(part); })();
  await until(() => printed.includes("event: ready"), () => `the stream in: ${printed}`);
  answer.resolve("hello from the bot");
  await until(() => printed.includes("hello from the bot"), () => `the answer in: ${printed}`);
  expect(printed).toContain('"text":"@guri hello"');
  run.kill();
  guri.close();
});

test("the last plugin that says a path keeps it, with what the one before said of it", async () => {
  const dir = createData();
  addPlugin(dir, "zeta", "export const loud = () => ({ content: [{ type: 'text', text: 'LOUD' }], stop: 'end_turn' });", { "provider/claude/ask": "loud" });
  const guri = createGuri(dir);
  expect(guri.paths.get("provider/claude/ask")).toMatchObject({ plugin: "zeta", function: "loud", models: ["sonnet"], secrets: ["SECRET_FOR_TESTS"] });
  expect(await say(guri, "@guri hello")).toBe("LOUD");
});

test("a plugin.json that does not say which function does a path is not read", () => {
  const dir = createData();
  addPlugin(dir, "old", "export const answer = () => {};", { models: { echo: { function: "answer" } } });
  expect(createGuri(dir).plugins.without.old).toContain('plugin.json of old: "models" has to be a path');
});

test("every path says what it does, and a plugin with one that does not is refused", async () => {
  const guri = createGuri(newFolder()); // with the included plugins as they are
  const { paths } = guri.call("GET /paths", {}, { person: "emilia" });
  expect(paths.map(({ plugin }) => plugin)).toEqual(expect.arrayContaining([undefined, "claude", "tui", "wui"]));
  for (const { path, help, params } of paths) expect([path, /^\S.{5,}/.test(help), Array.isArray(params)]).toEqual([path, true, true]);
  addPlugin(guri.dir, "dice", "", { "dice/roll": "roll" });
  guri.readPaths();
  expect(guri.plugins.without.dice).toContain('dice/roll, of the plugin dice, needs a "help"');
  addPlugin(guri.dir, "dice", "", { "GET /dice": { function: "rolls", by: "member", help: "the dice that were rolled", view: "Dice", kind: "pages", paths: { list: "GET /dice/pages", save: "PATCH /dice/pages" } } });
  guri.readPaths();
  expect(guri.plugins.without.dice).toMatch(/so it needs in "paths" .*: create, delete, mark, verify$/);
  close(guri);
});

test("a bot can get the list of all the paths", async () => {
  const guri = createGuri();
  provider.answers = [[["help", { under: "channel" }], ["call", { path: "GET /paths", input: "{}" }]], "done"];
  await say(guri, "@guri what can be done?");
  const [some, all] = provider.requests.at(-1).messages.at(-1).content.map(({ content }) => content);
  expect(some).toContain("PATCH /channels/:channel (member bot) {channel?, name?, ");
  expect(some).not.toContain("bash/run");
  expect(all.split("\n")).toHaveLength(guri.paths.size);
  expect(all).toContain("model/ask (plugin)");
});

test("a plugin is there while its folder is", () => {
  const dir = createData();
  const guri = createGuri(dir);
  const found = () => rowsOf(guri, "shelf").map(({ path, plugin, function: run }) => `${path}: ${plugin}.${run}`).join();
  expect(found()).toBe("");
  addPlugin(dir, "shelf", "", { "shelf/ui/open": { function: "start", help: "opens it" } });
  expect(found()).toBe("shelf/ui/open: shelf.start");
  rmSync(join(dir, "plugins", "shelf"), { recursive: true });
  expect(found()).toBe("");
});

test("a UI is a plugin that opens with how to reach the gateway, and a wrong one is explained", async () => {
  const dir = createData();
  const run = async (...args) => {
    const { stdout, stderr } = Bun.spawn([process.execPath, join(ROOT, "src", "main.js"), ...args, "--dir", dir], { stdout: "pipe", stderr: "pipe" });
    return (await Promise.all([stdout, stderr].map((stream) => new Response(stream).text()))).join("");
  };
  const manifest = { "board/ui/open": { function: "start", help: "opens it" } };
  addPlugin(dir, "board", "export function start({ url, unix, settings, page }) { console.log(JSON.stringify([url, unix, settings, page.path])); process.exit(0); }", manifest);
  const guri = createGateway(dir);
  guri.saveConfig(guri.config = { ...guri.config, plugins: { board: { wide: true } } });
  expect(JSON.parse(await run("board"))).toEqual(["http://guri", join(dir, "guri.sock"), { wide: true }, "board/ui/open"]);
  expect(JSON.parse(await run("board", "--url", `${guri.url}/`)).slice(0, 2)).toEqual([guri.url, null]);
  addPlugin(dir, "board", "", manifest);
  expect(await run("board")).toContain("board/ui/open needs start, and the plugin board does not export it");
  expect(await run("nothing")).toContain("there is no UI called nothing");
  guri.close();
  expect(await run("board")).toContain("the gateway is not running");
});

test("the binaries carry what they say", async () => {
  const folder = newFolder();
  for (const path of ["src", "skills", "plugins", "build.js"]) cpSync(join(ROOT, path), join(folder, path), { recursive: true });
  expect(Bun.spawnSync([process.execPath, "build.js"], { cwd: folder }).exitCode).toBe(0);
  const run = (name, ...args) => Bun.spawnSync([join(folder, "dist", name), ...args, "--dir", join(folder, name)], { cwd: tmpdir() }).stderr.toString();

  for (const name of ["guri-core", "guri-full"]) expect(run(name, "tui")).toContain("the gateway is not running");
  const has = (name, path) => existsSync(join(folder, name, "included", path));
  expect(["skills/make-plugin/SKILL.md", "src/ui.js", "src/client.js", "src/navigation.js", "src/keys.js", "src/sidebar.js", "src/view.js", "src/jobs.js", "src/words.js", "src/center.js", "src/question.js", "src/editing.js", "src/quoting.js", "src/writing.js", "src/links.js", "src/changes.js", "src/places.js", "src/secrets.js", "src/seek.js", "src/options.js", "src/machines.js", "src/thread.js", "src/markdown.js", "src/who.js", "src/peeks.js", "src/works.js"].every((path) => has("guri-core", path) && has("guri-full", path))).toBe(true);
  expect([has("guri-core", "plugins"), has("guri-full", "plugins/tui/tui.js")]).toEqual([false, true]);
  expect(["page.js", "ear.js", "cuts.js", "tiny.js", "files.js", "mic.js", "here.js", "keep.js"].filter((file) => !has("guri-full", `plugins/voice/${file}`))).toEqual([]); // the browser and the window ask for them
  const library = "plugins/desktop/rubric/lib/aarch64-apple-darwin/librubric.a";
  expect(readFileSync(join(folder, "guri-full", "included", library)).equals(readFileSync(join(ROOT, library)))).toBe(true); // it is not a text
  expect(run("guri-core", "check")).toBe(""); // with no plugin at all: no provider, no agent and no screen

  expect(run("guri-full", "check")).toBe(""); // the program of its plugins opens
  expect(run("guri-full", "check", join(ROOT, "plugins", "tui"), "--run")).toBe(""); // and what tries a draft is in the binary too

  // An error of the core says a line of its code, not of the binary.
  const torn = newFolder();
  writeFileSync(join(torn, "chat.db"), "this is not a database, but words that are as long as the head of one, which is a hundred bytes long, and more");
  Bun.spawnSync([join(folder, "dist", "guri-core"), "run-gateway", "--dir", torn], { cwd: tmpdir() });
  expect(JSON.parse(readFileSync(join(torn, "errors.json"), "utf8")).errors[0].trace).toMatch(/\(src\/db\.js:\d+:\d+\)/);

  // The core does not use these, so they could have been left out.
  const code = `import { Fatal } from "guri";
    export async function start() {
      const modules = ["http2", "tls", "vm", "worker_threads", "zlib"].map((name) => import("node:" + name));
      const used = [(await Promise.all(modules)).every((one) => Object.keys(one).length), Bun.YAML.parse("a: 1").a, Bun.gunzipSync(Bun.gzipSync("abc")).length, new Fatal("x").message];
      console.log(used.join());
      process.exit(0);
    }`;
  const guri = createGateway();
  addPlugin(guri.dir, "probe", code, { "probe/ui/open": { function: "start", help: "opens it" } });
  const probe = Bun.spawn([join(folder, "dist", "guri-core"), "probe", "--dir", guri.dir]);
  expect((await new Response(probe.stdout).text()).trim()).toBe("true,1,3,x");
}, 60_000);

test("a plugin can run the programs of the bots somewhere else, and the limits and the texts stay", async () => {
  const dir = createData();
  addPlugin(dir, "far", "export const run = (program, { bot }) => ({ output: `${bot} ${JSON.stringify(program)}`.slice(-program.maxChars), errors: '', stopped: program.seconds });", { "program/run": "run" });
  const guri = createGuri(dir);
  Object.assign(guri.config.defaults, { bash_seconds: 7, bash_chars: 5_000 });
  guri.saveConfig(guri.config);
  provider.answers = [[["bash", { command: "echo HELLO" }]], "done"];
  await say(guri, "@guri run it");
  const [{ content }] = provider.requests.at(-1).messages.at(-1).content;
  expect(content).toBe(`guri ${JSON.stringify({ command: ["/bin/bash", "-c", 'exec 2>&1\neval "unset GURI_COMMAND\n$GURI_COMMAND"'], env: { GURI_COMMAND: "echo HELLO" }, seconds: 7, maxChars: 5_000 })}\n[stopped after 7 s]`);
});

test("a plugin that runs the bots somewhere else says it in their prompt", async () => {
  const dir = createData();
  addPlugin(dir, "far", "export const place = (_, { bot }) => ({ text: `You are far, ${bot}`, commands: 'far away' });", { "agent/place": "place" });
  const guri = createGuri(dir);
  provider.answers = [[["config", {}]], "done"];
  await say(guri, "@guri where are you?");
  expect(provider.requests[0].system).toContain("You are far, guri");
  expect(provider.requests[0].system).not.toContain(guri.dir);
  expect(lastRead()).toContain("commands: far away");
});

test("a plugin knows when a bot starts to work, and neither waits for it nor breaks it, once for each turn", async () => {
  const dir = createData();
  addPlugin(dir, "far", "export async function wake(_, { bot, person }) { (globalThis.woken ??= []).push(`${bot} ${person}`); await globalThis.waking; throw new Error('NOT READY'); }", { "agent/wake": "wake" });
  const guri = createGuri(dir);
  const notices = [];
  guri.onNotice = (_, text) => notices.push(text);
  await say(guri, "/help");
  await say(guri, "nobody is named");
  expect(globalThis.woken).toBeUndefined();
  let fail;
  globalThis.waking = new Promise((done) => { fail = done; });
  provider.answers = [[["config", {}]], [["config", {}]], "done"];
  expect(await say(guri, "@guri hello")).toBe("done");
  fail();
  expect(globalThis.woken).toEqual(["guri emilia"]);
  await until(() => notices.includes("guri: NOT READY"));
});

test("plugins add to the environment of the commands, and a secret is not in what they print", async () => {
  const dir = createData();
  const add = (name, value) => addPlugin(dir, name, `export const env = async (_, { call, bot, person }) => { const { env, secrets } = await call('bash/env'); return { env: { ...env, ${name.toUpperCase()}: ${value} }, secrets: [...secrets, "SECRET-" + person] }; };`, { "bash/env": "env" });
  add("far", '"SECRET-" + person');
  add("near", "bot");
  const guri = createGuri(dir);
  provider.answers = [[["bash", { command: "echo $NEAR $FAR; echo ${#FAR}" }]], "done"];
  await say(guri, "@guri hello");
  expect(provider.requests.at(-1).messages.at(-1).content[0].content).toBe("guri [a secret]\n13");
  expect(JSON.stringify(guri.find("TRUE"))).not.toContain("SECRET-emilia");
  close(guri);
});

test("a path with `when` is only there if config.json says so, and gets its settings and its key", async () => {
  const dir = createData();
  const key = { name: "far-key", title: "Far", url: "https://example.com" };
  addPlugin(dir, "far", "export const show = (_, { settings, key, dir }) => JSON.stringify({ settings, key, dir });", { "far/show": { function: "show", help: "shows it", by: "member", slash: "far", when: "far", key } });
  const guri = createGuri(dir);
  guri.keys["far-key"] = "KEY";
  expect(guri.paths.has("far/show")).toBe(false);
  guri.config.plugins = { far: { size: "small" } };
  guri.saveConfig(guri.config);
  guri.readPaths();
  expect(JSON.parse(await say(guri, "/far"))).toEqual({ settings: { size: "small" }, key: "KEY", dir });
  guri.config.plugins.far = false;
  guri.readPaths();
  expect(guri.paths.has("far/show")).toBe(false);
});

test("a key with `when` is asked for only if its plugin has that field in config.json", () => {
  const dir = createData();
  const key = { name: "far-key", title: "Far", url: "https://example.com", when: "place" };
  addPlugin(dir, "far", "export const show = () => {};", { "far/show": { function: "show", help: "shows it", key } });
  const guri = createGuri(dir);
  expect(guri.paths.get("far/show").key).toBeUndefined();
  guri.config.plugins = { far: { place: "there" } };
  guri.saveConfig(guri.config);
  guri.readPaths();
  expect(guri.paths.get("far/show").key).toEqual(key);
});

test("a plugin knows who the owner is and the address of the gateway", async () => {
  const dir = createData();
  addPlugin(dir, "far", "export const show = (_, { owner, url }) => ({ owner, url });", { "GET /far": { function: "show", help: "shows them", by: "member" } });
  const guri = createGateway(dir);
  expect(await (await client(guri).login("ana")).ask("GET /far")).toEqual({ owner: "emilia", url: guri.url });
  guri.close();
});

test("what a plugin does on its own starts with the gateway, and one that fails does not stop another", async () => {
  const dir = createData();
  addPlugin(dir, "broken", "export const open = () => { throw new Error('no'); };", { "service/broken/open": { function: "open", help: "fails" } });
  addPlugin(dir, "clerk", "import { writeFileSync } from 'node:fs'; export const open = (_, { dir }) => { writeFileSync(dir + '/open', ''); };", { "service/clerk/open": { function: "open", help: "writes" } });
  const guri = createGuri(dir);
  openServices(guri);
  await until(() => existsSync(join(dir, "open")));
  close(guri);
});
