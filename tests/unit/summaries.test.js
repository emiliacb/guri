/** The summaries of the board, with a model that is not real. */
import { afterEach, expect, setSystemTime, spyOn, test } from "bun:test";
import { newKey } from "../../src/sealed.js";
import { addPlugin, client, close, createData, createGateway, provider, settle, until } from "../setup.js";

const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const call = (path, input) => [["call", { path, input: JSON.stringify(input) }]];
const long = (text) => `${text} ${"x".repeat(100)}`; // a result that needs a summary
const done = (text) => [call("chat/done", { result: long(text) }), "ok"];
const said = (text, stop = "end_turn") => ({ content: [{ type: "thinking", thinking: "" }, { type: "text", text }], stop });
let guri;
let asked; // what the model that writes them got
let answer;

async function start({ key } = {}) {
  const dir = createData();
  asked = [];
  answer = () => said("a summary");
  globalThis.summaryForTests = (request) => { asked.push(request); return answer(request, asked.length); };
  addPlugin(dir, "claude", "export const answer = (request, who) => request.model === 'sonnet' ? globalThis.answerForTests(request, who) : globalThis.summaryForTests(request);", {
    "provider/claude/ask": { function: "answer", help: "for the tests", models: ["sonnet"] },
    "provider/small/ask": { function: "answer", help: "for the tests", models: ["haiku", "tiny"], ...(key && { key }) },
    "provider/own/ask": { function: "answer", help: "for the tests", models: ["own"] }, "provider/own/account": { function: "answer", help: "for the tests", params: ["text"] },
  });
  guri = createGateway(dir);
  return client(guri).login("emilia");
}
afterEach(() => {
  setSystemTime();
  guri.close();
});

async function add(name, answers, person = "emilia") {
  provider.at[`guri/${person}/${name}`] = answers;
  guri.create(`@guri/${name}`, person, person, `${name} is right`);
  await settle(guri);
}
const write = async (name, text, answers) => {
  provider.at[`guri/emilia/${name}`] = answers;
  guri.send(text, { channel: `@guri/${name}`, author: "emilia" });
  await settle(guri);
};
const cards = async (who) => (await who.ask("GET /board")).columns.flatMap((column) => column.cards);
const noteOf = async (who, name) => (await cards(who)).find(({ title }) => title === name).note;
const says = async (who, name, note) => { let now; await until(async () => (now = await noteOf(who, name)) === note, () => `${note}, and not ${now}`); };
const dataOf = ({ messages }) => JSON.parse(messages[0].content);

test("a card says what the model wrote, which only gets the last message, as data and without tools", async () => {
  const emilia = await start();
  const wait = Promise.withResolvers();
  answer = () => wait.promise;
  await add("trip", done("The hotel is booked"));
  expect(await noteOf(emilia, "trip")).toBe(long("The hotel is booked")); // the board does not wait
  await until(() => asked.length);
  expect(asked).toHaveLength(1);
  expect(asked[0]).toMatchObject({ model: "haiku", tools: [], effort: "low" });
  expect(asked[0].messages).toHaveLength(1);
  expect(dataOf(asked[0])).toEqual({ goal: "trip is right", message: { from: "guri", text: "ok" } });
  wait.resolve(said(" It booked\nthe hotel "));
  await says(emilia, "trip", "It booked the hotel");
});

test("a summary of a message that was deleted while it was written is not saved", async () => {
  const emilia = await start();
  await add("trip", done("hotel"));
  const wait = Promise.withResolvers();
  answer = () => wait.promise;
  const later = Promise.withResolvers();
  await write("trip", "about the hotel", done("breakfast"));
  provider.at["guri/emilia/trip"] = [later.promise];
  const { id } = guri.send("the SECRET", { channel: "@guri/trip", author: "emilia" });
  asked = [];
  await cards(emilia);
  const failed = spyOn(console, "error").mockImplementation(() => {});
  guri.call("DELETE /messages/:id", { id }, { person: "emilia" });
  wait.resolve(said("about the SECRET"));
  await until(() => failed.mock.calls.some(([text]) => text.includes("that message was deleted")));
  failed.mockRestore();
  expect(JSON.stringify(guri.sql("SELECT json(content) AS content FROM messages"))).not.toContain("SECRET");
  later.resolve("ok");
  await settle(guri);
});

