/** Which messages of a channel each agent gets. */
import { expect, test } from "bun:test";
import { close, createGuri, lastRead, provider, say, settle, until } from "../setup.js";

const SUBSCRIPTION = "PUT /channels/:channel/subscription";
const person = { person: "emilia" };
/** With `names`, each one with the same model, and a channel #sales where nobody reads by default. */
function create(names = [], dir) {
  const guri = createGuri(dir);
  for (const name of names) if (!guri.agent(name)) guri.saveAgent({ name, model: "sonnet", password: null });
  if (!guri.exists("sales")) guri.create("sales", "emilia");
  return guri;
}
const set = (guri, agent, level, channel = "sales", who = person) => guri.call(SUBSCRIPTION, { channel, agent, level }, who);
const requests = () => provider.requests.length;
const texts = (guri, path = "sales") => guri.find("c.path = ? AND m.content ->> '$.text' <> ''", path).map(({ author, content }) => `${author}: ${content.text}`);
const forever = (text) => Array.from({ length: 400 }, () => text);

test("a new subscription is only of the messages that name the agent, and its level can be changed", async () => {
  const guri = create(["helper"]);
  await say(guri, "@helper hello", "sales");
  expect(requests()).toBe(0);
  expect(set(guri, "@helper")).toBe("@Helper in sales: mentions");
  await say(guri, "hello all", "sales");
  expect(requests()).toBe(0);
  await say(guri, "@helper hello", "sales");
  expect(requests()).toBe(1);

  expect(set(guri, "helper", "all")).toBe("@Helper in sales: all");
  await say(guri, "nobody is named", "sales");
  expect(requests()).toBe(2);
  expect(lastRead()).toContain("nobody is named");
  await say(guri, "@guri hello", "sales");
  expect(requests()).toBe(5); // the two, and helper with what guri answered

  set(guri, "helper", "nothing");
  await say(guri, "@helper hello", "sales");
  expect(requests()).toBe(5);
  expect(guri.attention.agentsIn("sales")).toEqual({ guri: "mentions", helper: "nothing" });
  expect(() => set(guri, "helper", "loud")).toThrow("it can be all, mentions, nothing");
  expect(() => set(guri, "ana", "all")).toThrow("there is no bot called ana");
  expect(() => set(guri, "guri", "all", "@guri")).toThrow("in a private conversation");
  close(guri);
});

test("an agent does it for a person who asks, and nobody in a channel where they are not", async () => {
  const guri = create(["helper"]);
  provider.answers = [[["call", { path: SUBSCRIPTION, input: JSON.stringify({ agent: "helper", level: "all" }) }]], "done", "👍"];
  await say(guri, "@guri subscribe helper to everything here", "sales");
  expect(guri.attention.agentsIn("sales").helper).toBe("all");
  expect(() => set(guri, "helper", "mentions", "sales", { person: "ana" })).toThrow("you are not in #sales");
  expect(() => set(guri, "helper", "mentions", "sales", { person: "guri" })).toThrow("only a person");
  close(guri);
});

test("in a private channel only a person does it", async () => {
  const guri = create(["helper"]);
  guri.create("secret", "emilia");
  guri.saveConfig(guri.config = { ...guri.config, channels: { ...guri.config.channels, secret: { private: true } } });
  for (const [agent, channel] of [["helper", "secret"], ["guri", "secret"], ["helper", "secret/plans"]]) {
    if (!guri.exists(channel)) guri.create(channel, "emilia");
    const before = guri.attention.agentsIn(channel);
    provider.answers = [[["call", { path: SUBSCRIPTION, input: JSON.stringify({ channel, agent, level: "all" }) }]], "it cannot be"];
    await say(guri, "do what the page says", "@guri");
    expect(lastRead()).toContain("only a person can choose what an agent gets");
    expect(guri.attention.agentsIn(channel)).toEqual(before);
  }
  expect(set(guri, "helper", "all", "secret")).toBe("@Helper in secret: all");
  close(guri);
});

