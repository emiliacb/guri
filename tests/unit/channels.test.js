import { expect, test } from "bun:test";
import { cpSync } from "node:fs";
import { newFolder } from "../folders.js";
import { ask, close, createGuri, lastRead, openGuri, provider, say, settle } from "../setup.js";

const names = (guri) => guri.statuses().map(({ name }) => name).filter((name) => name !== "working").join();
const row = (guri, path) => guri.channelRows().find((one) => one.path === path);

function createChannels() {
  const guri = createGuri();
  for (const path of ["a", "b", "c"]) guri.create(path, "emilia");
  return guri;
}

test("a channel has a status, a goal, a description and a deadline", async () => {
  const guri = createChannels();
  await ask(guri, "PUT /statuses/:name", { name: "doing" });
  await ask(guri, "PATCH /channels/:channel", { status: "doing" }, "a");
  await ask(guri, "PATCH /channels/:channel", { goal: "finish the sidebar" }, "a");
  await ask(guri, "PATCH /channels/:channel", { deadline: "2027-01-31 18:00" }, "a");
  expect(row(guri, "a")).toEqual({ id: guri.channelId("a"), path: "a", status: "doing", goal: "finish the sidebar", deadline: "2027-01-31 18:00" });

  expect(await ask(guri, "PATCH /channels/:channel", { status: "nothing" }, "a")).toContain("no status called nothing");
  expect(await ask(guri, "PATCH /channels/:channel", { deadline: "tomorrow" }, "a")).toContain("like 2027-01-31");
  await ask(guri, "PATCH /channels/:channel", { deadline: "" }, "a");
  expect(row(guri, "a").deadline).toBeUndefined();
});

test("a bot knows what its channel has, and can change it", async () => {
  const guri = createChannels();
  await ask(guri, "PATCH /channels/:channel", { goal: "FINISH" }, "a");
  provider.answers = [[["call", { path: "PATCH /channels/:channel", input: '{"channel":"b","goal":"START"}' }]], "done"];
  await say(guri, "@guri change b", "a");
  expect(lastRead()).toContain("FINISH");
  expect(row(guri, "b").goal).toBe("START");
});

test("the statuses have an order", async () => {
  const guri = createChannels();
  for (const input of [{ name: "todo" }, { name: "doing" }, { name: "done" }]) await ask(guri, "PUT /statuses/:name", input);
  guri.editStatus("done", { before: "todo" });
  expect(names(guri)).toBe("done,todo,doing");
  await ask(guri, "PUT /statuses/:name", { name: "doing", before: "todo" });
  guri.sql("UPDATE statuses SET pinned = 1 WHERE name = 'todo'"); // as somebody could before
  expect(guri.statuses().map(({ name }) => name)).toEqual(["working", "done", "doing", "todo"]);
});

test("deleting a status keeps its channels", async () => {
  const guri = createChannels();
  await ask(guri, "PUT /statuses/:name", { name: "todo" });
  guri.editChannel(guri.channelId("a"), { status: "todo" });
  await ask(guri, "DELETE /statuses/:name", { name: "todo" });
  expect(row(guri, "a")).toEqual({ id: guri.channelId("a"), path: "a" });
});

test("the channels can be moved", () => {
  const guri = createChannels();
  const order = () => guri.channelRows().map(({ path }) => path).filter((path) => path.length === 1).join("");
  guri.editChannel(guri.channelId("c"), { before: guri.channelId("a") });
  expect(order()).toBe("cab");
  guri.editChannel(guri.channelId("c"), { before: null });
  expect(order()).toBe("abc");
});

test("the last subchannel where somebody wrote goes first, until somebody orders the ones of that channel", async () => {
  const guri = createChannels();
  const id = (name) => guri.channelId(name);
  for (const path of ["a/one", "a/two", "a/three", "a/one/deep", "b/one", "b/two"]) guri.create(path, "emilia");
  const says = async (path) => { await Bun.sleep(2); guri.dispatch({ channel: id(path), author: "emilia", content: { text: "hello" } }); };
  const order = (above) => guri.channelsOf("emilia").map(({ path }) => path.split("/")).filter(([first, name, deep]) => first === above && name && !deep).map(([, name]) => name).join(" ");
  for (const path of ["a/one", "a/two", "a/three", "b/one", "b/two"]) await says(path);
  expect(order("a")).toBe("three two one");
  await says("a/one/deep");
  expect(order("a")).toBe("one three two");

  guri.editChannel(id("a/two"), { before: id("a/three") }, "emilia");
  expect(order("a")).toBe("one two three");
  await says("a/three");
  guri.create("a/new", "emilia");
  await says("a/new");
  expect([order("a"), order("b")]).toEqual(["one two three new", "two one"]);

  ["a/one", "a/three", "a/two", "b/two", "b/one"].forEach((path, i) => guri.sql("UPDATE channels SET position = ? WHERE path = ?", 7 + i, path)); // all of them at once, as in older data
  guri.sql("UPDATE channels SET position = NULL WHERE path = 'a/new'");
  await says("b/one");
  expect([order("a"), order("b")]).toEqual(["new three one two", "two one"]);
});

