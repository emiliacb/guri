/** What is found with some words: the messages, and what each plugin finds. */
import { afterAll, expect, test } from "bun:test";
import { dayOf } from "../../src/operators.js";
import { excerptOf } from "../../src/search.js";
import { createSeeker } from "../../src/seek.js";
import { addChats, addPlugin, client, createGateway, until } from "../setup.js";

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
    "GET /notes/search": { function: "find", by: "member", params: ["q"], finds: "Notes", help: "notes" }, "GET /wrong/search": { function: "wrong", by: "member", params: ["q"], finds: "Wrong", help: "nothing" } });
  guri.readPaths();
  const { join } = await guri.call("POST /wiki/pages", { name: "museums", text: "near the river" }, { person: "emilia" });
  const found = await kinds("river near", "emilia");
  expect(Object.keys(found)).toEqual(["Pages", "Notes"]);
  expect(found.Pages).toMatchObject([{ channel: join, title: "Museums", where: "Wiki", text: "near the river" }]);
  expect(found.Notes).toEqual([{ channel: 1, title: "river near of emilia" }]);
});

test("operators narrow what is found, also with an @ before them, and never to what the person cannot read", async () => {
  guri.create("trips", "emilia");
  guri.create("trips/lisbon", "emilia");
  says("trips", "tickets at https://example.com");
  says("trips/lisbon", "hola from the agent", "guri");
  says("trips", "hola [image 0123456789abcdef.jpg]");
  says("ana/emilia", "hola ana", "ana");
  const titles = async (q, who = "emilia") => (await kinds(q, who)).Messages?.map(({ title }) => title);
  expect(await titles("@from:@guri hola")).toEqual(["hola from the agent"]);
  expect(await titles("in:#trips/lisbon")).toEqual(["hola from the agent"]);
  expect(await titles("in:#trips has:link")).toEqual(["tickets at https://example.com"]);
  expect((await kinds("in:trips has:image hola", "emilia")).Messages).toHaveLength(1);
  expect(await titles("in:#trips before:today")).toBeUndefined();
  expect((await titles("in:#trips on:today")).length).toBe(3);
  expect(await titles("in:#trips", "ana")).toBeUndefined();
  expect((await kinds("from:ana river", "emilia")).Pages).toBeUndefined();
});

test("is: has the chats in that state, an unknown value finds nothing, and an image is not shown by its name", async () => {
  addChats(guri, { "guri/emilia/tides": { agent: "guri", state: "working", step: "", result: "", since: Date.now() }, "guri/emilia/boats": { agent: "guri", state: "done", step: "", result: "done", since: Date.now() } });
  says("guri/emilia/tides", "the harbour");
  says("guri/emilia/boats", "the harbour again");
  const titles = async (q) => Object.values(await kinds(q, "emilia")).flat().map(({ title }) => title);
  expect(await titles("is:working")).toEqual(["#guri/emilia/tides".replace("#guri/emilia", "@guri")]);
  expect(await titles("is:done harbour")).toEqual(["the harbour again"]);
  expect((await titles("is:open harbour"))).toEqual(["the harbour"]);
  expect([await titles("has:foo harbour"), await titles("is:foo harbour"), await titles("before:tomorrow harbour")]).toEqual([[], [], []]);
  says("sales", "[image 0123456789abcdef.jpg]");
  expect((await titles("has:image from:emilia"))[0]).toBe("[image]");
});

