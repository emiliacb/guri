/** What is found with some words: the messages, and what each plugin finds. */
import { afterAll, expect, test } from "bun:test";
import { createSeeker } from "../../src/seek.js";
import { addPlugin, client, createGateway, until } from "../setup.js";

const guri = createGateway();
afterAll(() => guri.close());

const kinds = async (q, who) => Object.fromEntries((await (await client(guri).login(who)).ask(`GET /search?q=${encodeURIComponent(q)}`)).map(({ title, items }) => [title, items]));
const says = (path, text, author = "emilia") => guri.dispatch({ channel: guri.channelId(path), author, content: { text } });

test("the messages have the words in any order and with any accent, the last one first, and only the ones that the person can read", async () => {
  guri.create("sales", "emilia");
  guri.join("sales", "ana");
  says("sales", "La **canción** of the river");
  says("ana/emilia", "a river, and its cancion", "ana");
  says("guri/emilia", "the cancion of the river is a secret");
  says("sales", "a river without music");
  const [mine, hers] = [await kinds("RIVER cancion", "emilia"), await kinds("RIVER cancion", "ana")];
  expect(mine.Messages.map(({ title }) => title)).toEqual(["the cancion of the river is a secret", "a river, and its cancion", "La canción of the river"]);
  expect(hers.Messages).toMatchObject([{ title: "a river, and its cancion", where: "ana" }, { channel: guri.channelId("sales"), title: "La canción of the river", where: "emilia" }]);
  expect([await kinds(" ", "emilia"), await kinds("nowhere", "emilia")]).toEqual([{}, {}]);
});

test("a plugin adds its own kind, one that fails takes nothing away, and a page is not found twice", async () => {
  addPlugin(guri.dir, "notes", "export const find = ({ q }, { person }) => [{ channel: 1, title: `${q} of ${person}` }]; export const wrong = () => { throw new Error('not now'); };", {
    "GET /notes/search": { function: "find", by: "person", params: ["q"], finds: "Notes", help: "notes" }, "GET /wrong/search": { function: "wrong", by: "person", params: ["q"], finds: "Wrong", help: "nothing" } });
  guri.readPaths();
  const { join } = await guri.call("POST /wiki/pages", { name: "museums", text: "near the river" }, { person: "emilia" });
  const found = await kinds("river near", "emilia");
  expect(Object.keys(found)).toEqual(["Pages", "Notes"]);
  expect(found.Pages).toMatchObject([{ channel: join, title: "Museums", where: "Wiki", text: "near the river" }]);
  expect(found.Notes).toEqual([{ channel: 1, title: "river near of emilia" }]);
});

test("what is chosen is the first one also when it comes late, and Enter waits for it", async () => {
  const went = [];
  const answers = [];
  const places = [{ id: 1, name: "#river" }, { id: 2, name: "@guri" }];
  const app = { state: {}, places: () => places, agents: () => [{ name: "guri", model: "one" }], views: () => [], work() {}, titleOf: () => "#river", placeName: () => "", call: () => new Promise((done) => answers.push(done)) };
  const seeker = createSeeker({ app, go: (id) => went.push(id), find: ({ id }) => went.push(`message ${id}`), redraw() {} });
  const titles = () => seeker.drawer().items.map(({ title }) => title);
  seeker.open("");
  seeker.type("r");
  seeker.type("the end");
  expect(titles()).toEqual(["Create #the end"]);
  const enter = seeker.finish();
  answers.shift()([]);
  await until(() => answers.length);
  answers.shift()([{ title: "Messages", items: [{ channel: 1, message: 9, title: "it is the end", where: "ana" }] }]);
  await enter;
  expect(went).toEqual(["message 9"]);

  seeker.open("");
  seeker.type("r");
  expect(titles()).toEqual(["Channels", "#river", "Agents", "@guri", "Create #r"]);
  for (let i = 0; i < 2; i++) seeker.type("r", 1);
  answers.shift()([{ title: "Messages", items: [{ channel: 1, message: 9, title: "it is the end", where: "ana" }] }]);
  await until(() => titles().includes("Messages"));
  const { items, chosen } = seeker.drawer();
  expect([items[chosen].title, items.at(-2).help]).toEqual(["Create #r", "#river · ana"]);
});
