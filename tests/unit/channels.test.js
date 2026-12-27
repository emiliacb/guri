import { expect, test } from "bun:test";
import { ask, createGuri, lastRead, provider, say, settle } from "../setup.js";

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

test("the statuses have an order, a key and a pin", async () => {
  const guri = createChannels();
  for (const input of [{ name: "todo" }, { name: "doing", key: "d" }, { name: "done", collapsed: true }]) await ask(guri, "PUT /statuses/:name", input);
  guri.editStatus("done", { before: "todo" });
  expect(names(guri)).toBe("done,todo,doing");
  await ask(guri, "PUT /statuses/:name", { name: "doing", pinned: true });
  expect(names(guri)).toBe("doing,done,todo");
  await ask(guri, "PUT /statuses/:name", { name: "todo", key: "d" });
  expect(guri.statuses().map(({ key }) => key)).toEqual([null, null, null, "d"]);
  await ask(guri, "PUT /statuses/:name", { name: "doing", key: null, pinned: null });
  await ask(guri, "PUT /statuses/:name", { name: "todo", collapsed: true });
  expect(guri.statuses().map(({ name, key, pinned }) => [name, key, pinned])).toEqual([["working", null, 1], ["done", null, 0], ["todo", "d", 0], ["doing", null, 0]]);
  await ask(guri, "PUT /statuses/:name", { name: "todo", key: null });
  expect(guri.statuses().every(({ key }) => key === null)).toBe(true);
  expect(() => guri.editStatus("todo", { key: "m" })).toThrow("moves the rows");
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

test("the last private conversation goes first, by hand until the next message, and the pinned ones are over them", async () => {
  const guri = createChannels();
  for (const name of ["helper", "writer"]) guri.saveAgent({ name, model: "mine", password: null });
  const id = (name) => guri.channelId(`${name}/emilia`);
  const says = async (path) => { await Bun.sleep(2); guri.dispatch({ channel: guri.channelId(path), author: "emilia", content: { text: "hello" } }); };
  const edits = async (name, changes) => { await Bun.sleep(2); return ask(guri, "PATCH /channels/:channel", { channel: String(id(name)), ...changes }); };
  const moves = async (name, before) => { await Bun.sleep(2); guri.editChannel(id(name), { before: before && id(before) }, "emilia"); };
  const order = () => guri.channelsOf("emilia").filter(({ path }) => /^[a-z]+\/emilia$/.test(path)).map(({ path, pinned }) => path.split("/")[0] + (pinned ? "!" : "")).join(" ");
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

  await edits("ana", { pinned: true });
  await edits("writer", { pinned: true });
  await says("guri/emilia");
  expect(order()).toBe("writer! ana! guri helper");
  await moves("writer", null);
  expect(order()).toBe("ana! writer! guri helper");
  expect(guri.agent("ana").status).toBeUndefined();
  await edits("ana", { pinned: false });
  expect(order()).toBe("writer! guri helper ana");
  expect(await ask(guri, "PATCH /channels/:channel", { pinned: true }, "music")).toContain("only the conversation");
});

test("the pin and the order of a private conversation are of each person, and only true pins it", async () => {
  const guri = createChannels();
  const id = guri.channelId("ana/emilia");
  const pins = (person) => guri.channelsOf(person).filter(({ pinned }) => pinned).map(({ path }) => path);
  const sets = (pinned) => ask(guri, "PATCH /channels/:channel", { channel: String(id), pinned });
  await sets(true);
  expect([pins("emilia"), pins("ana")]).toEqual([["ana/emilia"], []]);
  guri.enter("@guri", "ana");
  guri.editChannel(id, { before: null }, "ana");
  expect(guri.channelsOf("ana").map(({ path }) => path).filter((path) => path.includes("/"))).toEqual(["guri/ana", "ana/emilia"]);
  expect(pins("emilia")).toEqual(["ana/emilia"]);
  await sets("false");
  expect(pins("emilia")).toEqual([]);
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
