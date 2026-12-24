import { expect, test } from "bun:test";
import { ask, close, createGuri, lastRead, provider, say } from "../setup.js";

test("a bot creates another one with its profile, which reads it in its prompt", async () => {
  const guri = createGuri();
  const profile = "You are a grumpy cook.\nYou only talk about food.";
  provider.answers = [[["agent", { name: "chef", model: "sonnet", profile }]], "done"];
  await say(guri, "create a cook", "guri/emilia");
  expect(guri.agent("chef")).toMatchObject({ model: "sonnet", profile });
  expect(provider.requests[0].system).not.toContain("your profile");
  expect(provider.requests[0].tools.find(({ name }) => name === "agent").description).toContain("sonnet");

  await say(guri, "hello", "chef/emilia");
  expect(provider.requests.at(-1).system).toContain(profile);
  close(guri);
});

test("the profile of a bot can be changed by anybody, and the one of a person only by them", async () => {
  const guri = createGuri();
  expect(await ask(guri, "PATCH /agents/:name", { name: "guri", profile: "You like short words" }, "guri/emilia")).toBe("guri: You like short words");
  expect(await ask(guri, "PATCH /agents/:name", { name: "guri" }, "guri/emilia")).toBe("guri: You like short words");
  expect(await ask(guri, "PATCH /agents/:name", { name: "guri", profile: "-" }, "guri/emilia")).toBe("guri: it has no profile");
  expect(await ask(guri, "PATCH /agents/:name", { name: "emilia", profile: "I live in Buenos Aires" }, "guri/emilia")).toContain("Buenos Aires");
  expect(await ask(guri, "PATCH /agents/:name", { name: "emilia", profile: "wrong" }, "guri/ana", "ana")).toContain("only emilia can change");
  expect(await ask(guri, "PATCH /agents/:name", { name: "nobody" }, "guri/emilia")).toContain("there is no agent called nobody");
  close(guri);
});

test("a bot knows the profile of who asks and of the other bots of the channel, and of nobody else", async () => {
  const guri = createGuri();
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.config.channels["/"].bots = ["guri", "helper"];
  guri.saveConfig(guri.config);
  for (const [name, text] of [["emilia", "I like cats"], ["ana", "I like dogs"], ["helper", "I fix bugs"]]) await ask(guri, "PATCH /agents/:name", { name, profile: text }, `guri/${name === "ana" ? "ana" : "emilia"}`, name === "ana" ? "ana" : "emilia");
  await say(guri, "@guri hello");
  expect(lastRead()).toContain("I like cats");
  expect(lastRead()).toContain("I fix bugs");
  expect(lastRead()).not.toContain("I like dogs");
  close(guri);
});
