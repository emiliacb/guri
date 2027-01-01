/** guri tries a plugin apart before it uses it: when it is written nothing of it runs, and with the yes it runs in a copy. */
import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newFolder } from "../folders.js";
import { PASSWORD, ROOT, addPlugin, client, createData, createGateway, until } from "../setup.js";

setDefaultTimeout(60_000);
const guri = createGateway();
const emilia = await client(guri).login("emilia");
const { PATH, TMPDIR } = process.env;
const temporary = process.env.TMPDIR = newFolder(); // where each try has its folder
afterAll(() => {
  guri.close();
  Object.assign(process.env, { PATH, TMPDIR });
  if (TMPDIR === undefined) delete process.env.TMPDIR;
});

const ran = join(newFolder(), "ran");
const RUNS = `import { appendFileSync } from "node:fs"; appendFileSync(${JSON.stringify(ran)}, "x");`;
const READ = { function: "read", by: "member", help: "for the tests" };
const paths = (name, more) => JSON.stringify({ ...more, [`GET /${name}`]: READ });
const good = "export const read = () => ({ says: 'hi' });";
const write = async (name, files) => (await guri.call("PATCH /drafts/:name/files", { name, files }, { person: "emilia" })).text;
const failed = async (name) => (await guri.call("GET /drafts/:name/files", { name }, { person: "emilia" })).failed;
const optionOf = async (name, me = emilia) => (await me.ask("GET /settings?section=plugins")).sections[0].groups.flatMap(({ options }) => options).find((one) => one.name === `draft.${name}`);
const use = async (name, me = emilia) => (await me.ask(`PUT /drafts/${name}`, { version: (await optionOf(name, me)).change.input.version })).text;

test("what is wrong is known when it is written, with the file and the line, and nothing of it runs", async () => {
  for (const [name, files, says] of [
    ["torn", { "torn.js": `${RUNS}\nexport const read = () => {`, "plugin.json": paths("torn") }, "torn.js:2: "],
    ["alone", { "alone.js": `${RUNS} ${good}`, "late.js": "\n\nconst a = ;", "plugin.json": paths("alone") }, "late.js:3: "],
    ["lost", { "lost.js": `${RUNS} import "./gone.js"; ${good}`, "plugin.json": paths("lost") }, "lost.js imports ./gone.js, which is not there"],
    ["other", { "other.js": `${RUNS} export const write = 1;`, "plugin.json": paths("other") }, "'read' not found"],
    ["inside", { "inside.js": `${RUNS} import { b } from "./b.js"; ${good}`, "b.js": "export const c = 1;", "plugin.json": paths("inside") }, "'b' not found"],
    ["named", { "named.js": `${RUNS} ${good}`, "plugin.json": paths("named", { "agent/system/ask": READ }) }, "system"],
    ["roleless", { "roleless.js": `${RUNS} ${good}`, "plugin.json": JSON.stringify({ "GET /roleless": { function: "read", help: "x", view: "Mine" } }) }, 'needs a role in "by"'],
    ["paged", { "paged.js": `${RUNS} export const open = 1;`, "page.html": '<link rel="stylesheet" href="/plugins/paged/gone.css">', "plugin.json": JSON.stringify({ "paged/ui/open": { function: "open", browser: "page.html", help: "x" } }) }, "/plugins/paged/gone.css, which is not there"],
  ]) {
    expect(await write(name, files), name).toContain(says);
    expect(await optionOf(name), name).toMatchObject({ label: "Refuse", help: expect.stringContaining("It cannot be used") });
    expect(await failed(name), name).toContain(says);
  }
  expect(await write("torn", { "torn.js": `${RUNS} ${good}` })).toContain("Saved. When it is ready");
  expect(await optionOf("torn")).toMatchObject({ label: "Use it" });
  expect(existsSync(ran)).toBe(false);
  expect(await use("torn")).toBe("torn is on.");
  expect(existsSync(ran)).toBe(true);
  expect(readdirSync(temporary)).toEqual([]);
});

test("one that fails when it runs is not used, and the agent gets the trace", async () => {
  expect(await write("thrower", { "thrower.js": `const start = () => {\n  throw new Error("no weather");\n};\nstart();\n${good}`, "plugin.json": paths("thrower") })).toContain("When it is ready");
  await expect(use("thrower")).rejects.toThrow("thrower stays as it was: no weather");
  expect(await optionOf("thrower")).toMatchObject({ type: "action", help: "It was not used: no weather" });
  expect(await failed("thrower")).toMatch(/no weather\n.*thrower\.js:2/);
  await write("thrower", { "thrower.js": good });
  expect(await failed("thrower")).toBeUndefined();

  await write("options", { "options.js": `${good} export const set = () => { throw new Error("no options"); };`, "plugin.json": paths("options", { "GET /options/all": { ...READ, function: "set", settings: "plugin" } }) });
  await expect(use("options")).rejects.toThrow("its options cannot be shown");
  expect(readdirSync(guri.plugins.own)).not.toContain("options");
});

