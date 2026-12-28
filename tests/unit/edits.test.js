import { afterAll, expect, test } from "bun:test";
import { client, createGateway, provider, settle, until } from "../setup.js";

const guri = createGateway();
const open = [];
afterAll(() => {
  open.forEach(({ stop }) => stop());
  guri.close();
});
async function enter(name, after) {
  const screen = await client(guri).login(name);
  await screen.listen(after);
  open.push(screen);
  await until(() => screen.of("ready").length);
  return screen;
}
const [emilia, ana] = [await enter("emilia"), await enter("ana")];
const terminal = guri.channelId("terminal");
const write = async (text, from = emilia, channel = terminal) => (await from.ask("POST /messages", { channel, text })).id;
const change = (id, text, from = 1, by = emilia) => by.ask(`PATCH /messages/${id}`, { text, from });
const read = async (query = "", by = emilia) => (await by.ask(`GET /messages?channel=${terminal}${query}`)).map(({ id, content, edited }) => [id, content.text, edited?.versions]);
const logOf = (id, by = emilia) => by.ask(`GET /messages/${id}/log`);

test("anybody in the channel changes a message, which stays where it was and as whose it was", async () => {
  const id = await write("one");
  const last = guri.lastId();
  expect(await change(id, "two", 1, ana)).toEqual({ id, edited: { author: "ana", at: expect.any(Number), versions: 2 } });
  await change(id, "three", 2);
  expect(guri.lastId()).toBe(last);
  const [row] = (await emilia.ask(`GET /messages?channel=${terminal}`)).slice(-1);
  expect(row).toEqual({ id, channel: terminal, author: "emilia", person: true, read: null, at: expect.any(Number), content: { text: "three" }, edited: { author: "emilia", at: expect.any(Number), versions: 3 } });
  expect(await logOf(id, ana)).toEqual([{ at: expect.any(Number), by: "ana", was: { text: "one" } }, { at: row.edited.at, by: "emilia", was: { text: "two" } }]);
  expect(guri.versions(guri.find("m.id = ?", id)[0]).map(({ author, text }) => [author, text])).toEqual([["emilia", "one"], ["ana", "two"], ["emilia", "three"]]);
});

test("a change over a version that is not the last saves nothing, and neither does the same text", async () => {
  const id = await write("first");
  await change(id, "second", 1, ana);
  await expect(change(id, "mine", 1)).rejects.toMatchObject({ status: 409 });
  await change(id, "second", 2);
  expect(await logOf(id)).toHaveLength(1);
});

test("what is of guri, an empty text and what is not there cannot be changed", async () => {
  guri.create("terminal/inside", "emilia");
  const card = guri.find("m.content ->> '$.child' IS NOT NULL").at(-1).id;
  guri.attention.fail("it broke", { channel: terminal });
  const system = guri.lastId();
  const later = guri.dispatch({ channel: terminal, author: "emilia", content: { text: "@guri x", first: "2099-01-01T09:00:00.000Z", every: "1d" } }).id;
  const plain = await write("plain");
  for (const [id, text, status] of [[card, "x", 400], [system, "x", 400], [later, "x", 400], [plain, " ", 400], [999_999, "x", 404]]) await expect(change(id, text)).rejects.toMatchObject({ status });
  const hidden = guri.dispatch({ channel: guri.channelId("guri/emilia"), author: "emilia", content: { text: "a secret" } }).id;
  await expect(change(hidden, "x", 1, ana)).rejects.toMatchObject({ status: 403 });
  await expect(logOf(hidden, ana)).rejects.toMatchObject({ status: 403 });
  expect(await logOf(hidden)).toEqual([]);
});

test("a change is not new, is not counted and notifies nobody, and arrives as the same message, also after a cut", async () => {
  const id = await write("quiet");
  const count = () => ana.of("channel").findLast((row) => row.id === terminal);
  const lastOf = (screen) => screen.of("message").findLast((row) => row.id === id);
  await until(() => lastOf(ana));
  const before = count();
  const last = guri.lastId();
  await change(id, "@ana louder");
  await until(() => lastOf(ana).content.text === "@ana louder");
  expect(lastOf(ana)).toMatchObject({ edited: { versions: 2 } });
  expect(lastOf(ana).notify).toBeUndefined();
  expect(JSON.stringify(ana.events)).not.toContain("log");
  expect([count().unseen, count().count]).toEqual([before.unseen, before.count]);
  const back = await enter("ana", last);
  expect(lastOf(back).content.text).toBe("@ana louder");
});

test("a search finds the text of now", async () => {
  const id = await write("a zebra");
  await change(id, "a giraffe");
  expect(await read("&q=zebra")).toEqual([]);
  expect(await read("&q=GIRAFFE")).toEqual([[id, "a giraffe", 2]]);
});

test("a change does not decide again who answers, also when guri opens again", async () => {
  const [plain, asked] = [await write("nobody"), await write("@guri hello")];
  await settle(guri);
  provider.requests = [];
  await change(plain, "@guri hello");
  await change(asked, "hello");
  await settle(guri);
  expect(provider.requests).toHaveLength(0);
  const rows = guri.find("m.id IN (?, ?)", plain, asked);
  expect(rows.map((row) => guri.asks("guri", row))).toEqual([false, true]);
});

test("a message that is taken back loses what it said before too", async () => {
  const wait = Promise.withResolvers();
  provider.answers = [wait.promise];
  const channel = guri.channelId("guri/emilia");
  await write("busy", emilia, channel);
  await until(() => provider.requests.length);
  const id = await write("a draft", emilia, channel);
  await change(id, "better");
  expect(await emilia.ask(`DELETE /messages/${id}`)).toEqual({ text: "better" });
  expect(guri.sql("SELECT json(content) AS content FROM messages WHERE id = ?", id)).toEqual([{ content: '{"host":"near","deleted":true}' }]);
  await expect(logOf(id)).rejects.toMatchObject({ status: 404 });
  wait.resolve("fine");
  await settle(guri);
  expect(provider.requests).toHaveLength(1);
});

test("a field that is altered leaves no version, and null takes one away, also inside another", () => {
  const { id } = guri.save({ channel: terminal, author: "guri", content: { text: "ok", end: { done: "it is met" } } });
  const read = () => guri.find("m.id = ?", id)[0];
  guri.alter(id, { end: { done: null, until: 5 }, quiet: true });
  expect(read()).toMatchObject({ content: { text: "ok", end: { until: 5 }, quiet: true } });
  expect(read().content.end).toEqual({ until: 5 });
  expect(read().edited).toBeUndefined();
  guri.alter(id, { end: null });
  expect(read().content).toEqual({ text: "ok", quiet: true });
});