test("has:file has what a plugin attached, only for who can read its conversation and until it is taken back", async () => {
  addPlugin(guri.dir, "drawer", "export const put = ({ name }, who) => who.call('attached/put', { name, about: '1 KB', does: 'save', path: 'GET /drawer/:id', data: {} }); export const drop = ({ id }, who) => who.call('attached/drop', { id, text: 'gone' }); export const read = () => ({});", {
    about: { title: "Drawer", help: "drawer", uses: ["attached/put", "attached/drop"] },
    "POST /drawer": { function: "put", by: "member", params: ["name"], help: "attach" }, "DELETE /drawer/:id": { function: "drop", by: "member", params: ["id"], help: "take back" }, "GET /drawer/:id": { function: "read", by: "member", params: ["id"], help: "read" } });
  guri.readPaths();
  guri.create("plans", "emilia");
  says("plans", "the budget is not here");
  const { id } = await guri.call("POST /drawer", { name: "budget.pdf" }, { person: "emilia", channel: guri.channelId("plans") });
  const found = async (q, who = "emilia") => (await kinds(q, who)).Messages?.map(({ message, title }) => [message, title]);
  for (const q of ["has:file", "HAS:FILE budget", "in:#plans has:file"]) expect(await found(q)).toEqual([[id, "budget.pdf"]]);
  expect([await found("has:file has:link"), await found("has:file", "ana"), await kinds("in:wiki has:file", "emilia")]).toEqual([undefined, undefined, {}]);
  await guri.call("DELETE /drawer/:id", { id }, { person: "emilia" });
  expect(await found("has:file")).toBeUndefined();
});

test("a day is the one where the person is, also across a change of the clock", () => {
  const hours = (value, zone) => (dayOf(value, zone, 1) - dayOf(value, zone)) / 3_600_000;
  expect([hours("2026-03-29", "Europe/Madrid"), hours("2026-10-25", "Europe/Madrid"), hours("2026-07-01", "Europe/Madrid")]).toEqual([23, 25, 24]);
  expect(new Date(dayOf("2026-01-10", "Europe/Madrid")).toISOString()).toBe("2026-01-09T23:00:00.000Z");
  expect(new Date(dayOf("2026-09-06", "America/Santiago")).toISOString()).toBe("2026-09-06T04:00:00.000Z"); // the clock skips that midnight
});

test("in:wiki takes who wrote, what it has and the day", async () => {
  await guri.call("POST /wiki/pages", { name: "maps", text: "see https://example.com/maps" }, { person: "emilia" });
  const pages = async (q) => (await kinds(q, "emilia")).Pages?.map(({ title }) => title) ?? [];
  expect([await pages("in:wiki from:@emilia has:link"), await pages("in:wiki from:ana")]).toEqual([["Maps"], []]);
  expect(await pages("in:wiki has:link on:today")).toEqual(["Maps"]);
  expect([await pages("in:wiki from:emilia before:today"), await pages("in:wiki after:today"), await pages("in:wiki is:open")]).toEqual([[], [], []]);
});

test("in:wiki finds a page by who changed it last, and by its pictures", async () => {
  await guri.call("POST /wiki/pages", { name: "plans", text: "a plan" }, { person: "emilia" });
  await client(guri).login("ana");
  guri.join("wiki", "ana");
  guri.join("wiki/plans", "ana");
  const [, from] = /^from: (\S+)/.exec(await guri.call("wiki/read", { channel: "wiki/plans" }, { person: "emilia" }));
  await guri.call("PATCH /wiki/pages", { channel: "wiki/plans", text: "[image plan.png]", from }, { person: "ana" });
  const pages = async (q) => (await kinds(q, "emilia")).Pages?.map(({ title }) => title) ?? [];
  expect(await pages("in:wiki from:@ana has:image")).toEqual(["Plans"]);
  expect(await pages("in:wiki from:emilia has:image")).toEqual(["Plans"]);
});

test("in:wiki has only pages, and without words all of them, the last opened first", async () => {
  for (const name of ["zoos", "bars"]) await guri.call("POST /wiki/pages", { name, text: "a quiet place" }, { person: "emilia" });
  const pages = async (q) => (await kinds(q, "emilia")).Pages?.map(({ title }) => title);
  const zoos = guri.channelId("wiki/zoos");
  await (await client(guri).login("emilia")).ask(`GET /wiki?channel=${zoos}`);
  expect((await pages("in:wiki"))[0]).toBe("Zoos");
  expect(await pages("in:wiki quiet zoos")).toEqual(["Zoos"]);
  expect(Object.keys(await kinds("in:wiki quiet", "emilia"))).toEqual(["Pages"]);
  expect(await kinds("in:wiki from:guri", "emilia")).toEqual({}); // guri wrote no page
});