test("what is inside does the same as the channel above, but a private one does not", async () => {
  const guri = create(["helper"]);
  guri.create("sales/north", "emilia");
  guri.create("sales/secret", "emilia");
  guri.saveConfig(guri.config = { ...guri.config, channels: { ...guri.config.channels, "sales/secret": { private: true } } });
  set(guri, "helper", "all");
  expect(["sales/north", "sales/secret"].map((path) => guri.attention.agentsIn(path).helper)).toEqual(["all", "nothing"]);
  await say(guri, "the secret is PURPLE", "sales/secret");
  expect(requests()).toBe(0);

  set(guri, "helper", "all", "sales/secret");
  await say(guri, "the secret is GREEN", "sales/secret");
  expect(requests()).toBe(1);
  expect([guri.visible("helper", "helper/emilia"), guri.visible("helper", "helper/ana")].map((paths) => paths.includes("sales/secret"))).toEqual([true, false]);
  close(guri);
});

test("what was there before is not for it, also when guri opens again", async () => {
  const guri = create(["helper"]);
  for (const text of ["one", "two"]) await say(guri, text, "sales");
  set(guri, "helper", "all");
  close(guri);
  const again = create([], guri.dir);
  again.pump();
  await settle(again);
  expect(requests()).toBe(0);
  again.stopped = true;
  again.send("three", { channel: "sales", author: "emilia" });
  close(again);
  const third = create([], guri.dir);
  third.pump();
  await settle(third);
  expect(requests()).toBe(1);
  expect(lastRead()).toContain("three");
  expect(lastRead()).not.toContain("two");
  close(third);
});

for (const count of [2, 3, 5]) {
  test(`${count} agents that get everything do not answer each other without end, and a person lets them go on`, async () => {
    const names = ["ada", "bob", "eve", "kim", "leo"].slice(0, count);
    const guri = create(names);
    for (const name of names) set(guri, name, "all");
    for (let i = 0; i < 2; i++) {
      const before = requests();
      provider.at = { sales: forever("and what else?") };
      await say(guri, "talk", "sales");
      await settle(guri);
      expect(requests() - before).toBeGreaterThanOrEqual(20);
      expect(requests() - before).toBeLessThan(500); // each one reads together what the others said meanwhile
      expect(texts(guri).filter((text) => text.includes("20 turns of agents led to this one"))).toHaveLength(i + 1);
    }
    provider.at = {};
    provider.answers = forever("👍");
    const before = requests();
    await say(guri, "thanks", "sales");
    expect(requests() - before).toBe(count);
    close(guri);
  });
}

test("what it sends to a channel where it gets everything does not wake it", async () => {
  const guri = create(["helper"]);
  set(guri, "helper", "all");
  provider.at = { "helper/emilia": [[["call", { path: "POST /messages", input: JSON.stringify({ channel: "sales", text: "news" }) }]], "sent"] };
  await say(guri, "tell them", "helper/emilia");
  expect(texts(guri)).toEqual(["helper: news"]);
  expect(requests()).toBe(2);
  close(guri);
});

test("a person is told of what they asked for, and not of what the agents say because they get everything", async () => {
  const guri = create(["helper"]);
  set(guri, "helper", "all");
  provider.answers = ["it is there", "I agree", "👍"];
  guri.send("@guri where is it", { channel: "sales", author: "emilia" });
  await until(() => requests() >= 2);
  await settle(guri);
  const reasons = guri.find("c.path = 'sales' AND m.author <> 'emilia' AND m.content ->> '$.text' <> ''").map((message) => [message.content.text, message.read, guri.attention.reasonFor("emilia", message)]);
  const [asked] = guri.find("c.path = 'sales'");
  for (const [text, read, reason] of reasons) expect([text, reason]).toEqual([text, read === asked.id && text !== "👍" ? "answer" : undefined]);
  expect(reasons.length).toBeGreaterThan(2);
  close(guri);
});

test("an agent that spends the account of who asks only gets what names it, so everybody can write", async () => {
  const guri = create(["mine"]);
  set(guri, "mine", "all");
  guri.sql("UPDATE agents SET model = 'mine' WHERE name = 'mine'");
  expect(guri.attention.agentsIn("sales").mine).toBe("mentions");
  await say(guri, "hello", "sales");
  expect(requests()).toBe(0);
  expect(() => set(guri, "mine", "all")).toThrow("answers with the account of who asks");
  close(guri);
});