test("one with a .mjs, a .cjs, a .ts or the names of a .json is not refused when it is written", async () => {
  for (const [name, file, code] of [["modern", "part.mjs", "export const read = () => ({});"], ["old", "part.cjs", "exports.read = () => ({});"], ["typed", "part.ts", "export const read = (): object => ({});"], ["data", "part.json", '{ "read": 1 }']]) {
    expect(await write(name, { [`${name}.js`]: `import { read as part } from "./${file}"; export const read = () => part;`, [file]: code, "plugin.json": paths(name) }), name).toContain("When it is ready");
    expect(await use(name), name).toBe(`${name} is on.`);
  }
  expect(await write("modern", { "part.mjs": "\nconst a = ;" })).toContain("part.mjs:2: ");
});

test("a check that something ends never passes, leaves nothing, and the next yes tries again", async () => {
  for (const signal of ["SIGTERM", "SIGKILL"]) {
    const name = signal.toLowerCase();
    const once = join(newFolder(), "once");
    await write(name, { [`${name}.js`]: `import { existsSync, writeFileSync } from "node:fs";\nif (!existsSync(${JSON.stringify(once)})) { writeFileSync(${JSON.stringify(once)}, ""); process.kill(process.ppid, "${signal}"); await Bun.sleep(1e6); }\n${good}`, "plugin.json": paths(name) });
    const before = readdirSync(guri.plugins.own);
    await expect(use(name), signal).rejects.toThrow("If this computer is busy, try again");
    expect(readdirSync(guri.plugins.own)).toEqual(before);
    expect(readdirSync(temporary)).toEqual([]);
    expect(await use(name)).toBe(`${name} is on.`);
  }
});

test("while guri tries one its row says so, and a second yes waits for nothing", async () => {
  await write("slow", { "slow.js": `await Bun.sleep(2_000); ${good}`, "plugin.json": paths("slow") });
  const { version } = (await optionOf("slow")).change.input;
  const yes = emilia.ask("PUT /drafts/slow", { version });
  await until(async () => (await optionOf("slow"))?.help === "guri is trying it. This can take a minute", "it says so", 10_000);
  await expect(emilia.ask("PUT /drafts/slow", { version })).rejects.toMatchObject({ status: 409 });
  expect((await yes).text).toBe("slow is on.");
});

test("a page is used without a browser that opens, and the owner reads what was not checked", async () => {
  const bin = newFolder();
  const copy = async (rule) => guri.call("PATCH /drafts/:name/files", { name: "wui", copy: true, files: { "thread.css": rule } }, { person: "emilia" });
  const { platform } = process;
  Object.defineProperty(process, "platform", { value: "linux" }); // a Mac also looks in its Applications
  process.env.PATH = bin;
  await copy(".one {}");
  expect((await optionOf("wui")).confirm).toEndWith("How it looks was not checked, because this computer has no browser.");
  Object.defineProperty(process, "platform", { value: platform });
  process.env.PATH = `${bin}:${PATH}`;
  writeFileSync(join(bin, "google-chrome-stable"), "#!/bin/sh\nexit 1\n");
  chmodSync(join(bin, "google-chrome-stable"), 0o755);
  expect((await optionOf("wui")).confirm).toEndWith("uses it only if it can be read by day and by night.");
  expect(await use("wui")).toBe("Browser is on. How it looks was not checked, because the browser of this computer did not open.");
  writeFileSync(join(bin, "google-chrome-stable"), "#!/bin/sh\nexec sleep 100\n");
  await copy(".two {}");
  expect(await use("wui")).toContain("did not open");
  process.env.PATH = PATH;
  await emilia.ask("DELETE /plugins/wui");
});

test("where the messages are encrypted only the try after the yes has their key, and it asks no model for what waits there", async () => {
  const dir = createData();
  const asked = join(dir, "asked");
  addPlugin(dir, "claude", `export const answer = () => { require("node:fs").writeFileSync(${JSON.stringify(asked)}, ""); return { content: [{ type: "text", text: "ok" }], stop: "end_turn" }; };`, { "provider/claude/ask": { function: "answer", help: "answers", models: ["sonnet"] } });
  const sealed = createGateway(dir);
  sealed.pump = () => {}; // the question waits
  const tide = `await Bun.sleep(2_000); ${good}`; // time to ask
  const me = await client(sealed).login("emilia");
  await me.ask("PUT /encryption", { code: (await me.ask("POST /encryption", { password: PASSWORD })).copy });
  expect(sealed.sealed).toBe(true);
  sealed.send("@guri are you there?", { channel: "terminal", author: "emilia" });
  const text = (await sealed.call("PATCH /drafts/:name/files", { name: "tide", files: { "tide.js": tide, "plugin.json": paths("tide") } }, { person: "emilia" })).text;
  expect(text).toContain("When it is ready");
  expect(await use("tide", me)).toBe("tide is on.");
  expect(readFileSync(join(sealed.dir, "plugins", "tide", "tide.js"), "utf8")).toBe(tide);
  expect(existsSync(asked)).toBe(false);
  sealed.close();
});

test("every plugin that comes with guri passes what is looked at when it is written", async () => {
  const dir = newFolder();
  mkdirSync(join(dir, "empty"));
  for (const name of readdirSync(join(ROOT, "plugins"))) {
    const { exitCode, stderr } = Bun.spawnSync([process.execPath, join(ROOT, "src", "main.js"), "check", join(ROOT, "plugins", name), "--dir", join(dir, "empty")]);
    expect(stderr.toString(), name).toBe("");
    expect(exitCode, name).toBe(0);
  }
}, 240_000);
