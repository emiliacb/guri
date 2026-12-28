/** Who is in each channel: adding another person, and what each one gets there. */
import { afterEach, expect, test } from "bun:test";
import { memberOptions } from "../../src/alerts.js";
import { seenBy } from "../../src/rows.js";
import { close, createGuri, lastRead, provider, say } from "../setup.js";

const MEMBER = "PUT /channels/:channel/members/:name";
let guri;
afterEach(() => close(guri));
function create() {
  guri = createGuri();
  guri.saveAgent({ name: "bea", model: null, password: null });
  guri.create("sales", "emilia");
}
const add = (name, channel = "sales", person = "emilia") => guri.call(MEMBER, { channel, name }, { person });
const peopleIn = (path, person = "emilia") => seenBy(guri, person).rows.channel.find((row) => row.path === path)?.people;

test("who is in a channel adds another person, who is told of it and has nothing else new", () => {
  create();
  guri.send("from before", { channel: "sales", author: "emilia" });
  expect(peopleIn("sales")).toEqual({ emilia: true, ana: false, bea: false });
  expect(peopleIn("sales", "ana")).toBeUndefined();
  add("@ana");
  expect(peopleIn("sales", "ana")).toEqual({ emilia: true, ana: true, bea: false });
  const [last] = guri.find("m.id = ?", guri.lastId());
  expect([last.author, last.content.text, guri.attention.unseen("ana").get(last.channel)]).toEqual(["emilia", "emilia added ana.", 1]);
  expect(["ana", "bea", "emilia"].map((name) => guri.attention.reasonFor(name, last))).toEqual(["added", undefined, undefined]);
  add("ana");
  expect(guri.lastId()).toBe(last.id);

  guri.create("sales/north", "emilia");
  expect(peopleIn("sales/north")).toEqual({ emilia: true, ana: true, bea: false });
  expect(peopleIn("guri/emilia")).toBeUndefined();
});

test("nobody is added by who is not there, nor to what is private, and an agent is not a person", () => {
  create();
  guri.create("secret", "emilia");
  guri.saveConfig(guri.config = { ...guri.config, channels: { ...guri.config.channels, secret: { private: true } } });
  expect(() => add("bea", "sales", "ana")).toThrow("you are not in #sales");
  for (const channel of ["secret", "@ana"]) expect(() => add("bea", channel)).toThrow("is private");
  expect(() => add("guri")).toThrow("is an agent");
  expect(() => add("nobody")).toThrow("there is nobody called nobody");
  expect(peopleIn("secret")).toEqual({ emilia: true });
});

test("an agent does it for the person who asks, and only where that person is", async () => {
  create();
  guri.create("theirs", "ana");
  const asks = async (channel) => {
    provider.answers = [[["call", { path: MEMBER, input: JSON.stringify({ channel, name: "bea" }) }]], "done"];
    await say(guri, "add bea there", "guri/emilia");
  };
  await asks("sales");
  expect([guri.isIn("bea", "sales"), guri.find("c.path = 'sales'").at(-1).content.text]).toEqual([true, "guri added bea."]);
  await asks("theirs");
  expect(guri.isIn("bea", "theirs")).toBe(false);
  expect(lastRead()).toContain("you cannot use theirs here");
});

test("everybody is in one list, with the same words for what each one gets", () => {
  const did = [];
  const everybody = [{ name: "guri", model: "one" }, { name: "mine", model: "two", account: "ready" }, { name: "emilia" }, { name: "ana" }, { name: "bea" }, { name: "leo" }];
  const [{ inside }] = memberOptions({ agents: { guri: "mentions", mine: "nothing" }, people: { emilia: true, ana: true, bea: false }, usual: "mentions" }, everybody, {
    me: "emilia", choose: (...given) => did.push(["choose", ...given]), add: (name) => did.push(["add", name]), write: (name) => did.push(["write", name]),
  });
  expect(inside.map(({ title, key }) => `${title}: ${key}`)).toEqual(["@guri: Only when named", "@mine: Nothing", "@emilia: Only when named", "@ana: Is here", "@bea: Is not here"]);
  expect(inside[1].inside.map(({ title }) => title)).toEqual(["Only when named", "Nothing"]);
  for (const one of inside) one.inside[0].run();
  expect(did).toEqual([["choose", "all", "guri"], ["choose", "mentions", "mine"], ["choose", ""], ["write", "ana"], ["add", "bea"]]);
});
