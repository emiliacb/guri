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
const LEAVE = "DELETE /channels/:channel/members/:name";
const leave = (person, channel = "sales", name = person) => guri.call(LEAVE, { channel, name }, { person });
const add = (name, channel = "sales", person = "emilia") => guri.call(MEMBER, { channel, name }, { person });
const peopleIn = (path, person = "emilia") => seenBy(guri, person).rows.channel.find((row) => row.path === path)?.people;

test("who is in a channel adds another person, who is told of it and has nothing else new", () => {
  create();
  guri.send("from before", { channel: "sales", author: "emilia" });
  expect(peopleIn("sales")).toEqual({ emilia: true, ana: false, bea: false });
  expect(peopleIn("sales", "ana")).toBeUndefined();
  guri.editRow("agents", "emilia", { fullname: "Emilia Rivers" }, "emilia");
  add("@Ana");
  expect(peopleIn("sales", "ana")).toEqual({ emilia: true, ana: true, bea: false });
  const [last] = guri.find("m.id = ?", guri.lastId());
  expect([last.author, last.content.text, guri.attention.unseen("ana").get(last.channel)]).toEqual(["emilia", "Emilia Rivers added ana.", 1]);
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
  expect(() => add("bea", "@ana")).toThrow("is private");
  expect(() => add("guri")).toThrow("is an agent");
  expect(() => add("nobody")).toThrow("there is nobody called nobody");
  expect(guri.isIn("bea", "ana/emilia")).toBe(false);
});

test("who made a private channel, an admin in it or the only one left adds people to it, and nobody else", async () => {
  create();
  const names = ["leo", "max", "zoe"];
  for (const name of names) guri.saveAgent({ name, model: null, password: null });
  for (const name of ["ana", "bea", ...names]) guri.editPassword(name, "a password", "emilia");
  guri.create("secret", "ana");
  guri.create("secret/deep", "ana");
  const isPrivate = { private: true };
  guri.saveConfig(guri.config = { ...guri.config, channels: { ...guri.config.channels, secret: isPrivate, "secret/deep": isPrivate } });
  expect(peopleIn("secret", "ana")).toMatchObject({ ana: true, bea: false });
  expect(peopleIn("secret/deep", "ana")).toEqual({ ana: true }); // who is not in the one above cannot be added
  expect(() => add("leo", "secret/deep", "ana")).toThrow("#secret is private");
  expect(() => add("bea", "secret")).toThrow("is private"); // the owner is not in it
  add("bea", "secret", "ana");
  expect([guri.isIn("bea", "secret"), guri.isIn("bea", "secret/deep")]).toEqual([true, false]);
  expect(peopleIn("secret", "bea")).toEqual({ ana: true, bea: true });
  expect(() => add("leo", "secret", "bea")).toThrow("only who made it, or an admin who is in it");
  expect(() => guri.join("secret", "leo")).toThrow("is private");

  provider.answers = [[["call", { path: MEMBER, input: JSON.stringify({ channel: "secret", name: "leo" }) }]], "done"];
  await guri.call("PUT /channels/:channel/subscription", { channel: "secret", level: "all", agent: "guri" }, { person: "ana" });
  await say(guri, "@guri add leo", "secret", "ana");
  expect(lastRead()).toContain("only a person can add somebody");
  expect(guri.isIn("leo", "secret")).toBe(false);

  guri.people.give("bea", "admin", "emilia");
  add("leo", "secret", "bea");
  guri.people.give("bea", "member", "emilia");
  for (const name of ["ana", "bea"]) leave(name, "secret");
  expect(peopleIn("secret", "leo")).toMatchObject({ leo: true, max: false });
  add("max", "secret", "leo");
  expect(() => add("zoe", "secret", "leo")).toThrow("only who made it");

  leave("max", "secret");
  guri.people.give("max", "guest", "emilia");
  guri.addMember("secret", "max"); // a guest is not somebody who is left
  expect(() => leave("leo", "secret")).toThrow("the last one in #secret who is not a guest");
  add("zoe", "secret", "leo");
  leave("leo", "secret");
  expect(guri.isIn("leo", "secret")).toBe(false);
});

test("nobody is added inside a private channel that they are not in, nor who has no access anymore", () => {
  create();
  guri.create("secret", "emilia");
  guri.create("secret/open", "emilia");
  guri.saveConfig(guri.config = { ...guri.config, channels: { ...guri.config.channels, secret: { private: true } } });
  expect(() => add("ana", "secret/open")).toThrow("#secret is private");
  expect(guri.isIn("ana", "secret/open")).toBe(false);
  guri.editPassword("bea", "a password", "emilia");
  add("bea");
  guri.sessions.remove("bea", "emilia");
  expect(peopleIn("sales")).toEqual({ emilia: true, ana: false });
  expect(() => add("bea")).toThrow("there is nobody called bea");
});

