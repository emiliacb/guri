/** A person answers one message: it is quoted by its id, and who reads it gets what it says now. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { client, close, createGateway, createGuri, lastRead, provider, say, settle, until } from "../setup.js";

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
  guri.saveConfig(guri.config = { ...guri.config, channels: { "/": { ...guri.config.channels["/"], bots: ["guri", "helper"] } } });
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
  expect(await shown()).toEqual({ id, channel: guri.channelId("guri/emilia"), author: "emilia", text: "y".repeat(300) });
  expect(guri.find("m.id = ?", answer.id)[0].content).toEqual({ text: "two", quote: id });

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

test("only a message of that channel that can be read there is quoted", async () => {
  const { id } = await emilia.ask("POST /messages", { channel: "terminal", text: "here" });
  for (const quote of [id, 99_999, "x"]) await expect(emilia.ask("POST /messages", { channel: "@guri", text: "no", quote })).rejects.toMatchObject({ status: 404 });
  const child = await emilia.ask("POST /channels", { channel: "terminal/trip" });
  const card = guri.find("m.content ->> '$.child' = ?", child.join)[0];
  await expect(emilia.ask("POST /messages", { channel: "terminal", text: "no", quote: card.id })).rejects.toMatchObject({ status: 404 });
});
