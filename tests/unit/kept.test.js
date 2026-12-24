import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PASSWORD, addPlugin, client, close, createData, createGateway, createGuri, provider, say, until } from "../setup.js";

const NAME = "far/key";
const route = (person, name = NAME) => `/agents/${person}/accounts/${encodeURIComponent(name)}`;

test("a plugin asks a person for a secret, and only they can write it, read it and remove it", async () => {
  const guri = createGateway();
  const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
  const read = (person) => guri.call("secret/read", { name: NAME }, { person });
  const wanted = async () => (await emilia.ask("GET /agents")).find(({ name }) => name === "emilia").account?.map(({ bot, model, connected }) => ({ bot, model, connected }));

  await expect(emilia.ask(`PUT ${route("emilia")}`, { secret: "SECRET" })).rejects.toThrow("does not use the account of anybody"); // nobody asked for it
  expect(await wanted()).toBeUndefined();
  await guri.call("secret/save", { name: NAME }, { person: "emilia" });
  expect(await wanted()).toEqual([{ bot: "far-key", model: NAME, connected: false }]);
  expect(await read("emilia")).toBeUndefined();

  await expect(ana.ask(`PUT ${route("emilia")}`, { secret: "SECRET" })).rejects.toMatchObject({ status: 403 });
  await emilia.ask(`PUT ${route("emilia")}`, { secret: "SECRET" });
  expect(await wanted()).toEqual([{ bot: "far-key", model: NAME, connected: true }]);
  expect([await read("emilia"), await read("ana")]).toEqual(["SECRET", undefined]);
  expect(JSON.stringify([await emilia.ask("GET /agents"), await ana.ask("GET /agents")])).not.toContain("SECRET");
  expect((await ana.ask("GET /agents")).find(({ name }) => name === "emilia").account).toBeUndefined();
  for (const file of readdirSync(guri.dir).filter((name) => name.includes(".db"))) expect(readFileSync(join(guri.dir, file)).includes("SECRET"), file).toBe(false);

  await emilia.ask(`DELETE ${route("emilia")}`);
  expect([await wanted(), await read("emilia")]).toEqual([undefined, undefined]);
  guri.close();
});

test("a plugin knows before that its secret goes away, and cannot keep it there", async () => {
  const dir = createData();
  addPlugin(dir, "far", "export const forget = async ({ name }, { person, call }) => { globalThis.forgotten = [person, name, await call('secret/read', { name })]; throw new Error('it does not answer'); };", { "far/forget": { function: "forget", help: "ends it" } });
  const guri = createGateway(dir);
  const emilia = await client(guri).login("emilia");
  await guri.call("secret/save", { name: NAME, secret: "SECRET" }, { person: "emilia" });
  await expect(emilia.ask(`DELETE ${route("emilia")}`)).rejects.toThrow("it does not answer");
  expect(globalThis.forgotten).toEqual(["emilia", NAME, "SECRET"]);
  expect(await guri.call("secret/read", { name: NAME }, { person: "emilia" })).toBeUndefined();
  guri.close();
});

test("a secret goes on with a new password, and after the gateway opens again it waits for its person", async () => {
  const guri = createGuri();
  await guri.unlock("emilia", PASSWORD);
  await guri.call("secret/save", { name: NAME, secret: "SECRET" }, { person: "emilia" });
  await guri.rekey("emilia", "another password");
  close(guri);
  const again = createGuri(guri.dir);
  let found;
  again.call("secret/read", { name: NAME }, { person: "emilia" }).then((secret) => { found = secret; });
  await Bun.sleep(150);
  expect(found).toBeUndefined();
  await again.unlock("emilia", "another password");
  await until(() => found === "SECRET");
  close(again);
});

test("only a person has secrets, with a name that is not the one of a model", async () => {
  const guri = createGuri();
  await guri.unlock("emilia", PASSWORD);
  expect(() => guri.call("secret/save", { name: NAME, secret: "x" }, { person: "guri" })).toThrow("only a person");
  expect(() => guri.call("secret/save", { name: "mine", secret: "x" }, { person: "emilia" })).toThrow("is like");
  expect(() => guri.call("secret/save", { name: NAME, secret: "x" }, { person: "ana" })).toThrow("log in again");
  provider.answers = [[["call", { path: "secret/read", input: JSON.stringify({ name: NAME }) }]], "done"];
  await say(guri, "@guri read it");
  expect(JSON.stringify(provider.requests.at(-1).messages)).toContain("Error: path can be");
  close(guri);
});

test("an account that is connected while a secret is saved does not lose it", async () => {
  const guri = createGuri();
  await guri.unlock("emilia", PASSWORD);
  const connecting = guri.connect("emilia", "mine", "token-x");
  await guri.call("secret/save", { name: NAME, secret: "SECRET" }, { person: "emilia" });
  await connecting;
  expect(Object.keys(guri.agent("emilia").subscriptions).sort()).toEqual([NAME, "mine"]);
  close(guri);
});
