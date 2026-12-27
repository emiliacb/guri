import { expect, test } from "bun:test";
import { decide } from "../../src/turns.js";
import { PASSWORD, close, createGuri, lastRead, provider, say, settle } from "../setup.js";

test("in a channel a bot only gets the message that names it, and can read the rest", async () => {
  const guri = createGuri();
  await say(guri, "the trip is on monday");
  await say(guri, "@guri hello");
  expect(provider.requests).toHaveLength(1);
  expect(lastRead()).not.toContain("monday");

  provider.answers = [[["read", {}]], "on monday"];
  expect(await say(guri, "@guri when is it?")).toBe("on monday");
  expect(lastRead()).toContain("the trip is on monday");
});

test("in private it answers everything and remembers it, also in the channels inside", async () => {
  const guri = createGuri();
  await say(guri, "my cat is called Tom", "guri/emilia");
  await say(guri, "and now?", "guri/emilia");
  expect(lastRead()).toContain("Tom");

  expect(guri.channelPath(guri.channelId("guri/emilia/trip"))).toBe("guri/emilia/trip");
  provider.answers = ["without an @"];
  expect(await say(guri, "hello", "guri/emilia/trip")).toBe("without an @");
  expect(lastRead()).not.toContain("Tom");
  expect(() => guri.enter("guri/emilia/trip", "ana")).toThrow("private");
});

test("it never finds what somebody in the channel could not read", async () => {
  const guri = createGuri();
  guri.create("hidden", "emilia");
  guri.config.channels.hidden = { private: true };
  guri.saveConfig(guri.config);
  await say(guri, "word PUBLIC");
  await say(guri, "word HIDDEN", "hidden");
  await say(guri, "word DIRECT", "guri/emilia");
  const search = async (channel, author) => {
    provider.answers = [[["recall", { words: "word" }], ["read", { channel: "hidden" }], ["config", {}]], "done"];
    await say(guri, "@guri search", channel, author);
    return ["PUBLIC", "HIDDEN", "DIRECT"].filter((word) => lastRead().split("tool_result").slice(1).join().includes(word)).join();
  };

  expect(await search("terminal", "emilia")).toBe("PUBLIC");
  expect(await search("hidden", "emilia")).toBe("PUBLIC,HIDDEN");
  expect(await search("guri/ana", "ana")).toBe("PUBLIC");
  expect(await search("guri/emilia", "emilia")).toBe("PUBLIC,HIDDEN,DIRECT");
});

test("/clear and /compact change only that conversation", async () => {
  const guri = createGuri();
  await say(guri, "ONE", "guri/emilia");
  await say(guri, "ONE", "guri/ana", "ana");
  provider.answers = ["SUMMARY"];
  expect(await say(guri, "/compact", "guri/emilia")).toContain("SUMMARY");
  await say(guri, "two", "guri/emilia");
  expect(lastRead()).toContain("SUMMARY");
  expect(lastRead()).not.toContain("ONE");

  await say(guri, "/clear", "guri/emilia");
  await say(guri, "three", "guri/emilia");
  expect(lastRead()).not.toContain("SUMMARY");
  await say(guri, "two", "guri/ana", "ana");
  expect(lastRead()).toContain("ONE");
});

test("/clear and /compact say in a channel that they only work in private", async () => {
  const guri = createGuri();
  await say(guri, "@guri hello");
  for (const name of ["clear", "compact"]) expect(await say(guri, `/${name}`)).toBe(`Error: /${name} only works in a private conversation. Write @guri alone to go to yours`);
  expect(await say(guri, "/compact", "guri/emilia")).toBe("There is nothing to compact.");
  expect(provider.requests).toHaveLength(1);
});

test("what arrives while it works waits, and goes together for each person", async () => {
  const guri = createGuri();
  provider.answers = [[["bash", { command: "sleep 0.2" }]], "first", "second", "third"];
  guri.send("@guri a", { channel: "terminal", author: "emilia" });
  await Bun.sleep(60);
  for (const [text, author] of [["@guri b", "emilia"], ["@guri c", "emilia"], ["@guri d", "ana"]]) guri.send(text, { channel: "terminal", author });
  await settle(guri);
  expect(provider.requests).toHaveLength(4);
  expect(JSON.stringify(provider.requests[2].messages)).toMatch(/@guri b.*@guri c/);
});

test("a provider that uses the account of each person only answers with the one of who asks", async () => {
  const guri = createGuri();
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  await guri.unlock("emilia", PASSWORD);
  await guri.connect("emilia", "mine", "token-emilia");
  await expect(say(guri, "hello", "helper/ana", "ana")).rejects.toThrow("connect your Mine account first, in the accounts of your settings");
  expect(provider.requests).toHaveLength(0);
  expect(await say(guri, "hello", "helper/emilia")).toBe("ok");
  expect(provider.requests[0].account).toBe("token-emilia");
  await say(guri, "@guri hello");
  expect(provider.requests[1].account).toBeUndefined();
});

test("bash does not get the variables that a plugin keeps secret", async () => {
  const guri = createGuri();
  Object.assign(process.env, { SECRET_FOR_TESTS: "HIDDEN", OTHER_FOR_TESTS: "SEEN" });
  provider.answers = [[["bash", { command: "echo $SECRET_FOR_TESTS $OTHER_FOR_TESTS" }]], "done"];
  await say(guri, "@guri run it");
  delete process.env.SECRET_FOR_TESTS;
  delete process.env.OTHER_FOR_TESTS;
  const asked = JSON.stringify(provider.requests.at(-1).messages);
  expect(asked).toContain("SEEN");
  expect(asked).not.toContain("HIDDEN");
});

test("bash runs in the workspace, and what takes too long is cut", async () => {
  const own = `77.${String(process.pid).padStart(6, "0")}`; // another run of this at the same time has its own sleeps
  const guri = createGuri();
  guri.config.defaults.bash_seconds = 1;
  guri.saveConfig(guri.config);
  provider.answers = [[["bash", { command: "echo HELLO; pwd; exit 3" }], ["bash", { command: `sleep ${own}1 & sleep ${own}2` }]], "done"];
  await say(guri, "@guri run it");
  expect(lastRead()).toMatch(/HELLO.*workspace.*code 3/);
  expect(lastRead()).toContain("stopped after 1 s");
  expect(Bun.spawnSync(["pgrep", "-f", `^sleep ${own}`]).stdout.toString()).toBe("");
});

test("it opens again as it was", async () => {
  const guri = createGuri();
  provider.answers = [[["bash", { command: "echo hi" }]], "done"];
  await say(guri, "@guri run it");
  await say(guri, "hello", "guri/emilia");
  const before = JSON.stringify([...guri.states]);
  close(guri);
  const again = createGuri(guri.dir);
  expect(JSON.stringify([...again.states])).toBe(before);
  expect([...again.states.values()].some((state) => decide(state))).toBe(false);
  expect(() => createGuri(guri.dir)).toThrow("another guri");
});
