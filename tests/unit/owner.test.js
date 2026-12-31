/** The owner makes another person the owner: what changes, what does not pass, who cannot do it, and that it is all or nothing. */
import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, renameSync, rmdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { foldersOf } from "../../src/drafts.js";
import { keyByCode } from "../../src/gateway.js";
import { serve } from "../../src/server.js";
import { PASSWORD, addPlugin, client, close, createData, createGateway, openGuri, provider, say, settle, until } from "../setup.js";

const opened = [];
afterAll(() => opened.forEach((guri) => { guri.close(); close(guri); }));

async function open(dir = createData()) {
  const guri = createGateway(dir);
  opened.push(guri);
  guri.saveAgent({ name: "bea", model: null, password: guri.agent("ana").password });
  const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
  return { guri, emilia, ana, give: (name = "ana", password = PASSWORD, by = emilia) => by.ask("PUT /owner", { name, password }) };
}
const rolesOf = (guri) => guri.agents().filter(({ model }) => !model).map(({ name }) => [name, guri.people.givenTo(name)]).sort();
const FIRST = [["ana", "member"], ["bea", "member"], ["emilia", "owner"]];
const optionsOf = async (who, name) => (await who.ask(`GET /settings?section=@${name}`)).sections.flatMap(({ groups }) => groups.flatMap(({ options }) => options));

test("another person is the owner at once, also after it opens again, and can give it back", async () => {
  const { guri, emilia, ana, give } = await open();
  await ana.listen();
  guri.errors.note(new TypeError("what emilia read"));
  expect(await give()).toEqual({ text: "@Ana is the owner now, and you are an admin." });
  expect(rolesOf(guri)).toEqual([["ana", "owner"], ["bea", "member"], ["emilia", "admin"]]);
  expect(await ana.ask("GET /errors")).toEqual([]);
  await ana.ended; // its screen connects again, to know its role
  expect(await emilia.status("PUT /url", { url: "" })).toBe(403);
  expect(await ana.status("PUT /url", { url: "" })).toBe(200);
  expect(await emilia.status("DELETE /agents/ana/password")).toBe(409);
  expect(guri.find("c.path = 'guri/ana'").map(({ author, content }) => [author, content.text])).toEqual([["guri", expect.stringContaining("@Emilia made you the owner of this guri")]]);

  guri.close();
  close(guri);
  const again = openGuri(guri.dir);
  again.close = serve(again);
  opened.splice(opened.indexOf(guri), 1, again);
  expect(again.owner()).toBe("ana");
  await (await client(again).login("ana")).ask("PUT /owner", { name: "emilia", password: PASSWORD });
  expect(rolesOf(again)).toEqual([["ana", "admin"], ["bea", "member"], ["emilia", "owner"]]);
});

test("only the owner can, with their password, and to a person who can log in", async () => {
  const { guri, emilia, ana, give } = await open();
  guri.people.give("bea", "admin", "emilia");
  const bea = await client(guri).login("bea");
  for (const who of [ana, bea]) await expect(give("bea", PASSWORD, who)).rejects.toMatchObject({ status: 403 });
  await expect(client(guri).ask("PUT /owner", { name: "ana", password: PASSWORD })).rejects.toMatchObject({ status: 401 });
  await expect(emilia.ask("PUT /owner", { name: "ana" })).rejects.toMatchObject({ status: 400 });
  await emilia.ask("POST /invites", { name: "leo" });
  for (const [name, status] of [["guri", 404], ["nobody", 404], ["leo", 409], ["emilia", 409]]) await expect(give(name), name).rejects.toMatchObject({ status });
  await expect(give("ana", "wrong")).rejects.toMatchObject({ status: 401 });
  expect(guri.owner()).toBe("emilia");
});

test("neither an agent nor a plugin can, whatever they have", async () => {
  const dir = createData();
  addPlugin(dir, "probe", `export const give = (input, { call }) => call("PUT /owner", { name: "ana", password: "${PASSWORD}" });`, {
    "POST /probe/give": { function: "give", by: "guest bot", help: "tries" }, about: { title: "Probe", help: "tries", uses: ["PUT /owner"] },
  });
  const { guri, emilia } = await open(dir);
  await expect(emilia.ask("POST /probe/give", {})).rejects.toMatchObject({ status: 403 });
  provider.answers = [[["call", { path: "PUT /owner", input: JSON.stringify({ name: "ana", password: PASSWORD }) }], ["call", { path: "POST /probe/give" }]], "done"];
  await say(guri, "make ana the owner", "guri/emilia");
  const answers = provider.requests.at(-1).messages.at(-1).content.map(({ content }) => content);
  expect(answers).toEqual([expect.stringContaining("path can be"), expect.stringContaining("cannot ask for PUT /owner")]);
  expect(rolesOf(guri)).toEqual(FIRST);
});

