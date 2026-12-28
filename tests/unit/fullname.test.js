import { expect, test } from "bun:test";
import { shownName, shownPlace, signed, userName, withNames } from "../../src/who.js";
import { wordsFor } from "../../src/words.js";
import { close, createGuri } from "../setup.js";

const PROFILE = "PATCH /agents/:name";
const appOf = (...agents) => ({ state: { person: "emilia" }, agents: () => agents, views: () => [], places: () => agents.map(({ name }) => ({ name: `@${name}` })) });

test("the full name is shown, or the user name with no @, and two that look the same say whose each one is", () => {
  const app = appOf({ name: "ana", fullname: "Ana Ruiz" }, { name: "bea", fullname: "ana  ruíz" }, { name: "leo" }, { name: "zoe", fullname: "Leo" }, { name: "guri", fullname: "Luna", model: "one" });
  expect(["guri", "ana", "bea", "leo", "zoe", "gone"].map((name) => shownName(app, name))).toEqual(["Luna", "Ana Ruiz @Ana", "ana  ruíz @Bea", "leo @Leo", "Leo @Zoe", "gone"]);
  expect(["@guri", "@guri/trip", "#trip"].map((place) => shownPlace(app, place))).toEqual(["Luna", "Luna/trip", "#trip"]);
});

test("what somebody wrote before the name was of another one keeps only the user name", () => {
  const app = appOf({ name: "ana", fullname: "Ana Ruiz", since: 10 });
  expect([5, 15].map((at) => signed(app, { author: "ana", at, content: { text: "hello" } }).called)).toEqual(["ana", "Ana Ruiz"]);
});

test("a user name with its @ starts with a capital, also in what was written before, and only the one of somebody", () => {
  const app = appOf({ name: "ana" }, { name: "guri", model: "one" });
  expect(["guri", "@guri/trip", "mcBot", "_x"].map(userName)).toEqual(["@Guri", "@Guri/trip", "@McBot", "@_x"]);
  const text = "@guri ask @ana, @gURI and @nobody at x@ana or a/@ana, not `@ana`\n```\n@ana\n```";
  const message = signed(app, { author: "ana", at: 1, content: { text } });
  expect(message.drawn).toBe("@Guri ask @Ana, @GURI and @nobody at x@ana or a/@ana, not `@ana`\n```\n@ana\n```");
  expect([message.content.text, withNames(app, undefined)]).toEqual([text, undefined]);
});

test("a name is completed with its capital, by the user name in any case or by a word of the full one", () => {
  const app = appOf({ name: "ana", fullname: "Lucía Ruiz" }, { name: "guri" });
  const words = (text) => wordsFor(app, { text: () => text, before: () => text });
  expect(["hi @an", "hi @AN", "hi @ruiz", "@luc"].map((text) => words(text).items.map(({ word, help }) => [word, help]))).toEqual(Array(4).fill([["@Ana", "Lucía Ruiz"]]));
  expect(words("@ana").whole).toBe(words("@ana").items[0].word); // so Enter sends it
});

test("each person changes only their full name, an admin the one of an agent, and an agent none", async () => {
  const guri = createGuri();
  guri.people.give("ana", "guest", "emilia");
  const change = async (person, name, fullname) => { await guri.call(PROFILE, { name, fullname }, { person }); return guri.agent(name.toLowerCase()).fullname; };
  expect([await change("emilia", "emilia", " Emilia  Cabral "), await change("ana", "ana", "Ana"), await change("emilia", "GURI", "Luna")]).toEqual(["Emilia Cabral", "Ana", "Luna"]);
  for (const [person, name] of [["ana", "emilia"], ["emilia", "ana"], ["ana", "guri"]]) await expect(change(person, name, "Other")).rejects.toThrow();
  const asked = { person: "emilia", bot: "guri", tool: true, channel: guri.enter("guri/emilia", "emilia") };
  await expect(guri.call(PROFILE, { name: "guri", fullname: "Other" }, asked)).rejects.toThrow("only a person");
  expect(["emilia", "ana", "guri"].map((name) => guri.agent(name).fullname)).toEqual(["Emilia Cabral", "Ana", "Luna"]);
  expect(await change("emilia", "emilia", "")).toBeFalsy();
  close(guri);
});

test("a full name is only text, and none passes for guri", async () => {
  const guri = createGuri();
  const wrong = ["<img onerror=x>", "a\nb", "\x1b[31mred", "@ana", "x".repeat(61), "...", "a\u{202e}b", "Guri", "gur\u{456}", "System", "guri system"];
  const change = async (fullname) => guri.call(PROFILE, { name: "emilia", fullname }, { person: "emilia" });
  for (const fullname of wrong) await expect(change(fullname)).rejects.toThrow();
  for (const fullname of ["José d’Arc-Peña", "李雷", "Анна Ким", "R. 2"]) await change(fullname);
  expect(guri.agent("emilia").fullname).toBe("R. 2");
  close(guri);
});
