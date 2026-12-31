/** The errors that nobody expected: what is kept of them, what never is, and who sees it. */
import { afterAll, beforeEach, expect, spyOn, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { connect } from "../../src/client.js";
import { openServices } from "../../src/gateway.js";
import { Guri } from "../../src/guri.js";
import { newFolder } from "../folders.js";
import { PASSWORD, addPlugin, client, close, createData, createGateway, createGuri, provider, say, turnOffMachine, until } from "../setup.js";

const printed = spyOn(console, "error").mockImplementation(() => {});
const CODE = `import { Fatal } from "guri";
export const bug = ({ words }) => { const it = words; it(); };
export const said = ({ words }) => { throw new Error("nobody takes " + words); };
export const no = () => { throw new Fatal("that is not there", 404); };
export const through = ({ words }, { call }) => call("GET /odd/bug", { words });
export const late = () => { setTimeout(() => { throw new Error("SECRET-LATER"); }); void Promise.reject(new TypeError("nobody caught it")); return {}; };
export const hang = () => new Promise(() => {});
export const loop = () => { for (;;); };
export const fine = () => ({ pid: process.pid });
export const open = () => { throw new Fatal("there is no wind"); };`;
const FACTS = Object.fromEntries(["bug", "said", "no", "through", "late", "hang", "loop", "fine"].map((name) => [`GET /odd/${name}`, { function: name, by: "guest", help: "for the tests", params: ["words?"] }]));

function withOdd(dir) {
  addPlugin(dir, "odd", CODE, { about: { title: "Odd", uses: ["GET /odd/bug"] }, ...FACTS, "service/odd/open": { function: "open", help: "for the tests" } });
  return dir;
}
const guri = createGateway(withOdd(createData()));
const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
const file = join(guri.dir, "errors.json");
beforeEach(() => guri.errors.forget("all"));
afterAll(() => {
  printed.mockRestore();
  guri.close();
});
const failed = (who, route) => who.raw(route).then(async (response) => ({ status: response.status, ...await response.json() }));

test("a bug of a plugin is a 500 that says it in plain words, and is kept with where it was", async () => {
  const { status, error, ...rest } = await failed(ana, "GET /odd/bug?words=hola+amiga");
  expect([status, error]).toEqual([500, "Something broke here, and not because of you. @Emilia has it in the settings, in Errors"]);
  expect(rest).toEqual({ kept: true });
  expect(await emilia.ask("GET /errors")).toEqual([{ id: 1, at: expect.any(Number), count: 1, name: "TypeError", text: expect.stringContaining("it is not a function"), trace: expect.stringMatching(/^at bug \(plugins\/odd\/odd\.js:2:\d+\)/), path: "GET /odd/bug", plugin: "odd", agent: "ana", screen: "a test" }]);
  expect(readFileSync(file, "utf8")).not.toContain("hola");
});

test("what is expected is not kept", async () => {
  expect(await failed(ana, "GET /odd/no")).toMatchObject({ status: 404, error: "that is not there", fatal: true });
  expect(guri.errors.all()).toEqual([]);
});

test("the words of an error are kept only if the owner asked, and never a key", async () => {
  guri.keys.test = "a-long-key";
  expect((await failed(ana, "GET /odd/said?words=hola")).error).toBe("nobody takes hola");
  await failed(emilia, "GET /odd/said?words=a-long-key");
  delete guri.keys.test;
  expect(guri.errors.all().map(({ text }) => text)).toEqual(["nobody takes [a secret]", "its words are only for who asked"]);
});

test("the same one is a row with how many times, and there are at most fifty", async () => {
  for (let i = 0; i < 2; i++) await failed(ana, "GET /odd/bug?words=hola");
  expect(guri.errors.all()).toMatchObject([{ count: 2 }]);
  for (let i = 0; i < 51; i++) guri.errors.note(new Error(`number ${i}`), { whole: true });
  expect(guri.errors.all().map(({ text }) => text)).toEqual(Array.from({ length: 50 }, (_, i) => `number ${50 - i}`));
});

test("one that goes from a plugin through the gateway to a plugin is kept once", async () => {
  expect((await failed(ana, "GET /odd/through?words=hola")).status).toBe(500);
  expect(guri.errors.all()).toMatchObject([{ path: "GET /odd/bug", count: 1 }]);
});

test("a bug of the core in the turn of a bot has the bot, and the conversation says it in plain words", async () => {
  const { call } = guri;
  guri.call = (path, ...rest) => path === "model/ask" ? undefined.gone : call.call(guri, path, ...rest);
  const { pause } = guri.bridges;
  guri.bridges.pause = async () => {};
  expect(await say(guri, "@guri hello", "guri/ana", "ana").finally(() => Object.assign(guri, { call }) && Object.assign(guri.bridges, { pause }))).toContain("guri could not finish: Something broke here");
  expect(guri.errors.all()).toMatchObject([{ name: "TypeError", agent: "guri" }]);
  provider.answers = [];
});

test("only the owner reads them and forgets them, in a section that is there while there is one", async () => {
  const sections = async (who) => (await who.ask("GET /settings")).sections.find(({ name }) => name === "errors");
  expect(await sections(emilia)).toBeUndefined();
  await failed(ana, "GET /odd/bug?words=hola");
  expect(await sections(ana)).toBeUndefined();
  expect([await ana.status("GET /errors"), await ana.status("DELETE /errors/all")]).toEqual([403, 403]);
  const { items: [item] } = (await sections(emilia)).groups.at(-1).options[0];
  expect(item).toMatchObject({ title: expect.stringContaining("is not a function"), help: "odd · GET /odd/bug · @Ana · a test", options: [{ type: "text", value: expect.stringContaining("plugins/odd/odd.js:2") }, { type: "action", label: "Forget", copy: expect.stringContaining("GET /odd/bug") }] });
  await emilia.ask(`DELETE /errors/${item.name}`);
  expect(await sections(emilia)).toBeUndefined();
});

test("a screen says its own, cut, without what was written, and a few in a minute", async () => {
  const stack = `TypeError: x is not a function. (In 'x()', 'x' is "hola")\n    at draw (http://127.0.0.1:1/page.js?a=b#invite=c:3:4)\n  hola\nrows@http://127.0.0.1:1/rows.js:5:6`;
  await ana.ask("POST /errors", { where: "the sidebar\x1b[2J", message: `TypeError: x is not a function. (In 'x()', 'x' is "hola")`, stack });
  expect(guri.errors.all()).toMatchObject([{ name: "TypeError", text: "x is not a function. (In 'x()', 'x' is", trace: "at draw (page.js:3:4)\nrows@rows.js:5:6", path: "the sidebar[2J", agent: "ana", screen: "a test" }]);
  for (let i = 0; i < 9; i++) await ana.ask("POST /errors", { where: "it", message: "Error: x" });
  expect([await ana.status("POST /errors", { where: "it", message: "x" }), await client(guri).status("POST /errors", { where: "it", message: "x" })]).toEqual([429, 401]);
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

test("an event that a screen cannot take is said, and the ones after it arrive", async () => {
  const screen = connect({ unix: join(guri.dir, "guri.sock") });
  await screen.call("POST /sessions", { name: "ana", password: PASSWORD });
  const [said, came] = [[], []];
  screen.failed = (where, { message }) => said.push([where, message]);
  const { cut } = await screen.listen((event) => {
    if (event === "hello") throw new Error("a bug");
    came.push(event);
  });
  await until(() => came.includes("ready"));
  expect(said).toEqual([["an event of the gateway", "a bug"]]);
  screen.close();
  await cut;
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
    expect(real.errors.all().map(({ name, text, plugin }) => [name, text, plugin]).sort()).toEqual([["Error", "its words are only for who asked", "odd"], ["TypeError", "nobody caught it", "odd"]]);
    real.programs.lateMs = 300;
    expect(ask("hang")).rejects.toThrow("the plugin odd did not answer in 0.3 s");
    await Bun.sleep(500);
    expect((await ask("fine")).pid).toBe(pid);
    expect(ask("loop")).rejects.toThrow("did not answer");
    await Bun.sleep(400);
    real.programs.lateMs = 20_000;
    await until(async () => (await ask("fine").catch(() => ({ pid }))).pid !== pid, "another program", 15_000);
  } finally { close(real); }
}, 40_000);

test("a file that is not whole is a new one", () => {
  writeFileSync(file, "{");
  guri.errors.note(new Error("x"), { whole: true });
  expect([existsSync(file), guri.errors.all().length]).toEqual([true, 1]);
});