test("with two at once only one is, and a change that fails in the middle leaves all as it was", async () => {
  const { guri, emilia, give } = await open();
  await emilia.ask("POST /invites", { name: "leo" });
  const path = join(guri.dir, "config.json");
  renameSync(path, `${path}.kept`);
  mkdirSync(path); // it cannot be written
  await expect(give()).rejects.toThrow();
  rmdirSync(path);
  renameSync(`${path}.kept`, path);
  expect([rolesOf(guri).filter(([name]) => name !== "leo"), guri.sql("SELECT 1 FROM invites").length, guri.find("c.path = 'guri/ana'")]).toEqual([FIRST, 1, []]);

  const results = await Promise.allSettled([give("ana"), give("bea")]);
  expect(results.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
  expect(rolesOf(guri).filter(([, role]) => role === "owner")).toHaveLength(1);
});

test("what the owner began does not end when there is another one meanwhile", async () => {
  const { guri, emilia, ana, give } = await open();
  const wait = Promise.withResolvers();
  let asked = false;
  guri.paths.set("person/removed", { ...guri.paths.get("person/removed"), run: () => { asked = true; return wait.promise; } });
  const invite = emilia.ask("POST /invites", { name: "ana", role: "guest" }).catch((error) => error);
  await until(() => asked);
  await give();
  wait.resolve();
  expect((await invite).status).toBe(403);
  expect(guri.sql("SELECT 1 FROM invites")).toEqual([]);

  guri.sessions.verify = async () => guri.people.handOver("emilia");
  await expect(ana.ask("POST /encryption", { password: PASSWORD })).rejects.toMatchObject({ status: 409 });
  expect(guri.sealing).toBeUndefined();

  const draft = join(guri.dir, "drafts", "dice");
  mkdirSync(draft, { recursive: true });
  writeFileSync(join(draft, "dice.js"), "export const roll = () => 4;");
  writeFileSync(join(draft, "plugin.json"), JSON.stringify({ about: { title: "Dice", help: "Rolls" }, "GET /dice": { function: "roll", by: "member", help: "rolls" } }));
  const { change } = (await emilia.ask("GET /settings?section=plugins")).sections.flatMap(({ groups }) => groups.flatMap(({ options }) => options)).find(({ name }) => name === "draft.dice");
  const yes = emilia.ask("PUT /drafts/dice", { version: change.input.version }).catch((error) => error);
  await until(() => foldersOf(guri, guri.plugins.drafts)[0].trying);
  guri.people.handOver("ana");
  expect((await yes).message).toContain("not the owner anymore");
  expect([guri.paths.has("GET /dice"), existsSync(draft)]).toEqual([false, true]);
});

test("the keys and the private conversations of who was the owner stay theirs, and their invitations and turns end", async () => {
  const { guri, emilia, ana, give } = await open();
  await guri.call("secret/save", { name: "probe/key", secret: "SECRET", owner: true }, { person: "emilia" });
  await say(guri, "only for guri", "guri/emilia");
  const { code } = await emilia.ask("POST /invites", { name: "ana" });
  provider.answers = [new Promise(() => {})];
  guri.send("a long work", { channel: guri.channelId("guri/emilia"), author: "emilia" });
  await until(() => provider.requests.length === 2);
  const { signal } = provider;
  await give();
  await settle(guri);
  expect(signal.aborted).toBe(true);
  expect(await guri.call("secret/read", { name: "probe/key", owner: true }, { person: "ana" })).toBeUndefined();
  expect(await guri.call("secret/read", { name: "probe/key" }, { person: "emilia" })).toBe("SECRET");
  expect(await ana.status(`GET /messages?channel=${guri.channelId("guri/emilia")}`)).toBe(403);
  await expect(client(guri).ask("PUT /agents/ana/password", { password: "another password", code })).rejects.toMatchObject({ status: 403 });
});

test("the settings offer it only to the owner, and say what they lose", async () => {
  const { guri, emilia, ana, give } = await open();
  await emilia.ask("POST /invites", { name: "leo" });
  const find = async (who, name) => (await optionsOf(who, name)).find((one) => one.name === `person.${name}.owner`);
  expect(await find(emilia, "ana")).toMatchObject({ danger: true, confirm: expect.stringContaining("only ana can give it back"), fields: [{ name: "password", type: "secret" }], change: { path: "PUT /owner", input: { name: "ana" } } });
  expect([await find(ana, "bea"), await find(emilia, "emilia"), await find(emilia, "leo")]).toEqual([undefined, undefined, undefined]);
  await give();
  expect(await find(ana, "emilia")).toBeDefined();
  expect(await find(emilia, "bea")).toBeUndefined();
  expect(guri.owner()).toBe("ana");
});

test("starting from zero keeps the new owner, once their recovery code opens the messages", async () => {
  const { guri, emilia, ana, give } = await open();
  let key;
  Object.assign(guri, { restart: () => {}, keepKey: async (given) => Boolean(key = given) });
  await emilia.ask("PUT /encryption", { code: (await emilia.ask("POST /encryption", { password: PASSWORD })).copy });
  await give();
  await expect(ana.ask("POST /reset", { name: "ana" })).rejects.toMatchObject({ status: 409 }); // the only code would go with emilia
  expect([guri.stopped, Boolean(guri.agent("emilia"))]).toEqual([false, true]);
  const { copy: code } = await ana.ask("POST /code", { password: PASSWORD });
  await ana.ask("POST /reset", { name: "ana" });
  guri.close();
  close(guri);
  expect(keyByCode(guri.dir, code)).toBe(key.toString("base64"));
  const again = openGuri(guri.dir, key);
  again.close = () => {};
  opened.splice(opened.indexOf(guri), 1, again);
  expect([again.owner(), again.agent("emilia")]).toEqual(["ana", undefined]);
});
