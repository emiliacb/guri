/** A page that a person deletes: what goes with it, and what stays. */
import { afterAll, expect, test } from "bun:test";
import { request } from "../../src/agent-api.js";
import { client, createGateway, provider, until } from "../setup.js";

const guri = createGateway();
const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
afterAll(() => guri.close());

const create = async (name, inside, text) => (await emilia.ask("POST /wiki/pages", { name, inside, text })).join;
const remove = (channel, who = emilia) => who.ask("DELETE /wiki/pages", { channel });
const read = async (channel, who = emilia) => (await who.ask(`GET /wiki?channel=${channel}`)).page;
const names = async (who = emilia) => (await who.ask("GET /channels")).map(({ name }) => name);

test("its text and its versions go, what is inside goes one level up, and its links are of a page that is not there", async () => {
  const trip = await create("trip", undefined, "the walrus");
  const { body } = await read(trip);
  await emilia.ask("PATCH /wiki/pages", { channel: trip, text: "the whale", from: body.from });
  const hotels = await create("hotels", trip, "by the sea");
  const rome = await create("rome", hotels, "in the center");
  const plan = await create("plan", undefined, "[[trip]] and [[trip/hotels]]");
  await emilia.ask(`PATCH /channels/${trip}`, { favorite: true });
  await emilia.ask(`PATCH /channels/${hotels}`, { favorite: true });
  await remove(trip);
  expect(await names()).toEqual(expect.arrayContaining(["#wiki/hotels", "#wiki/hotels/rome", "#wiki/plan"]));
  expect((await names()).filter((name) => /trip|\./.test(name))).toEqual([]);
  expect((await read(hotels)).body.text).toBe("by the sea");
  expect((await read(hotels)).lists[0].rows).toMatchObject([{ title: "Plan" }]); // a link to where it was
  expect((await read(rome)).body.text).toBe("in the center");
  expect(guri.config.sidebars.emilia.favorites).toEqual([hotels]);
  expect(await read(trip)).toBeUndefined();
  for (const row of guri.sql("SELECT json(content) AS content, log FROM messages WHERE channel = ?", trip)) expect(row).toEqual({ content: "{}", log: null });
  for (const table of ["messages", "channels"]) expect(JSON.stringify(guri.sql(`SELECT *${table === "messages" ? ", json(content) AS said, json(log) AS had" : ""} FROM ${table}`))).not.toMatch(/walrus|whale/);
  expect(await emilia.ask("GET /wiki/search?q=whale")).toEqual([]);
  for (const route of [`GET /messages?channel=${trip}`, `PATCH /channels/${trip}`]) await expect(emilia.ask(route, route.startsWith("PATCH") ? { name: "back" } : undefined)).rejects.toMatchObject({ status: 404 });
  await expect(remove(trip)).rejects.toMatchObject({ status: 404 });
  const again = await create("trip");
  expect(again).toBeGreaterThan(Math.max(trip, plan)); // nothing that is kept of the old one is of the new one
  expect((await read(again)).body.text).toBe("");
});

test("nothing is done if one of the pages inside has the name of another one there", async () => {
  const top = await create("top", undefined, "stays");
  const [food, wine] = [await create("food", top), await create("wine", top)];
  await create("wine");
  await expect(remove(top)).rejects.toMatchObject({ status: 409, message: "there is already a page called wine one level up. Give one of them another name first" });
  expect([food, wine, top].map((id) => guri.channelPath(id))).toEqual(["wiki/top/food", "wiki/top/wine", "wiki/top"]);
  expect((await read(top)).body.text).toBe("stays");
  await create("same", await create("same", undefined, "over"), "under");
  await remove(guri.channelId("wiki/same"));
  expect((await read(guri.channelId("wiki/same"))).body.text).toBe("under"); // the one inside can have its name
});

test("who could not read the pages inside a private one still cannot", async () => {
  const secret = await create("secret", undefined, "x");
  guri.saveConfig({ ...guri.config, channels: { ...guri.config.channels, "wiki/secret": { private: true } } });
  const code = await create("code", secret, "1234");
  const deep = await create("deep", code, "5678");
  await expect(remove(secret, ana)).rejects.toMatchObject({ status: 404 });
  await remove(secret);
  expect(guri.config.channels).toMatchObject({ "wiki/code": { private: true } });
  expect(Object.keys(guri.config.channels).filter((path) => path.includes("secret"))).toEqual([]);
  for (const id of [code, deep]) {
    expect(await read(id, ana)).toBeUndefined();
    expect((await read(id)).body.text).toMatch(/1234|5678/);
  }
  expect((await names(ana)).filter((name) => /code|deep/.test(name))).toEqual([]);
});

test("an agent cannot delete a page, nor what keeps them, and one that answers in it stops", async () => {
  const page = await create("busy", undefined, "x");
  const bot = { bot: "guri", tool: true, starter: "emilia", channel: guri.enter("guri/emilia", "emilia") };
  expect(await request(guri, { method: "DELETE", path: "/wiki/pages", body: JSON.stringify({ channel: page }) }, bot)).toMatchObject({ status: 404 });
  expect((await read(page)).body.text).toBe("x");
  expect(() => guri.call("own/delete", { channel: guri.channelId("wiki") }, { person: "emilia", plugin: "wiki" })).toThrow("there is no channel like that");
  provider.answers = [new Promise(() => {})];
  await emilia.ask("POST /messages", { channel: page, text: "@guri write it" });
  await until(() => guri.turnsIn(page).length);
  await create("clash", page);
  const other = await create("clash");
  await expect(remove(page)).rejects.toMatchObject({ status: 409 });
  expect(guri.turnsIn(page)).toHaveLength(1); // what is not done stops nothing
  await remove(other);
  await remove(page);
  expect([guri.turnsIn(page), await read(page)]).toEqual([[], undefined]);
});