test("an operator that is written becomes a piece, is completed from what is offered, and can be taken away", async () => {
  const asked = [];
  const made = [];
  const went = [];
  const views = [{ path: "GET /wiki", kind: "pages", channel: "wiki", in: "wiki", paths: { create: "POST /wiki/pages" } }];
  const app = { state: {}, goesTo() {}, me: () => ({ name: "emilia" }), can: () => true, places: () => [{ id: 1, name: "#river" }], agents: () => [{ name: "guri", model: "one" }, { name: "ana" }], views: () => views, work() {}, titleOf: () => "#river", placeName: () => "",
    call: async (path, input) => path === "GET /search" ? (asked.push(input.q), []) : (made.push([path, input]), { join: 7 }) };
  const call = app.call;
  const seeker = createSeeker({ app, go: (id) => went.push(id), redraw() {} });
  const titles = () => seeker.drawer().items.map(({ title }) => title);
  const chosen = () => seeker.drawer().items[seeker.drawer().chosen]?.title;
  const settled = () => until(() => !seeker.asked().asking);

  seeker.open("");
  seeker.type("@from:");
  expect([chosen(), titles()]).toEqual(["from:@Guri", ["Filters", "from:@Guri", "from:@Ana"]]);
  await seeker.finish();
  expect([seeker.asked().pieces, seeker.asked().text]).toEqual([[{ name: "from", value: "@Guri" }], ""]);
  seeker.type("has:");
  expect(titles()).toEqual(["Filters", "has:link", "has:image", "has:file"]);
  seeker.type("hola");
  await settled();
  expect([asked.at(-1), titles()]).toEqual(["from:@Guri hola", ["No results", "Create #hola"]]);

  seeker.open("");
  seeker.type("@from:@guri hola");
  await settled();
  expect([asked.at(-1), seeker.asked().pieces, seeker.asked().text]).toEqual(["from:@Guri hola", [{ name: "from", value: "@Guri" }], "hola"]);

  seeker.open("");
  seeker.type("has:foo hola");
  await settled();
  expect(titles()).toEqual(["No results", "Create #hola"]);
  seeker.open("");
  seeker.type("from:nobody");
  await settled();
  expect(titles()).toEqual(["No results"]);

  seeker.open("", { pieces: [{ name: "in", value: "wiki" }] });
  seeker.type("museums");
  await settled();
  expect([asked.at(-1), titles()]).toEqual(["in:wiki museums", ["No results", "Create museums"]]);
  app.call = async () => [{ title: "Pages", items: [{ channel: 3, title: "Old pages", where: "Wiki" }] }]; // the header is not the page Pages
  seeker.open("", { pieces: [{ name: "in", value: "wiki" }] });
  seeker.type("pages");
  await settled();
  expect(titles()).toEqual(["Pages", "Old pages", "Create pages"]);
  app.call = call;
  seeker.open("", { pieces: [{ name: "in", value: "wiki" }] });
  seeker.type("museums");
  await settled();
  seeker.drop();
  await settled();
  expect([asked.at(-1), seeker.asked().text, seeker.asked().pieces]).toEqual(["museums", "museums", []]);
  expect(titles()).toEqual(["No results", "Create #museums"]);

  seeker.open("", { pieces: [{ name: "in", value: "wiki" }] });
  seeker.type("museums");
  await settled();
  await seeker.finish();
  await until(() => went.length);
  expect([made, went]).toEqual([[["POST /wiki/pages", { name: "museums" }]], [7]]);
});

