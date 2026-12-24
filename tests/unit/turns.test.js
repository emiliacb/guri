import { expect, test } from "bun:test";
import { decide } from "../../src/turns.js";
import { addPlugin, close, createData, createGuri, lastRead, provider, say, settle, until } from "../setup.js";

const never = () => new Promise(() => {});
const write = (guri, text, channel = "guri/emilia", author = "emilia") => guri.send(text, { channel, author });
const stop = (guri, person = "emilia", channel = "guri/emilia") => guri.call("turn/stop", { channel }, { person });
const texts = (guri, channel = "guri/emilia") => guri.find("c.path = ? AND m.content ->> '$.text' IS NOT NULL", channel).map(({ content }) => content.text);
const idOf = (guri, text) => guri.find("m.content ->> '$.text' = ?", text)[0].id;
/** Every tool that was asked for has a result, or the provider would reject the conversation. */
const isWhole = () => {
  const blocks = provider.requests.at(-1).messages.flatMap(({ content }) => Array.isArray(content) ? content : []);
  const ids = (type, name) => blocks.filter((block) => block.type === type).map((block) => block[name]);
  expect(ids("tool_result", "tool_use_id")).toEqual(ids("tool_use", "id"));
};

test("stopping a bot that thinks ends its turn, and what waited goes next, all together", async () => {
  const guri = createGuri();
  provider.answers = [never(), "done"];
  write(guri, "long");
  await Bun.sleep(20);
  write(guri, "one");
  write(guri, "two");
  const { signal } = provider;
  stop(guri);
  expect(signal.aborted).toBe(true); // or the request goes on, and is paid
  await settle(guri);
  expect(texts(guri)).toEqual(["long", "one", "two", "emilia stopped guri.", "done"]);
  expect(provider.requests).toHaveLength(2);
  expect(lastRead()).toMatch(/long.*emilia stopped guri.*one.*two/);
});

test("stopping a command kills it with its children, and the ones after it do not start", async () => {
  const guri = createGuri();
  provider.answers = [[["bash", { command: "sleep 79.5 & sleep 79.6" }], ["bash", { command: "touch started" }]]];
  write(guri, "run it");
  await Bun.sleep(150);
  stop(guri);
  await settle(guri);
  expect(Bun.spawnSync(["pgrep", "-f", "sleep 79"]).stdout.toString()).toBe("");
  expect(provider.requests).toHaveLength(1);
  provider.answers = [[["bash", { command: "ls" }]], "nothing"];
  expect(await say(guri, "and now?", "guri/emilia")).toBe("nothing");
  expect(lastRead()).toContain("halfway");
  expect(lastRead()).toContain("before it started");
  expect(lastRead()).toContain("(no output)");
  isWhole();
});

test("stopping an agent that is a program kills it", async () => {
  const dir = createData();
  addPlugin(dir, "runner", "export const ask = (_, { call }) => call('program/run', { command: ['sleep', '79.7'], seconds: 9, home: ['HOME'] });", { "agent/runner/ask": { function: "ask", help: "runs" } });
  const guri = createGuri(dir);
  const running = () => Bun.spawnSync(["pgrep", "-f", "sleep 79.7"]).stdout.toString();
  write(guri, "hello", "runner/emilia");
  await until(running);
  stop(guri, "emilia", "runner/emilia");
  await until(() => !running());
  await settle(guri);
  expect(texts(guri, "runner/emilia").at(-1)).toBe("emilia stopped runner.");
});

test("each person stops the bot that they asked, when there are two in the channel", async () => {
  const guri = createGuri();
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.config.channels["/"].bots = ["guri", "helper"];
  guri.saveConfig(guri.config);
  provider.answers = [never(), never()];
  write(guri, "@guri hello", "terminal");
  write(guri, "@helper hello", "terminal", "ana");
  await Bun.sleep(20);
  stop(guri, "ana", "terminal");
  await Bun.sleep(20);
  expect(texts(guri, "terminal").at(-1)).toBe("ana stopped helper.");
  expect([...guri.turns.keys()]).toEqual(["guri"]);
});

test("a turn that was stopped is still so when guri opens again", async () => {
  const guri = createGuri();
  provider.answers = [[["bash", { command: "sleep 5" }]]];
  write(guri, "run it");
  await Bun.sleep(100);
  stop(guri);
  await settle(guri);
  close(guri);
  const again = createGuri(guri.dir);
  expect([...again.states.values()].some((state) => decide(state))).toBe(false);
  await say(again, "hello", "guri/emilia");
  isWhole();
});

test("it does not wait to try again when it is stopped, and an answer that comes late is not saved", async () => {
  const guri = createGuri();
  provider.answers = [new Error("busy")];
  write(guri, "hello");
  await Bun.sleep(20);
  stop(guri);
  await settle(guri);
  expect(texts(guri).at(-1)).toBe("emilia stopped guri.");

  const late = Promise.withResolvers();
  provider.answers = [late.promise];
  write(guri, "again");
  await Bun.sleep(20);
  stop(guri);
  late.resolve({ content: [{ type: "text", text: "LATE" }], stop: "end_turn" });
  await settle(guri);
  expect(texts(guri)).not.toContain("LATE");
});

test("only who asked or the owner stops a bot, and only in that channel", async () => {
  const guri = createGuri();
  provider.answers = [never(), never()];
  write(guri, "@guri hello", "terminal");
  await Bun.sleep(20);
  expect(() => stop(guri, "ana", "terminal")).toThrow("only emilia");
  stop(guri);
  expect(guri.turns.size).toBe(1);
  stop(guri, "emilia", "terminal");
  await settle(guri);
  write(guri, "@guri hello", "terminal", "ana");
  await Bun.sleep(20);
  stop(guri, "emilia", "terminal");
  await settle(guri);
  expect(texts(guri, "terminal").filter((text) => text === "emilia stopped guri.")).toHaveLength(2);
});

test("a message that waits can be taken back, and the bot never sees it", async () => {
  const guri = createGuri();
  const answer = Promise.withResolvers();
  const take = (text, person = "emilia") => guri.call("message/take", { id: idOf(guri, text) }, { person });
  provider.answers = [answer.promise, "done"];
  write(guri, "first");
  await Bun.sleep(20);
  write(guri, "WRONG");
  write(guri, "right");
  expect(() => take("first")).toThrow("already read");
  expect(() => take("WRONG", "ana")).toThrow("already read");
  const last = idOf(guri, "right");
  expect(take("right")).toEqual({ text: "right" });
  expect(take("WRONG")).toEqual({ text: "WRONG" });
  write(guri, "right");
  expect(idOf(guri, "right")).toBeGreaterThan(last);
  answer.resolve({ content: [{ type: "text", text: "hi" }], stop: "end_turn" });
  await settle(guri);
  expect(lastRead()).toContain("right");
  expect(lastRead()).not.toContain("WRONG");
  expect(texts(guri)).not.toContain("WRONG");
});
