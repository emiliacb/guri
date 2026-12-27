/** The calls to the model of an agent that runs whole in a machine of the false boat of tests/boat.js, to a provider that is a server here. */
import { afterEach, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { lines, openBoat, turnOn, watch } from "../boat.js";
import { addPlugin, close, createData, provider, say, settle, until } from "../setup.js";

const KEY = "sk-owner-0123456789";
let boat;
let web;
afterEach(() => { boat.close(); web.close(); });

/** A provider that says how to make its request: `from` has who sent each one, the gateway or a machine. */
function openWeb() {
  const web = { from: [], bodies: [], answers: [] };
  const next = () => {
    const answer = web.answers.shift() ?? "ok";
    return typeof answer === "string" ? { content: [{ type: "text", text: answer }], stop: "end_turn" } : { content: answer.map(([name, input], i) => ({ type: "tool_use", id: `web_${web.from.length}_${i}`, name, input })), stop: "tool_use" };
  };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      web.from.push(request.headers.get("x-key") === KEY ? "machine" : "a wrong key");
      web.bodies.push(await request.text());
      if (web.refuses) return new Response(`no, ${KEY}`, { status: 401 });
      return Response.json(next());
    },
  });
  globalThis.askOfWeb = (messages) => {
    web.from.push("gateway");
    web.bodies.push(JSON.stringify(messages));
    return next();
  };
  web.url = server.url.href;
  web.close = () => server.stop(true);
  return web;
}

/** With the bot @web, whose model has a key of the owner. */
function open({ fails, ...options } = {}) {
  boat = openBoat();
  web = openWeb();
  const dir = createData();
  addPlugin(dir, "web", `
    export const ask = ({ messages }) => globalThis.askOfWeb(messages);
    export const request = ({ key, messages }) => ({ url: "${web.url}", headers: { "x-key": key }, body: JSON.stringify(messages) });
    export const response = ({ status, body }) => { if (status !== 200) throw Object.assign(new Error("refused: " + body), { fatal: true }); return JSON.parse(body); };`, {
    "provider/web/ask": { function: "ask", help: "answers", models: ["web"], key: { name: "web-key", title: "Web key", env: "WEB_KEY" } },
    "provider/web/request": { function: "request", help: "its request", params: ["key", "messages"] },
    "provider/web/response": { function: "response", help: "what it answered", params: ["status", "body"] },
  });
  const guri = turnOn(boat, options, dir);
  guri.keys["web-key"] = KEY;
  guri.saveAgent({ name: "web", model: "web", password: null });
  guri.config.defaults.bots.push("web");
  guri.saveConfig(guri.config);
  if (fails) boat.fail = ({ method }) => method === "POST" ? { status: 400, code: "invalid", message: "no machine today" } : undefined;
  return guri;
}

const inCommands = () => JSON.stringify(boat.commands.map(({ command, env }) => [command, env]));
const sent = () => JSON.stringify([boat.commands, boat.requests]);
/** The files of a folder that have the key. */
const withKey = (folder) => readdirSync(folder, { recursive: true }).map((name) => join(folder, name)).filter((path) => { try { return statSync(path).isFile() && readFileSync(path).includes(KEY); } catch { return false; } });
const saved = (guri) => JSON.stringify(guri.find("m.content IS NOT NULL").map(({ content }) => content));

test("the machine starts with the message, and the calls to the model leave from it with the key only in the input", async () => {
  const guri = open();
  const seen = watch(guri, "emilia", "web/emilia");
  const states = [];
  const { onChange } = guri;
  guri.onChange = () => {
    onChange();
    if (seen.at(-1)) states.push([lines(seen).join(), web.from.length]);
  };
  web.answers = [[["bash", { command: "echo x >> times; cat times" }], ["config", {}]], "done"];
  expect(await say(guri, "run it", "web/emilia")).toBe("done");
  expect(states[0]).toEqual([expect.stringContaining("Starting"), 0]);
  expect(web.from).toEqual(["machine", "machine"]);
  expect(web.bodies[1]).toContain("bash_seconds"); // a tool of guri ran in the gateway
  expect(boat.commands.filter(({ detached }) => detached)).toHaveLength(1);
  expect(boat.commands.some(({ stdin }) => stdin?.includes(KEY))).toBe(true);
  expect(inCommands()).not.toContain(KEY);
  expect([...withKey(boat.root), ...withKey(guri.dir)]).toEqual([]);
  close(guri);
}, 30_000);

test("if the machine does not start the person is told why, and no model is asked", async () => {
  const guri = open({ fails: true });
  expect(await say(guri, "run it", "web/emilia")).toBe("web could not finish: Boat: no machine today (invalid)");
  expect(web.from).toEqual([]);
  close(guri);
}, 30_000);

test.each([
  ["an invited person", "ana", "web/ana", {}],
  ["the owner in a channel where more people can write", "emilia", "terminal", {}],
  ["the owner from another service", "emilia", "web/emilia", { via: { bridge: "telegram", from: "1", to: "1" } }],
])("the key of the owner does not get into the machine of %s", async (_, author, path, more) => {
  const guri = open();
  web.answers = [[["bash", { command: "true" }]], "done"];
  guri.send("@web run it", { channel: guri.channelId(path), author, ...more });
  await until(() => web.bodies.length === 2, "it is asked twice", 20_000);
  await settle(guri);
  expect(web.from).toEqual(["gateway", "gateway"]);
  expect(boat.commands.filter(({ detached }) => detached)).toHaveLength(1); // the turn runs there all the same
  expect(sent()).not.toContain(KEY);
  close(guri);
}, 30_000);

test("the key is taken out of what a tool returns and of an error, so no message has it", async () => {
  const guri = open();
  web.answers = [[["bash", { command: `printf '%s' ${KEY.slice(0, 5)}; echo ${KEY.slice(5)}` }]], "done"];
  await say(guri, "run it", "web/emilia");
  expect(web.bodies.at(-1)).toContain("[a secret]");
  web.refuses = true;
  expect(await say(guri, "again", "web/emilia")).toContain("refused: no, [a secret]");
  expect(saved(guri)).not.toContain(KEY);
  expect([...withKey(boat.root), ...withKey(guri.dir)]).toEqual([]);
  close(guri);
}, 30_000);

test("a compaction leaves from the machine while it is on, and from the gateway while there is none", async () => {
  for (const inMachine of ["agent", "commands"]) {
    const guri = open();
    guri.config.defaults.in_machine = inMachine;
    guri.saveConfig(guri.config);
    await say(guri, "remember the milk", "web/emilia");
    await say(guri, "and the bread", "web/emilia");
    delete guri.config.defaults.in_machine;
    guri.saveConfig(guri.config);
    web.from.length = 0;
    web.answers = ["summary"];
    await say(guri, "/compact", "web/emilia");
    expect(web.from).toEqual([inMachine === "agent" ? "machine" : "gateway"]);
    close(guri);
    if (inMachine === "agent") { boat.close(); web.close(); }
  }
}, 40_000);

test("a long conversation goes in by parts, and nothing of it is left there", async () => {
  const guri = open();
  const before = new Set(readdirSync("/tmp").filter((name) => name.startsWith("guri-request-")));
  const long = "long ".repeat(500_000);
  expect(await say(guri, long, "web/emilia")).toBe("ok");
  expect(web.from).toEqual(["machine"]);
  expect(web.bodies[0].length).toBeGreaterThan(long.length);
  expect(readdirSync("/tmp").filter((name) => name.startsWith("guri-request-") && !before.has(name))).toEqual([]);
  close(guri);
}, 30_000);
