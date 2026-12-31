/** The errors that nobody expected: what is kept of them, what never is, and who sees it. */
import { afterAll, beforeEach, expect, spyOn, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openServices } from "../../src/gateway.js";
import { keep, own } from "../../src/errors.js";
import { Guri } from "../../src/guri.js";
import { newFolder } from "../folders.js";
import { ROOT, addPlugin, client, close, createData, createGateway, createGuri, provider, say, turnOffMachine, until } from "../setup.js";

const printed = spyOn(console, "error").mockImplementation(() => {});
const WIDE = `export const wide = () => { let far = 1; ${"far += 1; ".repeat(60)}throw new Error("over there"); ${"far += 1; ".repeat(60)}};`;
const CODE = `import { Fatal } from "guri";
export const bug = ({ words }) => { const chat = words.gone; return chat.title; };
export const said = ({ words }) => { throw Object.assign(new Error("nobody takes " + words), { status: 403 }); };
export const no = () => { throw new Fatal("that is not there", 404); };
export const through = ({ words }, { call }) => call("GET /odd/bug", { words });
export const late = () => { setTimeout(() => { throw new Error("SECRET-LATER"); }); void Promise.reject(new TypeError("nobody caught it")); return {}; };
export const hang = () => new Promise(() => {});
export const loop = () => { for (;;); };
export const fine = () => ({ pid: process.pid });
export const open = () => { throw new Fatal("there is no wind"); };
export const called = ({ words }) => { const it = words; it(); };
export const parsed = ({ words }) => JSON.parse(words);
export const zone = ({ words }) => new Intl.DateTimeFormat("en", { timeZone: words });
export const named = ({ words }) => ({ [words]: () => { throw new Error("x"); } })[words]();
export const wraps = ({ words }) => { try { JSON.parse(words); } catch (cause) { throw new Error("it is not one", { cause }); } };
export const settings = () => { const now = performance.now(); now(); };
export const stream = () => new Response(new ReadableStream({ async start(to) { to.enqueue("one "); await Bun.sleep(700); to.enqueue("two"); to.close(); } }), { headers: { "content-type": "text/event-stream" } });
${WIDE}`;
const ROUTES = ["bug", "said", "no", "through", "late", "hang", "loop", "fine", "called", "parsed", "zone", "named", "wraps", "settings", "stream", "wide"];
const FACTS = Object.fromEntries(ROUTES.map((name) => [`GET /odd/${name}`, { function: name, by: "guest", help: "for the tests", params: ["words?"] }]));

function withOdd(dir) {
  addPlugin(dir, "odd", CODE, { about: { title: "Odd", uses: ["GET /odd/bug"] }, ...FACTS, "service/odd/open": { function: "open", help: "for the tests" } });
  addPlugin(dir, "torn", "export const no = ;\nconst b = 1;", { "GET /torn": { function: "no", by: "guest", help: "for the tests" } });
  return dir;
}
const guri = createGateway(withOdd(createData()));
const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
const file = join(guri.dir, "errors.json");
const kept = () => guri.errors.all();
beforeEach(() => guri.errors.forget("all"));
afterAll(() => {
  printed.mockRestore();
  guri.close();
});
const failed = (who, route) => who.raw(route).then(async (response) => ({ status: response.status, ...await response.json() }));

test("a bug of a plugin is a 500 in plain words, and is kept with where it was", async () => {
  expect(await failed(ana, "GET /odd/bug?words=hola+amiga")).toEqual({ status: 500, error: "Something broke here, and not because of you. The owner has it in the settings, in Errors", kept: true });
  expect(await emilia.ask("GET /errors")).toEqual([{ id: 1, at: expect.any(Number), count: 1, name: "TypeError", text: "undefined is not an object (evaluating 'words.gone.title')", line: expect.stringMatching(/^export const bug = .*;$/), trace: expect.stringMatching(/^at bug \(plugins\/odd\/odd\.js:2:\d+\)/), path: "GET /odd/bug", plugin: "odd", agent: "ana" }]);
});

