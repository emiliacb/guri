/** A person answers one message: it is quoted by its id, and who reads it gets what it says now. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { join } from "node:path";
import { Guri } from "../../src/guri.js";
import { seenBy } from "../../src/rows.js";
import { SOCKET } from "../../src/server.js";
import { createApp } from "../../src/ui.js";
import { PASSWORD, client, close, createGateway, createGuri, lastRead, provider, say, settle, until } from "../setup.js";

const last = (guri, where = "TRUE") => guri.find(`m.content ->> '$.text' IS NOT NULL AND (${where})`).at(-1);
const quote = async (guri, text, id, channel = "guri/emilia", author = "emilia") => {
  const message = guri.send(text, { channel, author, quote: id });
  await settle(guri);
  return message;
};

test("a bot reads the message that is answered whole, also an old one, and as it was when its turn began", async () => {
  const guri = createGuri();
  provider.answers = [`the plan\n${"x".repeat(5_000)} END`];
  await say(guri, "a plan", "guri/emilia");
  const plan = last(guri);
  await say(guri, "/clear", "guri/emilia");
  const { promise, resolve } = Promise.withResolvers();
  provider.answers = [[["bash", { command: "true" }]], promise, "done"];
  guri.send("do it", { channel: "guri/emilia", author: "emilia", quote: plan.id });
  await until(() => provider.requests.length === 3);
  expect(lastRead()).toContain("do it\\n[It answers this message of guri in guri/emilia");
  expect(lastRead()).toContain("> the plan\\n> xxx");
  expect(lastRead()).toContain("END");
  const [first, second] = provider.requests.slice(-2).map(({ messages }) => JSON.stringify(messages[0]));
  guri.edit(plan, { text: "another plan", from: 1, by: "emilia" });
  resolve([["bash", { command: "true" }]]);
  await settle(guri);
  expect(second).toBe(first);
  expect(JSON.stringify(provider.requests.at(-1).messages)).toContain("> the plan");
  await quote(guri, "and now?", plan.id);
  expect(lastRead()).toContain("> another plan");

  provider.answers = [[["read", {}]], "ok"];
  await say(guri, "what was said?", "guri/emilia");
  expect(lastRead()).toContain(`message ${plan.id}, version 2]\\\\n> another plan`.replaceAll("\\\\", "\\"));
  close(guri);
});

test("in a channel, who quotes an agent is answered by it, unless they name another one", async () => {
  const guri = createGuri();
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.saveConfig(guri.config = { ...guri.config, defaults: { ...guri.config.defaults, bots: ["guri", "helper"] } });
  await say(guri, "@guri hello");
  const answer = last(guri);
  await quote(guri, "why?", answer.id, "terminal");
  expect(last(guri)).toMatchObject({ author: "guri", content: { text: "ok" } });
  await quote(guri, "@helper is it so?", answer.id, "terminal");
  expect(last(guri).author).toBe("helper");
  const before = provider.requests.length;
  const ana = guri.send("hi", { channel: "terminal", author: "ana" });
  await quote(guri, "hi ana", ana.id, "terminal");
  expect(provider.requests).toHaveLength(before);
  close(guri);
});

let guri, emilia;
beforeAll(async () => {
  guri = createGateway();
  emilia = await client(guri).login("emilia");
});
afterAll(() => { guri.close(); close(guri); });

test("a screen gets who wrote it and the start of what it says now, and again when it changes or goes away", async () => {
  const wait = Promise.withResolvers();
  provider.answers = [wait.promise];
  await emilia.ask("POST /messages", { channel: "@guri", text: "one" });
  const { id } = await emilia.ask("POST /messages", { channel: "@guri", text: "y".repeat(1_000) });
  const answer = await emilia.ask("POST /messages", { channel: "@guri", text: "two", quote: id });
  const shown = async () => (await emilia.ask("GET /messages?channel=@guri")).find((message) => message.id === answer.id).content.quote;
  expect(await shown()).toEqual({ id, channel: guri.channelId("guri/emilia"), author: "emilia", at: expect.any(Number), text: "y".repeat(300) });
  expect(guri.find("m.id = ?", answer.id)[0].content).toEqual({ text: "two", quote: id, host: "near" });

  await emilia.listen();
  const told = () => emilia.of("message").filter((message) => message.id === answer.id).at(-1)?.content.quote;
  await until(() => emilia.of("ready").length);
  await emilia.ask(`PATCH /messages/${id}`, { text: "short", from: 1 });
  await until(() => told()?.text === "short");
  await emilia.ask(`DELETE /messages/${id}`);
  await until(() => told() && !("text" in told()));
  expect(told()).toEqual({ id });
  wait.resolve("ok");
  await settle(guri);
  emilia.stop();
});

test("a thread in the conversation with an agent is a chat, whose goal is the answer, and the second one goes to the same", async () => {
  const guri = createGuri();
  provider.answers = ["the plan"];
  await say(guri, "a plan", "guri/emilia");
  const plan = last(guri);
  const answer = async (text, more) => {
    const output = await guri.call("POST /messages", { channel: "@guri", text, quote: plan.id, thread: true, ...more }, { person: "emilia" });
    await settle(guri);
    return output;
  };
  const { join } = await answer("Make it shorter, please, for all of us");
  expect(guri.channelPath(join)).toBe("guri/emilia/make it shorter please for");
  expect(last(guri, `c.id = ${plan.channel} AND m.author = 'guri'`).id).toBe(plan.id); // it answers only in the thread
  expect(guri.chats.rowOf(join)).toMatchObject({ agent: "guri", by: "emilia", from: plan.channel });
  expect(guri.channelRows().find(({ id }) => id === join).goal).toBe("Make it shorter, please, for all of us");
  expect(lastRead()).toContain("Make it shorter, please, for all of us\\n[It answers this message of guri in guri/emilia");
  expect(lastRead()).toContain("> the plan");
  expect(await answer("/shorter")).toMatchObject({ join });
  expect(guri.find("c.id = ? AND m.author = 'emilia'", join).map(({ content }) => content.text)).toEqual(["Make it shorter, please, for all of us", " /shorter"]);
  expect(guri.quotes.sourceOf(join)).toBe(plan.id);

  const other = last(guri, `c.id = ${join}`);
  const inside = await answer("[image 0123456789abcdef.jpg]", { channel: join, quote: other.id });
  expect(guri.channelPath(inside.join)).toBe("guri/emilia/chat");
  expect(() => guri.quotes.thread("", { channel: plan.channel, author: "emilia", quote: 999 })).toThrow("there is no message");
  close(guri);
});

test("in a channel a thread is a channel inside it, and its bot does not repeat what somebody there cannot read", async () => {
  const guri = createGuri();
  const secret = guri.create("secret", "emilia");
  guri.saveConfig(guri.config = { ...guri.config, channels: { ...guri.config.channels, secret: { private: true } } });
  const { id } = guri.send("the price is 10", { channel: secret, author: "emilia" });
  const thread = guri.quotes.thread("@guri is it?", { channel: secret, author: "emilia", quote: id });
  await settle(guri);
  expect(guri.channelPath(thread)).toBe("secret/guri is it");
  expect(guri.chats.has(thread)).toBe(false);
  expect(lastRead()).toContain("> the price is 10");
  guri.addMember("secret/guri is it", "ana");
  guri.send("@guri and now?", { channel: thread, author: "ana" });
  await settle(guri);
  expect(JSON.stringify(provider.requests.at(-1).messages)).not.toContain("the price is 10");
  const seen = (person) => seenBy(guri, person).messages("m.channel = ? AND m.content ->> '$.quote' = ?", thread, id)[0].content.quote;
  expect(seen("emilia")).toMatchObject({ text: "the price is 10" });
  expect(seen("ana")).toEqual({ id });
  close(guri);
  const again = new Guri(guri.dir);
  expect(again.quotes.sourceOf(thread)).toBe(id);
  close(again);
});

test("who cannot read the thread of a message opens another one", () => {
  const guri = createGuri();
  const { id, channel } = guri.send("the price is 10", { channel: "terminal", author: "emilia" });
  const first = guri.quotes.thread("why?", { channel, author: "emilia", quote: id });
  expect(guri.quotes.thread("because", { channel, author: "ana", quote: id })).toBe(first);
  guri.saveConfig(guri.config = { ...guri.config, channels: { ...guri.config.channels, "terminal/why": { private: true } } });
  guri.sql("DELETE FROM seen WHERE agent = 'ana' AND channel = ?", first);
  expect(guri.channelPath(guri.quotes.thread("mine", { channel, author: "ana", quote: id }))).toBe("terminal/mine");
  close(guri);
});

test("only a message of that channel that can be read there is quoted", async () => {
  const { id } = await emilia.ask("POST /messages", { channel: "terminal", text: "here" });
  for (const quote of [id, 99_999, "x"]) await expect(emilia.ask("POST /messages", { channel: "@guri", text: "no", quote })).rejects.toMatchObject({ status: 404 });
  const child = await emilia.ask("POST /channels", { channel: "terminal/trip" });
  const card = guri.find("m.content ->> '$.child' = ?", child.join)[0];
  await expect(emilia.ask("POST /messages", { channel: "terminal", text: "no", quote: card.id })).rejects.toMatchObject({ status: 404 });
});

test("a screen ignores the change of a message older than all that it has loaded", async () => {
  guri.join("@ana", "emilia");
  const channel = guri.channelId(guri.channelPath(guri.enter("@ana", "emilia")));
  const send = (text) => guri.dispatch({ channel, author: "ana", content: { text } });
  const app = createApp({ unix: join(guri.dir, SOCKET) }, { state: {}, quit() {} });
  await app.login({ name: "emilia", password: PASSWORD });
  const texts = () => app.messages(channel).map(({ content }) => content.text);
  app.messages(channel); // loads it while it is empty
  const old = send("old");
  await until(() => texts().length === 1); // nothing loaded: what arrives is kept
  for (let n = 0; n < 500; n++) send(`m${n}`); // an answer has 500
  const again = createApp({ unix: join(guri.dir, SOCKET) }, { state: {}, quit() {} });
  await again.login({ name: "emilia", password: PASSWORD });
  const loaded = () => again.messages(channel).map(({ content }) => content.text);
  await until(() => loaded().length === 500);
  guri.edit(old, { text: "changed", from: 1, by: "ana" });
  send("last");
  await until(() => loaded().at(-1) === "last");
  expect(loaded()).not.toContain("changed");
});
