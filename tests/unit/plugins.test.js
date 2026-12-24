import { expect, test } from "bun:test";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Plugins } from "../../src/plugins.js";
import { FEATURES, connectUi } from "../../src/ui.js";
import { ROOT, addPlugin, createData, createGateway, createGuri, say } from "../setup.js";

const rowsOf = (guri, ui) => guri.plugins.rowsOf(ui, guri.sql("SELECT * FROM ui WHERE ui = ?", ui));

test("a folder with the name of an included plugin replaces it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "guri-test-"));
  const plugins = new Plugins(dir);
  expect(plugins.names()).toEqual(["claude", "tui", "wui"]);
  expect(plugins.folderOf("tui")).toBe(join(ROOT, "plugins", "tui"));

  addPlugin(dir, "tui", "export const start = () => 'mine';", { ui: { tui: { "ui/open": "start" } } });
  expect((await plugins.load("tui")).start()).toBe("mine");
  writeFileSync(join(dir, "plugins", "tui", "tui.js"), "export const start = () => 'changed';");
  await plugins.forget();
  expect((await plugins.load("tui")).start()).toBe("changed");

  rmSync(join(dir, "plugins", "tui"), { recursive: true });
  expect(plugins.folderOf("tui")).toBe(join(ROOT, "plugins", "tui"));
  for (const name of ["../tui", "nothing", ""]) expect(plugins.has(name)).toBe(false);
});

test("the example of the skill works", async () => {
  const skill = readFileSync(join(ROOT, "skills", "make-plugin", "SKILL.md"), "utf8");
  const [code, manifest] = ["js", "json"].map((language) => skill.match(new RegExp(`\`\`\`${language}\n(.*?)\`\`\``, "s"))[1]);
  const dir = createData();
  addPlugin(dir, "echo", code, JSON.parse(manifest));
  const guri = createGuri(dir);
  await say(guri, "/agent parrot echo");
  expect(await say(guri, "hello", "parrot/emilia")).toBe("I read 1 messages");
});

test("a plugin is there while its folder is, and the table ui goes over what it says", () => {
  const dir = createData();
  const guri = createGuri(dir);
  const found = () => rowsOf(guri, "board").map(({ plugin, function: run }) => `${plugin}.${run}`).join();
  expect(found()).toBe("");
  addPlugin(dir, "board", "", { ui: { board: { "ui/open": "start" } } });
  expect(found()).toBe("board.start");
  guri.sql("INSERT INTO ui VALUES ('board', 'ui/open', 'tui', 'mine')");
  expect(found()).toBe("tui.mine");
  guri.sql("UPDATE ui SET plugin = 'gone'");
  expect(found()).toBe("board.start");
  rmSync(join(dir, "plugins", "board"), { recursive: true });
  expect(found()).toBe("");
});

test("every feature of tui is connected, and a wrong row is explained", async () => {
  const guri = createGuri();
  const rows = rowsOf(guri, "tui");
  const change = (feature, changes) => connectUi(rows.map((row) => row.feature === feature ? { ...row, ...changes } : row), (name) => guri.plugins.load(name));
  expect(Object.keys(await change())).toHaveLength(Object.keys(FEATURES).length - 1);
  expect(change("work/show", { function: "nothing" })).rejects.toThrow("work/show needs nothing");
  expect(change("work/show", { plugin: "../../etc" })).rejects.toThrow("not a valid plugin");
  expect(change("work/show", { feature: "x/y" })).rejects.toThrow("no feature called x/y");
  expect(change("message/list", { feature: "work/show" })).rejects.toThrow("nothing does message/list");
});

test("the binaries carry what they say", async () => {
  const folder = mkdtempSync(join(tmpdir(), "guri-test-"));
  for (const path of ["src", "skills", "plugins", "build.js"]) cpSync(join(ROOT, path), join(folder, path), { recursive: true });
  expect(Bun.spawnSync([process.execPath, "build.js"], { cwd: folder }).exitCode).toBe(0);
  const run = (name, ...args) => Bun.spawnSync([join(folder, "dist", name), ...args, "--dir", join(folder, name)], { cwd: tmpdir() }).stderr.toString();

  for (const name of ["guri-core", "guri-full"]) expect(run(name, "tui")).toContain("the gateway is not running");
  const has = (name, path) => existsSync(join(folder, name, "included", path));
  expect(["skills/make-plugin/SKILL.md", "src/ui.js"].every((path) => has("guri-core", path) && has("guri-full", path))).toBe(true);
  expect([has("guri-core", "plugins"), has("guri-full", "plugins/tui/tui.js")]).toEqual([false, true]);

  // The core does not use these, so they could have been left out.
  const code = `import { Fatal } from "guri";
    export async function start() {
      const modules = ["http2", "vm", "worker_threads", "zlib"].map((name) => import("node:" + name));
      const used = [(await Promise.all(modules)).every((one) => Object.keys(one).length), Bun.YAML.parse("a: 1").a, Bun.gunzipSync(Bun.gzipSync("abc")).length, new Fatal("x").message];
      console.log(used.join());
      process.exit(0);
    }`;
  const guri = createGateway();
  addPlugin(guri.dir, "probe", code, { ui: { probe: { "ui/open": "start" } } });
  const probe = Bun.spawn([join(folder, "dist", "guri-core"), "probe", "--dir", guri.dir]);
  expect((await new Response(probe.stdout).text()).trim()).toBe("true,1,3,x");
}, 60_000);
