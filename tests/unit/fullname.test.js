import { expect, test } from "bun:test";
import { shownName, shownPlace, signed, userName, withNames } from "../../src/who.js";
import { wordsFor } from "../../src/words.js";
import { PASSWORD, close, createGateway, createGuri } from "../setup.js";

const PROFILE = "PATCH /agents/:name";
const appOf = (...agents) => ({ state: { person: "emilia" }, agents: () => agents, views: () => [], places: () => agents.map(({ name }) => ({ name: `@${name}` })) });

test("the full name is shown, or the user name with no @, and two that look the same say whose each one is", () => {
  const app = appOf({ name: "ana", fullname: "Ana Ruiz" }, { name: "bea", fullname: "ana  ruíz" }, { name: "leo" }, { name: "zoe", fullname: "Leo" }, { name: "guri", fullname: "Luna", model: "one" });
  expect(["guri", "ana", "bea", "leo", "zoe", "gone"].map((name) => shownName(app, name))).toEqual(["Luna", "Ana Ruiz @Ana", "ana  ruíz @Bea", "leo @Leo", "Leo @Zoe", "gone"]);
  const signs = appOf({ name: "ana", fullname: "🌻" }, { name: "bea" }, { name: "leo", fullname: "!!" }, { name: "zoe", fullname: "🌻" });
  expect(["ana", "bea", "leo", "zoe"].map((name) => shownName(signs, name))).toEqual(["🌻 @Ana", "bea", "!!", "🌻 @Zoe"]);
  expect(["@guri", "@guri/trip", "#trip"].map((place) => shownPlace(app, place))).toEqual(["Luna", "Luna/trip", "#trip"]);
});

test("what somebody wrote before the name was of another one keeps only the user name", () => {
  const app = appOf({ name: "ana", fullname: "Ana Ruiz", since: 10 });
  expect([5, 15].map((at) => signed(app, { author: "ana", at, content: { text: "hello" } }).called)).toEqual(["ana", "Ana Ruiz"]);
  const quoting = (at) => signed(app, { author: "guri", at: 20, content: { text: "yes", quote: { id: 1, author: "ana", at, text: "hello" } } }).content.quote.called;
  expect([quoting(5), quoting(15)]).toEqual(["ana", "Ana Ruiz"]);
  const offering = (at) => signed(app, { author: "guri", at, content: { text: "yes", offer: { goal: "sell", to: "ana", offered: "ana" } } }).content.offer.called;
  expect([offering(5), offering(15)]).toEqual([{ to: "ana", offered: "ana" }, { to: "Ana Ruiz", offered: "Ana Ruiz" }]);
});

test("a user name with its @ starts with a capital, also in what was written before, and only the one of somebody", () => {
  const app = appOf({ name: "ana" }, { name: "guri", model: "one" });
  expect(["guri", "@guri/trip", "mcBot", "_x"].map(userName)).toEqual(["@Guri", "@Guri/trip", "@McBot", "@_x"]);
  const kept = "x@ana or a/@ana, https://a.example/?q=@ana, b.example?q=@ana, not `@ana`\n```\n@ana\n```\n~~~\n@ana\n~~~";
  const text = `@guri ask @ana, @gURI and @nobody at ${kept}\n@ana`;
  const message = signed(app, { author: "ana", at: 1, content: { text } });
  expect(message.drawn).toBe(`@Guri ask @Ana, @GURI and @nobody at ${kept}\n@Ana`);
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
  expect([await change("emilia", "emilia", " Emilia Rivers "), await change("ana", "ana", "Ana"), await change("emilia", "GURI", "Luna")]).toEqual(["Emilia Rivers", "Ana", "Luna"]);
  for (const [person, name] of [["ana", "emilia"], ["emilia", "ana"], ["ana", "guri"]]) await expect(change(person, name, "Other")).rejects.toThrow();
  const asked = { person: "emilia", bot: "guri", tool: true, channel: guri.enter("guri/emilia", "emilia") };
  await expect(guri.call(PROFILE, { name: "guri", fullname: "Other" }, asked)).rejects.toThrow("only a person");
  expect(["emilia", "ana", "guri"].map((name) => guri.agent(name).fullname)).toEqual(["Emilia Rivers", "Ana", "Luna"]);
  expect(await change("emilia", "emilia", "")).toBeFalsy();
  close(guri);
});

test("a full name is any text of one line that is seen", async () => {
  const guri = createGuri();
  const wrong = ["a\nb", "\x1b[31mred", "a\u{202e}b", "\u{3164}", "a\u{2028}b", "\u{200d}", "\u{fe0f}", "\u{2800} \u{200d}", "\u{301}"];
  const change = async (fullname) => guri.call(PROFILE, { name: "emilia", fullname }, { person: "emilia" });
  for (const fullname of wrong) await expect(change(fullname)).rejects.toThrow();
  for (const fullname of ["José d’Arc-Peña", "李雷", "<b>Ana</b>", "x".repeat(300), "Ana ❤️", "Mc Анна", "R. 2"]) await change(fullname);
  expect(guri.agent("emilia").fullname).toBe("R. 2");
  close(guri);
});

test("who writes a name with its capital or its @ is somebody who is there, also to log in", async () => {
  const guri = createGateway();
  guri.saveAgent({ name: "ana", model: null, password: guri.agent("emilia").password });
  const owner = { person: "emilia" };
  expect(await guri.call("PUT /agents/:name/role", { name: "@Ana", role: "guest" }, owner)).toBe("ana: guest");
  expect(await guri.call("POST /sessions", { name: "Ana", password: PASSWORD }, { address: "1.1.1.1" })).toMatchObject({ person: "ana" });
  expect(() => guri.call("POST /agents", { name: "Ana" }, owner)).toThrow("already exists");
  await guri.close();
});
