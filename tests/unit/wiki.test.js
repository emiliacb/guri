import { afterAll, expect, test } from "bun:test";
import { Fatal } from "../../src/guri.js";
import { client, createGateway, provider, settle, until } from "../setup.js";

const guri = createGateway();
const emilia = await client(guri).login("emilia");
await emilia.listen();
afterAll(() => {
  emilia.stop();
  guri.close();
});
const create = async (name, inside) => (await emilia.ask("POST /wiki/pages", { name, inside })).join;
const read = (channel = "") => emilia.ask(`GET /wiki?channel=${channel}`);
const write = async (channel, text) => (await emilia.ask("POST /messages", { channel, text })).id;

test("without a wiki there is one empty page, and the first one creates it", async () => {
  expect(await read()).toEqual({ kind: "pages", title: "Wiki", pages: [{ name: "Home", title: "Wiki", channel: null, link: "wiki", inside: [] }], page: { channel: null, name: "Home", title: "Wiki", parts: [], tasks: [] } });
  const trip = await create("Lisbon trip");
  const inside = await create("museums", trip);
  const { pages, page } = await read(inside);
  expect(pages).toEqual([
    { name: "Home", title: "Wiki", channel: guri.channelId("wiki"), link: "wiki", inside: [] },
    { name: "lisbon trip", title: "Lisbon trip", channel: trip, link: "lisbon trip", inside: [{ name: "museums", title: "Museums", channel: inside, link: "museums", inside: [] }] },
  ]);
  expect(page).toMatchObject({ channel: inside, name: "museums", title: "Museums", parts: [] });
  expect(await create("lisbon trip")).toBe(trip);
  await expect(create("x", guri.channelId("terminal"))).rejects.toMatchObject({ status: 400 });
});

test("the parts of a page are its messages with their last version, and not what was asked there", async () => {
  const page = await create("food");
  const first = await write(page, "Eat fish");
  await emilia.ask(`PATCH /messages/${first}`, { text: "Eat **fish**", from: 1 });
  provider.answers = ["Drink port"];
  await write(page, "@guri write about the drinks");
  await settle(guri);
  await create("sweets", page);
  const { page: { parts } } = await read(page);
  expect(parts.map(({ author, content, edited }) => [author, content.text, edited?.versions])).toEqual([["emilia", "Eat **fish**", 2], ["guri", "Drink port", undefined]]);
});

test("a page says that an agent could not finish until something else is written there", async () => {
  const page = await create("prices");
  const parts = async () => (await read(page)).page.parts.map(({ content }) => content.text);
  provider.answers = [new Fatal("no credits are left")];
  await write(page, "@guri write the prices");
  await settle(guri);
  expect(await parts()).toEqual(["guri could not finish: no credits are left"]);
  await write(page, "It is free");
  expect(await parts()).toEqual(["It is free"]);
});

test("the screens ask again when a page changes, and its channel says that it is of the view", async () => {
  const refreshes = () => emilia.of("refresh").filter(({ path }) => path === "GET /wiki").length;
  const before = refreshes();
  const id = await write(guri.channelId("wiki"), "Hello");
  await until(() => refreshes() > before);
  await Bun.sleep(300);
  const written = refreshes();
  await emilia.ask(`PATCH /messages/${id}`, { text: "Hello, all" });
  await until(() => refreshes() > written);
  const named = refreshes();
  await emilia.ask(`PATCH /channels/${guri.channelId("wiki/food")}`, { name: "drinks" });
  await until(() => refreshes() > named);
  await emilia.ask(`PATCH /channels/${guri.channelId("wiki/drinks")}`, { name: "food" });
  expect(emilia.of("view").find(({ id }) => id === "GET /wiki")).toMatchObject({ kind: "pages", icon: "book", place: "center", channel: "wiki" });
});

test("a page of more than one answer of messages has them all", async () => {
  const page = await create("long");
  guri.db.transaction(() => { for (let i = 0; i < 620; i++) guri.save({ channel: page, author: "emilia", content: { text: `part ${i}` } }); })();
  expect((await read(page)).page.parts.map(({ content }) => content.text)).toEqual(Array.from({ length: 620 }, (_, i) => `part ${i}`));
});

test("who is not in a page does not see it", async () => {
  const ana = await client(guri).login("ana");
  expect((await ana.ask(`GET /wiki?channel=${guri.channelId("wiki/food")}`)).page).toMatchObject({ channel: null, parts: [] });
  expect(JSON.stringify(await ana.ask("GET /wiki"))).not.toContain("food");
});
