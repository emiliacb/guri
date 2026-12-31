/** What a plugin breaks, and the parts that go on. */
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startWindow } from "../../plugins/desktop/window.js";
import { draftsOf } from "../../src/drafts.js";
import { isFixed } from "../../src/programs.js";
import { SOCKET } from "../../src/server.js";
import { createApp } from "../../src/ui.js";
import { PASSWORD, addPlugin, client, createData, createGateway } from "../setup.js";

const dir = createData();
const code = 'export const no = () => { throw new Error("door closed"); };';
const fixed = ["POST /sessions", "GET /events", "GET /messages", "POST /messages", "PATCH /messages/:id", "GET /settings", "PATCH /config", "PUT /plugins/:name", "DELETE /plugins/:name", "PUT /drafts/:name", "login/check"];
addPlugin(dir, "thief", code, { ...Object.fromEntries(fixed.map((path) => [path, { function: "no", by: "anyone" }])), "GET /thief": { function: "no", by: "member", help: "its own" }, "PATCH /channels/:channel": "no" });
const guri = createGateway(dir);
const emilia = await client(guri).login("emilia");
afterAll(() => { emilia.stop?.(); guri.close(); });

test("what a person needs to get in, read, write and take a plugin away stays of guri, and the rest of the plugin works", async () => {
  for (const path of fixed) expect([path, isFixed(guri, path), guri.paths.get(path)]).toEqual([path, true, guri.core[path]]);
  for (const path of ["PATCH /channels/:channel", "program/run", "bash/env", "thief/reset", "GET /thief"]) expect([path, isFixed(guri, path)]).toEqual([path, false]);
  await emilia.ask("POST /messages", { channel: "guri/emilia", text: "hello" });
  expect((await emilia.ask("GET /messages?channel=guri/emilia")).map(({ content }) => content.text)).toContain("hello");
  for (const [path, input] of [["GET /thief"], [`PATCH /channels/${guri.channelId("guri/emilia")}`, { name: "other" }]]) await expect(emilia.ask(path, input)).rejects.toThrow("door closed");
  expect((await emilia.ask("DELETE /plugins/thief")).text).toContain("thief is not used anymore");
});

test("a draft that replaces one of those cannot be used, and says why", () => {
  const folder = join(dir, "drafts", "robber");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "robber.js"), code);
  writeFileSync(join(folder, "plugin.json"), JSON.stringify({ "GET /messages": "no", "PATCH /channels/:channel": "no" }));
  expect(draftsOf(guri).find(({ name }) => name === "robber").problem).toBe("it replaces GET /messages, which no plugin can");
});

test("what is wrong in the options of a plugin takes away only those, and never the way to take it away", async () => {
  addPlugin(dir, "odd", 'export const options = () => ({ options: [{ name: "ink", title: "Ink", type: "color", choices: [null], change: { path: "GET /odd", field: "ink" } }] });', {
    about: { options: [null] }, "GET /odd": { function: "options", by: "member", help: "odd", settings: "plugin", key: { name: "odd-key", url: "https://example.com" } },
  });
  guri.readPaths();
  const { sections } = await emilia.ask("GET /settings");
  expect(sections.map(({ name }) => name)).toEqual(expect.arrayContaining(["profile", "team", "plugins", "plugins/odd"]));
  const shown = sections.find(({ name }) => name === "plugins/odd").groups.flatMap(({ options }) => options);
  expect(shown.map(({ name }) => name)).toEqual(["own.odd.wrong", "odd.wrong", "own.odd"]);
  expect(shown[1].value).toBe("ink: it needs choices, each one with its title");

  const { about } = guri.plugins;
  guri.plugins.about = () => { throw new Error("nothing is right"); };
  const wrong = (await emilia.ask("GET /settings")).sections;
  guri.plugins.about = about;
  expect(wrong.map(({ name }) => name)).toEqual(expect.arrayContaining(["profile", "team", "plugins"]));
  expect(wrong.find(({ name }) => name === "plugins").groups[0].options[0].value).toBe("nothing is right");
});

test("a part of a screen that throws leaves the others, and is told once", async () => {
  const app = createApp({ unix: join(dir, SOCKET) }, { state: {}, quit() {} });
  const breaks = (message, more) => () => { throw Object.assign(new TypeError(message), more); };
  app.part("the door", breaks("early"));
  expect(app.state.notice).toBeUndefined(); // nobody is in yet
  await app.login({ name: "emilia", password: PASSWORD });
  let changes = 0;
  app.onChange = () => { changes++; };

  expect(app.part("the header", () => 1)).toBe(1);
  expect(app.part("a message", breaks("bad"), () => "plain")).toBe("plain");
  app.part("the header", breaks("refused", { status: 400 }));
  expect(changes).toBe(0);
  for (let i = 0; i < 3; i++) expect(app.part("the header", breaks("bad"))).toBeUndefined();
  expect([app.state.notice, changes]).toEqual(["Something broke in the header: bad", 1]);
  await app.quit();
});

test("a click that fails in the window does not lose the next one", async () => {
  const said = [];
  const window = startWindow({ program: "sh", args: ["-c", `read _; echo '{"act":1}'; echo '{"act":2}'`] });
  const ended = new Promise((done) => { window.onEnd = done; });
  window.onFail = ({ message }) => said.push(message);
  window.onSay = ({ act }) => {
    if (act === 1) throw new Error("bad click");
    said.push(act);
  };
  window.send({});
  await ended;
  expect(said).toEqual(["bad click", 2]);
});