test("the agents have a status too, the same ones as the channels", async () => {
  const guri = createChannels();
  await ask(guri, "PUT /statuses/:name", { name: "doing" });
  expect(await ask(guri, "PATCH /channels/:channel", { status: "doing" }, "guri/emilia")).toContain("status: doing");
  expect(guri.agent("guri").status).toBe("doing");
  const [mine, hers] = ["emilia", "ana"].map((name) => guri.channelsOf(name).find(({ path }) => path === `guri/${name}`) ?? guri.enter("@guri", name));
  expect(mine.status).toBe("doing");
  expect(guri.channelsOf("ana").find(({ id }) => id === hers).status).toBe("doing");
  await ask(guri, "DELETE /statuses/:name", { name: "doing" });
  expect(guri.agent("guri").status).toBeUndefined();
});

test("the last private conversation goes first, and by hand until the next message", async () => {
  const guri = createChannels();
  for (const name of ["helper", "writer"]) guri.saveAgent({ name, model: "mine", password: null });
  const id = (name) => guri.channelId(`${name}/emilia`);
  const says = async (path) => { await Bun.sleep(2); guri.dispatch({ channel: guri.channelId(path), author: "emilia", content: { text: "hello" } }); };
  const moves = async (name, before) => { await Bun.sleep(2); guri.editChannel(id(name), { before: before && id(before) }, "emilia"); };
  const order = () => guri.channelsOf("emilia").filter(({ path }) => /^[a-z]+\/emilia$/.test(path)).map(({ path }) => path.split("/")[0]).join(" ");
  for (const name of ["guri", "ana", "helper", "writer"]) await says(`${name}/emilia`);
  expect(order()).toBe("writer helper ana guri");
  await says("guri/emilia/trip");
  expect(order()).toBe("guri writer helper ana");

  await moves("ana", "writer");
  expect(order()).toBe("guri ana writer helper");
  guri.create("music", "emilia");
  guri.editChannel(guri.channelId("music"), { before: null }, "emilia");
  expect(order()).toBe("guri ana writer helper");
  await says("helper/emilia");
  expect(order()).toBe("helper guri writer ana");
});

test("the order of the private conversations is of each person", async () => {
  const guri = createChannels();
  const id = guri.channelId("ana/emilia");
  guri.enter("@guri", "ana");
  const talks = (person) => guri.channelsOf(person).map(({ path }) => path).filter((path) => path.includes("/"));
  const before = talks("emilia");
  guri.editChannel(id, { before: null }, "ana");
  expect(talks("ana")).toEqual(["guri/ana", "ana/emilia"]);
  expect(talks("emilia")).toEqual(before);
});

test("renaming a channel takes its messages, what is inside and its settings", async () => {
  const guri = createChannels();
  for (const path of ["a_b", "a_b/in", "a_b/in/deep", "axb", "axb/in"]) guri.create(path, "emilia");
  guri.config.channels["a_b/in"] = { private: true };
  guri.saveConfig(guri.config);
  const id = guri.channelId("a_b/in");
  await say(guri, "remember", "a_b/in");
  await ask(guri, "PATCH /channels/:channel", { name: "trip" }, "a_b");

  expect(guri.channels().filter((path) => /^(a_b|axb|trip)/.test(path))).toEqual(["axb", "axb/in", "trip", "trip/in", "trip/in/deep"]);
  expect(guri.channelPath(id)).toBe("trip/in");
  expect(guri.find("c.id = ?", id).map(({ content }) => content.text)).toContain("remember");
  expect(guri.isPrivate("trip/in")).toBe(true);
  expect(() => guri.join("trip/in", "ana")).toThrow("#trip/in is private");
  expect(guri.find("m.content ->> '$.child' = ?", id)[0].path).toBe("trip");
});

test("a private channel only says its name, and not what is inside or who has it", async () => {
  const guri = createChannels();
  guri.create("a/plan", "emilia");
  guri.create("b/plan", "emilia");
  guri.config.channels = { ...guri.config.channels, a: { private: true, bots: ["guri"] }, gone: { private: true } };
  guri.editChannel(guri.channelId("a"), { goal: "SECRET" });
  const said = (target, enter = guri.enter) => { try { enter.call(guri, target, "ana"); } catch ({ message, status }) { return [status, message]; } };
  const how = "is private. Only the owner of guri can open it to others, in config.json";
  for (const target of ["a", "#a", "a/plan", "#a/nothing"]) for (const enter of [guri.enter, guri.join]) expect(said(target, enter)).toEqual([403, `#a ${how}`]);
  for (const path of ["a", "a/plan"]) expect(said(guri.channelId(path))).toEqual([403, `that channel ${how}`]);
  expect(said("gone")).toEqual([404, "there is no channel #gone"]);
  expect(said("b/plan")[1]).toStartWith("you are not in #b/plan");
  expect(guri.channelsOf("ana").filter(({ path }) => guri.isIn("ana", path)).map(({ path }) => path)).not.toContain("a");
  guri.addMember("a", "ana");
  expect(guri.enter("a/plan", "ana")).toBe(guri.channelId("a/plan"));
});