test("the time of a chat with oneself is told", () => {
  create();
  const { id } = guri.dispatch({ channel: guri.channelId("emilia/emilia"), author: "emilia", content: { text: "The time that emilia waited for came.", system: true, end: { came: true } } });
  expect(guri.attention.reasonFor("emilia", guri.find("m.id = ?", id)[0])).toBe("time");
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

test("who leaves a channel is out of the ones inside it too, with one line, and is told of nothing more", () => {
  create();
  add("ana");
  guri.create("sales/north", "ana");
  expect(() => leave("bea")).toThrow("not in #sales");
  leave("ana");
  expect(guri.find("c.path = 'sales'").at(-1).content.text).toBe("ana left.");
  expect([peopleIn("sales", "ana"), peopleIn("sales/north", "ana")]).toEqual([undefined, undefined]);
  const { id } = guri.send("@ana look at this", { channel: "sales", author: "emilia" });
  expect(guri.attention.reasonFor("ana", guri.find("m.id = ?", id)[0])).toBeUndefined();
  expect(() => guri.call("GET /messages", { channel: "sales" }, { person: "ana" })).toThrow();
  expect(() => leave("emilia", "@ana")).toThrow("cannot be left");
});

test("a task that a person has from a channel stays theirs after they leave it", () => {
  create();
  add("ana");
  guri.chats.start("ana/emilia/contract", "emilia", "the contract is sent", { text: "send it", from: guri.channelId("sales"), to: "ana" });
  leave("ana");
  expect(seenBy(guri, "ana").rows.channel.find(({ path }) => path === "ana/emilia/contract").progress).toMatchObject({ agent: "ana", from: null });
});

test("only who added a person, or the owner, takes them out", () => {
  create();
  add("ana");
  add("bea", "sales", "ana");
  expect(() => leave("bea", "sales", "ana")).toThrow("only who added ana");
  leave("ana", "sales", "bea");
  expect([guri.isIn("bea", "sales"), guri.find("c.path = 'sales'").at(-1).content.text]).toEqual([false, "ana took bea out."]);
  add("bea", "sales", "ana");
  leave("emilia", "sales", "bea");
  expect(guri.isIn("bea", "sales")).toBe(false);
});

test("who is in a channel because of the one above leaves that one", () => {
  create();
  add("ana");
  guri.create("sales/north", "emilia");
  expect(() => leave("ana", "sales/north")).toThrow("because of #sales");
});

test("an agent takes a person out with the right of who asks", async () => {
  create();
  add("ana");
  provider.answers = [[["call", { path: LEAVE, input: JSON.stringify({ channel: "sales", name: "ana" }) }]], "done"];
  await say(guri, "take ana out of sales", "guri/emilia");
  expect([guri.isIn("ana", "sales"), guri.find("c.path = 'sales'").at(-1).content.text]).toEqual([false, "guri took ana out for emilia."]);
});

test("in a private channel an agent takes nobody out, and its last person stays", async () => {
  create();
  add("ana");
  guri.editPassword("ana", "a password", "emilia");
  guri.saveConfig(guri.config = { ...guri.config, channels: { ...guri.config.channels, sales: { private: true } } });
  provider.answers = [[["call", { path: LEAVE, input: JSON.stringify({ channel: "sales", name: "ana" }) }]], "done"];
  await say(guri, "@guri what is new?", "sales");
  expect(lastRead()).toContain("only a person can take somebody out");
  expect(guri.isIn("ana", "sales")).toBe(true);
  guri.sessions.remove("ana", "emilia");
  expect(() => leave("emilia")).toThrow("the last one in #sales");
  expect(guri.isIn("emilia", "sales")).toBe(true);
});

test("a person stays in the channel when the line that says that they left cannot be written", () => {
  create();
  add("ana");
  const { dispatch } = guri;
  guri.dispatch = () => { throw new Error("the disk is full"); };
  expect(() => leave("ana")).toThrow("the disk is full");
  guri.dispatch = dispatch;
  expect(guri.isIn("ana", "sales")).toBe(true);
});

test("everybody is in one list, with the same words for what each one gets", () => {
  const did = [];
  const everybody = [{ name: "guri", model: "one" }, { name: "mine", model: "two", account: "ready" }, { name: "emilia" }, { name: "ana" }, { name: "bea" }, { name: "leo" }];
  const [{ inside }] = memberOptions({ agents: { guri: "mentions", mine: "nothing" }, people: { emilia: true, ana: true, bea: false, leo: true }, takes: ["emilia", "leo"], usual: "mentions" }, everybody, {
    me: "emilia", called: (name) => name, choose: (...given) => did.push(["choose", ...given]), add: (name) => did.push(["add", name]), write: (name) => did.push(["write", name]), remove: (name) => did.push(["remove", name]),
  });
  expect(inside.map(({ title, key }) => `${title}: ${key}`)).toEqual(["@Guri: Only when named", "@Mine: Nothing", "@Emilia: Only what is for me", "@Ana: Is here", "@Bea: Is not here", "@Leo: Is here"]);
  expect([3, 5].map((i) => inside[i].inside.map(({ title }) => title))).toEqual([["Write to ana"], ["Write to leo", "Take out of the channel"]]);
  expect(inside[1].inside.map(({ title }) => title)).toEqual(["Only when named", "Nothing"]);
  for (const one of inside) one.inside[0].run();
  expect(did).toEqual([["choose", "all", "guri"], ["choose", "mentions", "mine"], ["choose", ""], ["write", "ana"], ["add", "bea"], ["write", "leo"]]);
});