test("it is written again only when there is something new, and never twice at once", async () => {
  const emilia = await start();
  answer = (_, count) => Bun.sleep(30).then(() => said(`summary ${count}`));
  await add("trip", done("hotel"));
  await Promise.all([cards(emilia), cards(emilia), cards(emilia)]);
  await says(emilia, "trip", "summary 1");
  await cards(emilia);
  expect(asked).toHaveLength(1);

  await write("trip", "the blue one", done("breakfast"));
  expect(await noteOf(emilia, "trip")).toBe("summary 1"); // until the next one is there
  await says(emilia, "trip", "summary 2");
  await cards(emilia);
  expect(asked).toHaveLength(2);
  expect(guri.logOf("messages", guri.chats.openingOf(guri.channelId("guri/emilia/trip")).id)).toEqual([]);
});

test("only another last message or an edit of it asks again: not its goal, its state nor another start", async () => {
  let emilia = await start();
  await add("trip", done("hotel"));
  await cards(emilia);
  await says(emilia, "trip", "a summary");
  const id = guri.channelId("guri/emilia/trip");
  const looks = async (times) => {
    for (let again = 0; again < 3; again++) { await cards(emilia); await Bun.sleep(20); }
    expect(asked).toHaveLength(times);
  };
  await emilia.ask(`PATCH /channels/${id}`, { goal: "another goal" });
  await looks(1);
  await emilia.ask(`PATCH /channels/${id}`, { status: "in progress" });
  await emilia.ask(`PATCH /channels/${id}`, { status: "done" });
  await settle(guri);
  await looks(1);

  const last = guri.find("c.id = ? AND m.content ->> '$.text' = 'ok'", id).at(-1);
  guri.alter(last.id, { text: "the hotel and the train" });
  await looks(2);
  expect(dataOf(asked[1])).toEqual({ goal: "another goal", message: { from: "guri", text: "the hotel and the train" } });

  const { dir } = guri;
  guri.close();
  close(guri);
  guri = createGateway(dir);
  emilia = await client(guri).login("emilia");
  await looks(2);
});

test("when a wait ends, what guri writes to the agent is not the last message", async () => {
  const emilia = await start();
  const time = Math.ceil(Date.now() / 60_000) * 60_000 + 3_600_000;
  await add("trip", [call("chat/wait", { until: new Date(time).toISOString().slice(0, 16) }), "I look again in an hour"]);
  await cards(emilia);
  expect(asked).toEqual([]);

  const thinking = Promise.withResolvers();
  provider.at["guri/emilia/trip"] = [thinking.promise];
  setSystemTime(new Date(time));
  guri.pump();
  const texts = () => guri.find("m.channel = ?", guri.channelId("guri/emilia/trip")).map(({ content }) => content.text);
  await until(() => texts().at(-1)?.startsWith("The time that this chat waited for came"));
  await cards(emilia);
  await says(emilia, "trip", "a summary");
  await cards(emilia);
  expect(asked.map((request) => dataOf(request).message)).toEqual([{ from: "guri", text: "I look again in an hour" }]);
  thinking.resolve("ok");
  await settle(guri);
});

test("a few at a time, and the screens ask for the board again when one is there", async () => {
  const emilia = await start();
  await emilia.listen();
  let now = 0;
  let most = 0;
  answer = async () => {
    most = Math.max(most, ++now);
    await Bun.sleep(20);
    now--;
    return said("ready");
  };
  const names = ["one", "two", "three", "four", "five", "six", "seven"];
  for (const name of names) await add(name, done(name));
  const refreshes = () => emilia.of("refresh").filter(({ path }) => path === "GET /board").length;
  const before = refreshes();
  await cards(emilia);
  await until(() => refreshes() > before);
  await until(async () => (await cards(emilia)).every(({ note }) => note === "ready"));
  expect(asked).toHaveLength(names.length);
  expect(most).toBe(3);
  emilia.stop();
});