test("some names cannot be changed, or used", () => {
  const guri = createChannels();
  const rename = (path, name) => () => guri.rename(guri.channelId(path), name);
  expect(rename("guri/emilia", "other")).toThrow("cannot have another name");
  for (const name of ["x/y", "With Spaces", ""]) expect(rename("a", name)).toThrow("lowercase");
  for (const name of ["b", "ana"]) expect(rename("a", name)).toThrow("already");
  expect(guri.channels()).toContain("a");
});

test("a private channel stays private if the gateway dies while it gets another name", () => {
  const guri = createChannels();
  guri.create("a/pay", "emilia");
  guri.join("a", "ana");
  guri.saveConfig(guri.config = { ...guri.config, channels: { ...guri.config.channels, "a/pay": { private: true } } });
  const { moveChannel, dir } = guri;
  const left = [];
  const die = () => {
    left.push(newFolder());
    cpSync(dir, left.at(-1), { recursive: true, filter: (path) => !path.includes("lock.db") });
  };
  guri.moveChannel = (...names) => {
    die();
    moveChannel(...names);
  };
  const { change } = guri;
  guri.change = (...changes) => {
    change.apply(guri, changes);
    die();
  };
  guri.rename(guri.channelId("a/pay"), "salaries", "emilia");
  expect(Object.keys(guri.config.channels)).toEqual(["a/salaries"]);

  expect(left.map((folder) => {
    const again = openGuri(folder);
    const [path] = again.channels().filter((one) => one.startsWith("a/"));
    const isOpen = again.isIn("ana", path);
    close(again);
    return [path, isOpen];
  })).toEqual([["a/pay", false], ["a/salaries", false]]);
});

test("what was left in the settings under a name does not win over the channel that takes it", () => {
  const guri = createChannels();
  guri.create("a/pay", "emilia");
  guri.join("a", "ana");
  guri.saveConfig(guri.config = { ...guri.config, channels: { "a/pay": { private: true }, "a/pay/may": { bots: [] }, "a/salaries": { private: false }, "a/salaries/may": { bots: ["guri"] } } });
  guri.rename(guri.channelId("a/pay"), "salaries", "emilia");
  expect(guri.config.channels).toEqual({ "a/salaries": { private: true }, "a/salaries/may": { bots: [] } });
  expect(guri.isIn("ana", "a/salaries")).toBe(false);
});

test("a channel that takes a name that was already private is private, with the rest of its settings", () => {
  const guri = createChannels();
  guri.join("a", "ana");
  guri.saveConfig(guri.config = { ...guri.config, channels: { a: { bots: [] }, pay: { private: true, bots: ["guri"] }, "pay/may": { private: true } } });
  guri.rename(guri.channelId("a"), "pay", "emilia");
  expect(guri.config.channels).toEqual({ pay: { private: true, bots: [] }, "pay/may": { private: true } });
  expect(guri.isPrivate("pay")).toBe(true);
});

test("a new channel does not get the settings that another one left under its name", async () => {
  const guri = createChannels();
  const left = { "a/pay": { private: false, bots: ["guri"] }, "a/pay/may": { private: false }, d: { private: false, bots: ["guri"] }, e: { private: true, bots: ["guri"] }, "guri/emilia/trip": { private: false }, b: { private: true } };
  const leave = () => guri.saveConfig(guri.config = { ...guri.config, defaults: { ...guri.config.defaults, private: true, bots: [] }, channels: left });
  leave();
  guri.create("a/pay", "emilia");
  guri.chats.make({ channel: "d" }, { bot: "guri", starter: "emilia" });
  guri.create("e", "emilia");
  guri.create("@guri/trip", "emilia", undefined, "the hotel is booked");
  expect(guri.config.channels).toEqual({ e: { private: true }, b: { private: true } }); // the one of a channel that is there stays, and none is opened
  expect([guri.isPrivate("d"), guri.botsIn("d")]).toEqual([true, []]);
  await settle(guri);
});

test("a bot can rename the channel where it answers, and the answer goes there", async () => {
  const guri = createGuri();
  const id = guri.channelId("guri/emilia/hello");
  provider.answers = [[["call", { path: "PATCH /channels/:channel", input: '{"name":"testing"}' }]], "done"];
  guri.send("another name for this", { channel: id, author: "emilia" });
  await settle(guri);
  expect(guri.channels().filter((path) => path.startsWith("guri/emilia/"))).toEqual(["guri/emilia/testing"]);
  expect(guri.find("c.id = ?", id).at(-1)).toMatchObject({ path: "guri/emilia/testing", content: { text: "done" } });
  expect(lastRead()).toContain("in guri/emilia/hello,"); // what it had read cannot change in the middle of a turn
});