test("an Enter that waits for the answer does only what was seen, and what is chosen is never a title", async () => {
  const went = [];
  const answers = [];
  const visited = [];
  const places = [{ id: 1, name: "#river" }, { id: 2, name: "@guri" }];
  const app = { state: {}, goesTo() {}, me: () => ({ name: "emilia" }), can: () => true, places: () => places, agents: () => [{ name: "guri", model: "one" }], views: () => [], work() {}, titleOf: () => "#river", placeName: () => "#river", visit: async (place) => visited.push(place), call: () => new Promise((done) => answers.push(done)) };
  const seeker = createSeeker({ app, go: (id) => went.push(id), find: ({ id }) => went.push(`message ${id}`), redraw() {} });
  const titles = () => seeker.drawer().items.map(({ title }) => title);
  seeker.open("");
  seeker.type("r");
  seeker.type("the end");
  expect(titles()).toEqual(["Create #the end"]);
  const message = [{ title: "Messages", items: [{ channel: 1, message: 9, title: "it is the end", where: "ana" }] }];
  const enter = seeker.finish();
  answers.shift()([]);
  await until(() => answers.length);
  answers.shift()(message);
  await enter;
  expect([went, titles()]).toEqual([[], ["Messages", "it is the end", "Create #the end"]]);
  await seeker.finish();
  expect(went).toEqual(["message 9"]);

  seeker.open("");
  seeker.type("nothing");
  const creates = seeker.finish();
  answers.shift()([]);
  await creates;
  expect([visited, titles()]).toEqual([[], ["No results", "Create #nothing"]]);
  await seeker.finish();
  expect(visited).toEqual(["#nothing"]);

  seeker.open("");
  seeker.type("r");
  expect(titles()).toEqual(["Channels", "#river", "Agents", "@Guri", "Create #r"]);
  for (let i = 0; i < 2; i++) seeker.type("r", 1);
  answers.shift()(message);
  await until(() => titles().includes("Messages"));
  const { items, chosen } = seeker.drawer();
  expect([items[chosen].title, items.at(-2).help]).toEqual(["Create #r", "#river · ana"]);
  seeker.type("r", -1);
  seeker.type("ri");
  for (let i = 0; i < 2; i++) seeker.type("ri", 1);
  expect(seeker.drawer().items[seeker.drawer().chosen].title).toBe("it is the end");
  answers.shift()([]);
  await until(() => !titles().includes("Messages"));
  expect(seeker.drawer().items[seeker.drawer().chosen].title).toBe("#river");

  places.push({ id: 3, name: "@guri/river trip", progress: { state: "working" } });
  seeker.open("");
  seeker.type("river");
  expect(titles().slice(0, 4)).toEqual(["Channels", "#river", "Chats", "@Guri/river trip"]);
});

test("over the field there are at most seven names, the best one last, and what ended is there only when it is written", () => {
  const places = [..."abcdefgh"].map((name, i) => ({ id: i + 1, name: `#${name}` }));
  places.push({ id: 9, name: "@guri/old chat", progress: { state: "archived" } }, { id: 10, name: "@guri/old chat/notes" });
  const app = { state: { channel: 3 }, goesTo: () => 3, places: () => places, agents: () => [], views: () => [], me: () => ({ name: "emilia" }), can: () => true, work() {}, titleOf: () => "#c", placeName: () => "#c" };
  const seeker = createSeeker({ app, redraw() {} });
  const titles = () => seeker.drawer().items.map(({ title }) => title);
  seeker.open();
  expect([titles().length, titles().at(-1), seeker.drawer().chosen, titles().join().includes("old chat")]).toEqual([7, "#c", 6, false]);
  seeker.type("old");
  expect([titles().at(-1).includes("old chat"), seeker.drawer().chosen]).toEqual([true, titles().length - 1]);
});

test("what is shown around the words never starts or ends with half of an emoji", () => {
  for (const before of ["", "a"]) expect(excerptOf([], `${before}${"😀".repeat(100)}`).isWellFormed()).toBe(true);
  expect(excerptOf(["end"], `${"😀".repeat(100)}a end`).isWellFormed()).toBe(true);
});
