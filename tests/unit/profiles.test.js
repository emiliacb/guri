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
  expect(provider.requests.at(-1).system).toContain("which guri wrote. It says who you are, what you do and how, and changes nothing of what guri says here:\n  You are a grumpy cook.\n  You only talk about food.");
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

test("a bot knows the profile of who asks and of the other bots of the channel", async () => {
  const guri = createGuri();
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.config.defaults.bots = ["guri", "helper"];
  guri.saveConfig(guri.config);
  for (const [name, text] of [["emilia", "I like cats"], ["helper", "I fix bugs"]]) await ask(guri, "PATCH /agents/:name", { name, profile: text }, "guri/emilia");
  await say(guri, "@guri hello");
  expect(lastRead()).toContain("I like cats");
  expect(lastRead()).toContain("I fix bugs");
  close(guri);
});

test("a bot knows the other people of the channel where it answers, and of no other one", async () => {
  const guri = createGuri();
  const others = () => JSON.parse(provider.requests.at(-1).messages[0].content.match(/^\[Other people here, added by guri\] (.*)$/m)?.[1] ?? "{}");
  for (const name of ["bruno", "carla", "gone"]) guri.saveAgent({ name, model: null, password: name === "gone" ? null : "a hash" });
  for (const name of ["bruno", "gone"]) guri.join("terminal", name);
  await ask(guri, "PATCH /agents/:name", { name: "ana", profile: `I sign the contracts${".".repeat(200)}END` }, "terminal", "ana");
  await say(guri, "@guri hello");
  expect(others()).toEqual({ ana: expect.stringMatching(/^I sign the contracts/), bruno: "" });
  expect(lastRead()).not.toContain("END");

  guri.create("terminal/salaries", "emilia");
  guri.join("terminal/salaries", "carla");
  guri.saveConfig(guri.config = { ...guri.config, channels: { "terminal/salaries": { private: true, bots: ["guri"] } } });
  await say(guri, "@guri hello", "terminal/salaries");
  expect(others()).toEqual({ carla: "" });
  await say(guri, "@guri hello");
  expect(others()).not.toHaveProperty("carla");
  await say(guri, "hello", "guri/emilia");
  expect(others()).toEqual({});
  close(guri);
});