test("when the model cannot, the card stays as it was and it is not asked again and again", async () => {
  const emilia = await start();
  const errors = spyOn(console, "error").mockImplementation(() => {});
  await add("trip", done("hotel"));
  for (const [i, wrong] of [() => { throw new Error("no credit"); }, () => said("half of", "max_tokens"), () => said("", "end_turn"), () => said("no", "refusal")].entries()) {
    answer = wrong;
    await write("trip", `and ${i}?`, done(`hotel ${i}`));
    await cards(emilia);
    await until(() => errors.mock.calls.filter(([text]) => text.startsWith("the summary of a chat: ")).length === i + 1);
    for (let again = 0; again < 3; again++) expect(await noteOf(emilia, "trip")).toBe(long(`hotel ${i}`));
    expect(asked).toHaveLength(i + 1);
  }
  errors.mockRestore();
});

test("without the key nothing is asked", async () => {
  const emilia = await start({ key: { name: "small-key", title: "a key", url: "https://example.com", env: "NO_KEY_FOR_TESTS" } });
  await add("trip", done("hotel"));
  expect(await noteOf(emilia, "trip")).toBe(long("hotel"));
  await Bun.sleep(30);
  expect(asked).toEqual([]);
});

test("a chat that asks shows its question, and not a summary of before", async () => {
  const emilia = await start();
  await add("trip", done("The hotel is booked"));
  await says(emilia, "trip", "a summary");
  await write("trip", "and the flight?", [call("chat/ask", { questions: [{ text: "Which day?" }] }), "ok"]);
  for (let again = 0; again < 3; again++) expect(await noteOf(emilia, "trip")).toBe("Which day?");
  expect(asked).toHaveLength(1);
});

test("one without anything said, or with a short result, needs no model", async () => {
  const emilia = await start();
  await add("logo", [call("chat/done", { result: "logo.svg" }), "ok"]);
  expect(await noteOf(emilia, "logo")).toBe("logo.svg");
  expect(asked).toEqual([]);

  await add("page", [call("chat/done", { result: "a long result ".repeat(20) }), "ok"]);
  await says(emilia, "page", "a summary");

  provider.at["guri/emilia/slow"] = [new Promise(() => {})];
  guri.create("@guri/slow", "emilia", "emilia", "it ends");
  await until(async () => await noteOf(emilia, "slow") === "Thinking");
  expect(asked).toHaveLength(1);
});

test("nobody gets a summary of what they cannot read, and the model neither", async () => {
  const emilia = await start();
  const ana = await client(guri).login("ana");
  answer = ({ messages }) => said(`about ${messages[0].content.includes("blue house") ? "the blue house" : "the red car"}`);
  await add("house", [[["call", { path: "GET /channels", input: "{}" }]], done("house")[0], "I saw the blue house"]);
  await add("car", [done("car")[0], "I saw the red car"], "ana");
  await says(emilia, "house", "about the blue house");
  await says(ana, "car", "about the red car");
  expect((await cards(emilia)).map(({ title }) => title)).toEqual(["house"]);
  expect((await cards(ana)).map(({ title }) => title)).toEqual(["car"]);
  expect(asked).toHaveLength(2);

  const readable = async (who, name) => (await who.ask("GET /messages")).filter(({ channel }) => channel === guri.channelId(name)).map(({ content }) => content.text);
  for (const [who, name, i] of [[emilia, "guri/emilia/house", 0], [ana, "guri/ana/car", 1]]) {
    expect(await readable(who, name)).toContain(dataOf(asked[i]).message.text);
  }
  // What only one of the people of a channel is told of is in no summary.
  guri.dispatch({ channel: guri.channelId("guri/emilia/house"), author: "guri", content: { text: "opened a secret", child: guri.channelId("guri/ana/car") } });
  await cards(emilia);
  await Bun.sleep(30);
  expect(JSON.stringify(asked)).not.toContain("secret");
});

test("a plugin cannot ask a model that spends the account of a person", () => start().then(() => {
  const ask = () => guri.call("model/ask", { model: "own", system: "", messages: [], tools: [], effort: "low", maxTokens: 10, seconds: 1 }, { plugin: "board", person: "emilia" });
  return expect(ask()).rejects.toMatchObject({ status: 403 });
}));