test("what people wrote is not in it, with what the engine says until where it writes a value", async () => {
  for (const name of ["bug", "said", "called", "parsed", "zone", "named", "wraps"]) for (const who of [ana, emilia]) await failed(who, `GET /odd/${name}?words=hola+amiga`);
  expect(kept().map(({ name, text, count }) => [name, text, count]).reverse()).toEqual([
    ["TypeError", "undefined is not an object (evaluating 'words.gone.title')", 2], ["Error 403", "", 2], ["TypeError", "words is not a function. (In 'words()', 'words' is", 2],
    ["SyntaxError", "", 2], ["RangeError", "invalid time zone", 2], ["Error", "", 2], ["Error", "", 2],
  ]);
  expect(readFileSync(file, "utf8")).not.toMatch(/hola|amiga/);
  expect((await failed(ana, "GET /odd/said?words=hola")).error).toBe("nobody takes hola"); // who asked reads it
  const [wraps, named] = kept().slice(1);
  expect(wraps.trace).toMatch(/^at wraps \(.*\n(.*\n)*caused by SyntaxError\n(.*\n)*at .*odd\.js:15:/);
  expect(named.trace).toMatch(/^at plugins\/odd\/odd\.js:14:\d+\n/);
});

test("what is expected is not kept", async () => {
  expect(await failed(ana, "GET /odd/no")).toMatchObject({ status: 404, error: "that is not there", fatal: true });
  await ana.status("GET /nothing");
  await say(guri, "/nothing", "guri/ana", "ana");
  provider.answers = [[["history", { channel: "" }]], [["bash", {}]], "done"];
  await say(guri, "@guri hello", "guri/ana", "ana");
  expect(kept()).toEqual([]);
});

test("the same one is a row with how many times, and there are at most fifty", async () => {
  for (let i = 0; i < 2; i++) await failed(ana, "GET /odd/bug?words=hola");
  expect(kept()).toMatchObject([{ count: 2 }]);
  for (let i = 0; i < 51; i++) guri.errors.note(new Error("x"), { path: `number ${i}` });
  expect(kept().map(({ path }) => path)).toEqual(Array.from({ length: 50 }, (_, i) => `number ${50 - i}`));
});

test("one that goes from a plugin through the gateway to a plugin is kept once", async () => {
  expect((await failed(ana, "GET /odd/through?words=hola")).status).toBe(500);
  expect(kept()).toMatchObject([{ path: "GET /odd/bug", count: 1 }]);
});

test("code that does not load is kept with its line", async () => {
  await failed(ana, "GET /torn");
  expect(kept()).toMatchObject([{ name: "BuildMessage", text: expect.stringContaining("Unexpected"), line: "export const no = ;", trace: expect.stringMatching(/^at plugins\/torn\/torn\.js:1:\d+$/), plugin: "torn" }]);
});

test("the line of the code is of the file that ran, and only of guri or of a plugin", async () => {
  const dir = newFolder();
  const at = (stack) => {
    keep(dir, Object.assign(new Error("x"), { stack }), { path: stack });
    return JSON.parse(readFileSync(join(dir, "errors.json"), "utf8")).errors[0].line;
  };
  mkdirSync(join(dir, "plugins", "wui"), { recursive: true });
  writeFileSync(join(dir, "plugins", "wui", "page.js"), "  theCopy();\n");
  writeFileSync(join(dir, "other.js"), "outside();\n");
  writeFileSync(join(dir, "plugins", "wui", "plugin.json"), "{}\n");
  expect(at(`Error: x\n    at a (${join(dir, "plugins", "wui", "page.js")}:1:3)`)).toBe("theCopy();");
  expect(at(`Error: x\n    at a (${join(ROOT, "plugins", "wui", "page.js")}:1:1)`)).toStartWith("/**");
  for (const place of ["wui/../../other.js", "wui/plugin.json", "wui/gone.js"]) expect([place, at(`Error: x\n    at a (${dir}/plugins/${place}:1:1)`)]).toEqual([place, undefined]);
  await failed(ana, "GET /odd/wide");
  expect(kept()[0].line).toContain('throw new Error("over there")');
  expect(kept()[0].line.length).toBeLessThanOrEqual(200);
});

test("without the database it is kept too", () => {
  const { sql } = guri;
  guri.sql = () => { throw new Error("disk I/O error"); };
  try { guri.errors.note(new TypeError("a bug"), { path: "GET /x", who: { person: "ana" } }); } finally { guri.sql = sql; }
  expect(kept()).toMatchObject([{ text: "a bug", path: "GET /x" }]);
});

test("a settings path that breaks does not make the screens ask again without end", async () => {
  const { onSettings } = guri;
  let told = 0;
  guri.onSettings = () => { told++; };
  try { for (let i = 0; i < 3; i++) await failed(emilia, "GET /odd/settings"); } finally { guri.onSettings = onSettings; }
  expect([told, kept().map(({ count }) => count)]).toEqual([1, [3]]);
});

test("a bug of the core in the turn of a bot has the bot, and the conversation says it in plain words", async () => {
  const { call } = guri;
  guri.call = (path, ...rest) => path === "model/ask" ? undefined.gone : call.call(guri, path, ...rest);
  const { pause } = guri.bridges;
  guri.bridges.pause = async () => {};
  try { expect(await say(guri, "@guri hello", "guri/ana", "ana")).toContain("guri could not finish: Something broke here"); } finally {
    Object.assign(guri, { call });
    Object.assign(guri.bridges, { pause });
  }
  expect(kept()).toMatchObject([{ name: "TypeError", agent: "guri" }]);
  provider.answers = [];
});

test("only the owner reads them and forgets them, in a section that is there while there is one", async () => {
  const sections = async (who) => (await who.ask("GET /settings")).sections.find(({ name }) => name === "errors");
  expect(await sections(emilia)).toBeUndefined();
  await failed(ana, "GET /odd/said?words=hola");
  expect(await sections(ana)).toBeUndefined();
  expect([await ana.status("GET /errors"), await ana.status("DELETE /errors/all")]).toEqual([403, 403]);
  const { items: [item] } = (await sections(emilia)).groups.at(-1).options[0];
  expect(item).toMatchObject({ title: expect.stringMatching(/^Error 403 · odd\.js:3 · export const said = .*"nobody takes "/), help: "odd · GET /odd/said · @Ana", options: [{ type: "text", value: expect.stringContaining("plugins/odd/odd.js:3") }, { type: "action", label: "Forget", copy: expect.stringContaining("GET /odd/said") }] });
  await emilia.ask(`DELETE /errors/${item.name}`);
  expect(await sections(emilia)).toBeUndefined();
});

test("a section of the settings that breaks is kept, and the others are there", async () => {
  const { all } = guri.errors;
  guri.errors.all = () => { throw new TypeError("no list"); };
  const { sections } = await emilia.ask("GET /settings").finally(() => Object.assign(guri.errors, { all }));
  expect(sections.length).toBeGreaterThan(5);
  expect(kept()).toMatchObject([{ path: "settings errors", text: "no list" }]);
});

test("a screen says its own: of a member without words, of the owner with them, and only a few", async () => {
  const message = `TypeError: x is not a function. (In 'x()', 'x' is "hola")`;
  const stack = `${message}\n    at draw (http://127.0.0.1:1/plugins/wui/page.js?a=b#invite=c:3:4)\n  hola\nat do as I say:1:2\nat do as I say (${ROOT}/src/main.js:1:1)\nrows@http://127.0.0.1:1/rows.js:5:6`;
  for (const who of [ana, emilia]) await who.ask("POST /errors", { where: "the sidebar\x1b[2J", message, stack });
  const row = { name: "TypeError", trace: "at draw (plugins/wui/page.js:3:4)\nat src/main.js:1:1\nat rows (rows.js:5:6)", path: "the sidebar2J", plugin: "wui", screen: "a test" };
  expect(kept()).toMatchObject([{ ...row, text: "x is not a function. (In 'x()', 'x' is", agent: "emilia", count: 2 }]);
  expect(kept()[0].line).toBeUndefined();
  guri.errors.forget("all");
  await failed(ana, "GET /odd/bug");
  for (let i = 0; i < 9; i++) await ana.ask("POST /errors", { where: `it ${i}`, message });
  expect(kept()[0]).toMatchObject({ path: "it 8", text: "", agent: "ana" });
  expect([await ana.status("POST /errors", { where: "it", message: "x" }), await client(guri).status("POST /errors", { where: "it", message: "x" })]).toEqual([429, 401]);
  for (let i = 0; i < 60; i++) guri.errors.note(new Error("x"), { path: `other ${i}`, screen: "a test" });
  expect([kept().length, kept().at(-1).path]).toEqual([11, "GET /odd/bug"]);
});

test("a plugin does not reach them", async () => {
  addPlugin(guri.dir, "nosy", "export const look = (_, { call }) => call('GET /errors');", { about: { uses: ["GET /errors"] }, "GET /nosy": { function: "look", by: "guest", help: "for the tests" } });
  guri.readPaths();
  expect((await failed(emilia, "GET /nosy")).status).toBe(403);
});

test("a service that gives up tells the owner, and the plugin says it", async () => {
  openServices(guri);
  await until(() => guri.errors.broken.has("odd"));
  expect(guri.find("c.path = 'guri/emilia' AND m.content ->> '$.failed'")).toMatchObject([{ content: { text: "Odd is off until the gateway opens again: there is no wind" } }]);
  const { sections } = await emilia.ask("GET /settings?section=plugins");
  expect(sections[0].groups.flatMap(({ options }) => options).find(({ name }) => name === "plugin.odd").note).toBe("It stopped. It runs again when the gateway opens again");
});

test("in a program of its own: what nobody catches ends nothing, and one that hangs or never stops working has a limit", async () => {
  const dir = withOdd(newFolder());
  close(createGuri(dir));
  turnOffMachine(dir);
  const real = new Guri(dir);
  const who = { person: "ana", screen: { id: 1 } };
  const ask = (name) => real.call(`GET /odd/${name}`, {}, who);
  try {
    const { pid } = await ask("fine");
    await ask("late");
    await until(() => real.errors.all().length === 2);
    expect(real.errors.all().map(({ name, text, plugin }) => [name, text, plugin]).sort()).toEqual([["Error", "", "odd"], ["TypeError", "nobody caught it", "odd"]]);
    real.programs.lateMs = 300;
    expect(await (await ask("stream")).text()).toBe("one two"); // it had begun
    await expect(ask("hang")).rejects.toThrow("the plugin odd did not answer in 0.3 s");
    expect(real.errors.all()[0]).toMatchObject({ text: "the plugin odd did not answer in 0.3 s", path: "GET /odd/hang", agent: "ana" });
    expect((await ask("fine")).pid).toBe(pid);
    await expect(ask("loop")).rejects.toThrow("did not answer");
    real.programs.lateMs = 20_000;
    await until(async () => (await ask("fine").catch(() => ({ pid }))).pid !== pid, "another program", 15_000);
  } finally { close(real); }
}, 60_000);

test("a gateway that cannot open leaves why, and what it leaves is of the next one", async () => {
  const dir = newFolder();
  writeFileSync(join(dir, "chat.db"), "this is not a database, but words that are as long as the head of one, which is a hundred bytes long, and more");
  expect(await Bun.spawn([process.execPath, join(ROOT, "src", "main.js"), "run-gateway", "--dir", dir], { stdout: "ignore", stderr: "ignore" }).exited).toBe(1);
  rmSync(join(dir, "chat.db"));
  const next = createGuri(dir);
  expect(next.errors.all()).toMatchObject([{ path: "the gateway", name: expect.stringContaining("SQLITE"), text: "file is not a database", trace: expect.stringMatching(/src\/db\.js:\d+/) }]);
  close(next);
}, 60_000);

test("a file that is not whole is a new one", () => {
  writeFileSync(file, "{");
  guri.errors.note(own(new Error("x")));
  expect(kept()).toMatchObject([{ text: "x" }]);
});

test("the log has the trace of an error only the first time", async () => {
  printed.mockClear();
  for (let i = 0; i < 3; i++) await failed(ana, "GET /odd/bug?words=x");
  expect(printed.mock.calls.map(([text]) => text.includes("\nat "))).toEqual([true, false, false]);
  expect(kept()).toMatchObject([{ count: 3 }]);
});
