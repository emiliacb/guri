import { expect, test } from "bun:test";
import { close, createGuri, lastRead, openGuri, provider, say, settle, until } from "../setup.js";

const PRIVATE = "guri/emilia";
const change = (guri, id, text, person = "emilia") => guri.call("PATCH /messages/:id", { id, text, from: guri.find("m.id = ?", id)[0].edited?.versions }, { person });
const idOf = (guri, text) => guri.find("m.content ->> '$.text' = ?", text)[0].id;

test("a bot reads the last version of what was said", async () => {
  const guri = createGuri();
  await say(guri, "the sky is green", PRIVATE);
  change(guri, idOf(guri, "the sky is green"), "the sky is blue");
  change(guri, idOf(guri, "ok"), "ok, noted");
  await say(guri, "and now?", PRIVATE);
  expect(lastRead()).toContain("the sky is blue");
  expect(lastRead()).toContain("ok, noted");
  expect(lastRead()).not.toContain("green");
  close(guri);
});

test("read and recall give the last version with its id, and a bot changes it", async () => {
  const guri = createGuri();
  guri.send("we meet on monday", { channel: "terminal", author: "ana" });
  const id = idOf(guri, "we meet on monday");
  change(guri, id, "we meet on tuesday");
  provider.answers.push([["read", {}], ["read", { q: "monday" }], ["read", { q: "tuesday" }]], [["call", { path: "PATCH /messages/:id", input: JSON.stringify({ id, from: 2, text: "we meet on friday" }) }]], "done");
  await say(guri, "@guri look");
  expect(lastRead().split(`changed by emilia, message ${id}, version 2] we meet on tuesday`)).toHaveLength(3);
  expect(lastRead()).not.toContain("meet on monday");
  expect(guri.find("m.id = ?", id)[0]).toMatchObject({ author: "ana", content: { text: "we meet on friday" }, edited: { author: "guri", versions: 3 } });
  expect(guri.stateOf("guri", guri.channelId("terminal")).turn).toEqual([]);
  close(guri);
});

test("a bot cannot change a message of a channel that not everybody there can read", async () => {
  const guri = createGuri();
  await say(guri, "a secret", PRIVATE);
  const id = idOf(guri, "a secret");
  provider.answers.push([["call", { path: "PATCH /messages/:id", input: JSON.stringify({ id, text: "x" }) }]], "done");
  await say(guri, "@guri change it");
  expect(lastRead()).toContain("you cannot use guri/emilia here");
  expect(guri.logOf("messages", id)).toEqual([]);
  close(guri);
});

test("what a provider got does not change during a turn, also if the gateway opens again in the middle", async () => {
  const guri = createGuri();
  await say(guri, "before", PRIVATE);
  provider.requests = [];
  const wait = Promise.withResolvers();
  provider.answers.push([["bash", { command: "echo one" }]], wait.promise);
  guri.send("start", { channel: PRIVATE, author: "emilia" });
  while (provider.requests.length < 2) await Bun.sleep(5);
  await Bun.sleep(5);
  change(guri, idOf(guri, "before"), "BEFORE");
  change(guri, idOf(guri, "start"), "START");
  guri.stopping.resolve();
  guri.stopped = true;
  wait.reject(new Error("closing"));
  await settle(guri);
  close(guri);

  const again = openGuri(guri.dir);
  provider.answers = ["end"];
  again.pump();
  await settle(again);
  const [first, second, third] = provider.requests.map(({ messages }) => JSON.stringify(messages));
  expect(third).toBe(second);
  expect(second.startsWith(first.slice(0, -1))).toBe(true);
  await say(again, "next", PRIVATE);
  expect(lastRead()).toContain("BEFORE");
  close(again);
});

test("a bot does what somebody asked in their own words, not in the ones of another", async () => {
  const guri = createGuri();
  const wait = Promise.withResolvers();
  provider.answers.push(wait.promise, "end");
  guri.send("@guri busy", { channel: "terminal", author: "ana" });
  await Bun.sleep(5);
  guri.send("@guri water the plants", { channel: "terminal", author: "emilia" });
  const id = idOf(guri, "@guri water the plants");
  change(guri, id, "@guri water the plants twice");
  change(guri, id, "@guri burn the plants", "ana");
  wait.resolve("fine");
  await settle(guri);
  expect(lastRead()).toContain("water the plants twice");
  expect(lastRead()).not.toContain("burn");
  close(guri);
});

test("what an agent asked another one for a person is not changed by it for somebody else while it is done", async () => {
  const guri = createGuri();
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.config.defaults.bots = ["guri", "helper"];
  guri.saveConfig(guri.config);
  const wait = Promise.withResolvers();
  provider.answers = ["@helper water the plants", wait.promise];
  guri.send("@guri ask for it", { channel: "terminal", author: "emilia" });
  const asked = () => guri.find("m.content ->> '$.text' = '@helper water the plants'")[0]?.id;
  await until(asked);
  const id = asked();
  const edit = (person) => guri.call("PATCH /messages/:id", { id, text: "@helper burn the plants" }, { bot: "guri", tool: true, person, channel: guri.channelId("terminal") });
  expect(() => edit("ana")).toThrow("for emilia");
  expect(guri.logOf("messages", id)).toEqual([]);
  wait.resolve("done");
  await settle(guri);
  expect(edit("ana")).toBe("Changed.");
  close(guri);
});