test("the owner chooses the model, or none, and it says that it spends", async () => {
  const emilia = await start();
  const ana = await client(guri).login("ana");
  const option = async () => (await emilia.ask("GET /settings")).sections.find(({ name }) => name === "plugins/board").groups.flatMap(({ options }) => options).find(({ name }) => name === "board.summaries");
  expect(await option()).toMatchObject({ type: "choice", value: "haiku", help: expect.stringContaining("spends your key"), change: { path: "PATCH /board/settings", field: "summaries" } });
  expect((await option()).choices.map(({ value }) => value).toSorted()).toEqual(["haiku", "off", "sonnet", "tiny"]); // not the one that spends the account of a person
  expect(await ana.status("PATCH /board/settings", { summaries: "off" })).toBe(403);
  for (const wrong of ["own", "nothing"]) expect(await emilia.status("PATCH /board/settings", { summaries: wrong })).toBe(400);

  await emilia.ask("PATCH /board/settings", { summaries: "off" });
  expect((await option()).value).toBe("off");
  await add("trip", done("hotel"));
  expect(await noteOf(emilia, "trip")).toBe(long("hotel"));
  await Bun.sleep(30);
  expect(asked).toEqual([]);

  await emilia.ask("PATCH /board/settings", { summaries: "tiny" });
  await says(emilia, "trip", "a summary");
  expect(asked.map(({ model }) => model)).toEqual(["tiny"]);
  await emilia.ask("PATCH /board/settings", { summaries: "off" });
  expect(await noteOf(emilia, "trip")).toBe(long("hotel"));
});

test("the last image or link of the agent is in the card, and not the ones of the person", async () => {
  const emilia = await start();
  const { text: mark } = await emilia.ask("POST /images", { data: PIXEL });
  const [name] = mark.match(/[0-9a-f]{16}\.\w+/);
  await add("page", ["It is in https://example.com/page. Do you like it?"]);
  const card = async () => (await cards(emilia))[0];
  expect(await card()).toMatchObject({ link: "example.com/page" });
  expect(await card()).not.toHaveProperty("image");
  await write("page", `like this? ${mark}`, ["Yes. And now?"]);
  expect(await card()).toMatchObject({ link: "example.com/page" });
  await write("page", "show me", [`Look: ${mark}`]);
  expect(await card()).toMatchObject({ image: { name, size: [1, 1] } });
  expect(await card()).not.toHaveProperty("link");
});

test("the sentence of another plugin is not on a card, and one that is saved without a plugin is still good", async () => {
  const emilia = await start();
  await add("trip", done("hotel"));
  await cards(emilia);
  await says(emilia, "trip", "a summary");
  const { id, content: { summary } } = guri.find("m.id = ?", guri.chats.openingOf(guri.channelId("guri/emilia/trip")).id)[0];
  expect(summary.by).toBe("board");
  guri.alter(id, { summary: { key: summary.key, text: "an old one" } });
  expect(await noteOf(emilia, "trip")).toBe("an old one");
  expect(asked).toHaveLength(1);

  await guri.call("chat/summary", { opening: id, last: id, key: summary.key, text: "a false one" }, { person: "emilia", plugin: "thief" });
  expect(await noteOf(emilia, "trip")).not.toBe("a false one");
  await says(emilia, "trip", "a summary");
});

test("a chat that is sealed and closed is not asked to the model", async () => {
  const emilia = await start();
  await add("trip", done("hotel"));
  guri.seal(newKey());
  guri.sql("UPDATE messages SET content = jsonb_set(content, '$.sealed', 'a.b.c') WHERE id = ?", guri.chats.openingOf(guri.channelId("guri/emilia/trip")).id);
  expect(guri.find("m.id = ?", guri.chats.openingOf(guri.channelId("guri/emilia/trip")).id)[0].content.closed).toBe(true);
  await cards(emilia);
  await Bun.sleep(50);
  expect(asked).toHaveLength(0);
});
