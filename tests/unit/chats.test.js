/** The chats: what an agent gives another one to do for a person, and what each one sends to the other. */
import { expect, test } from "bun:test";
import { SAVED } from "../../src/db.js";
import { seenBy } from "../../src/rows.js";
import { chatWith, close, createGuri, lastRead, provider, settle, until } from "../setup.js";

const call = (path, input) => ["call", { path, input: JSON.stringify(input) }];
const write = (guri, text, channel = "terminal", author = "emilia") => guri.send(text, { channel, author });
const texts = (guri, path, person = "emilia") => seenBy(guri, person).messages("c.path = ?", path).map(({ content }) => content.text);
const rowOf = (guri, path, person = "emilia") => seenBy(guri, person).rows.channel.find((row) => row.path === path);
const progressOf = (guri, path, person) => rowOf(guri, path, person)?.progress;
const idOf = (guri, path) => guri.channelId(path);
const person = { person: "emilia" };
const send = (channel, text) => call("POST /messages", { channel, text });
const heard = (guri, path) => provider.requests.map(({ messages }) => JSON.stringify(messages)).filter((text) => text.includes(` in ${path}, sent from the channel`));
/** A model that does the same in every turn, without end. */
const always = (...tools) => { let i = 0; return { shift: () => i++ % 2 ? "ok" : tools }; };
/** settle() would wait for the ones that never answer. */
const rest = () => Bun.sleep(100);

/** With helper, another bot, in #terminal. */
function create(dir) {
  const guri = createGuri(dir);
  if (!guri.agent("helper")) guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.saveConfig(guri.config = { ...guri.config, channels: { "/": { ...guri.config.channels["/"], bots: ["guri", "helper"] } } });
  return guri;
}
/** Writes to guri, which opens chats and ends its turn. */
async function open(guri, chats, { channel = "terminal", author = "emilia" } = {}) {
  provider.at[channel] = [chats.map((chat) => chatWith({ agent: "helper", text: `do ${chat.name}`, goal: `${chat.name} is there`, ...chat })), "I asked for it", ...(provider.at[channel] ?? [])];
  write(guri, "@guri do it", channel, author);
  await rest();
}

test("a chat is a private channel of the agent that does it, and only what it sends wakes who asked, once", async () => {
  const guri = create();
  const wait = Promise.withResolvers();
  provider.at = { terminal: ["The page is there"], "helper/emilia/page": [wait.promise, "It is there"] };
  await open(guri, [{ name: "page" }]);
  const given = provider.requests.map(({ messages }) => JSON.stringify(messages)).find((text) => text.includes("guri in helper/emilia/page"));
  expect(given).toContain("do page");
  expect(given).toContain("page is there");
  expect(given).toContain(`guri opened this chat from terminal. Finish here, and with POST /messages in call send to the channel ${idOf(guri, "terminal")} only`);
  expect(given).not.toContain("do it"); // it knows nothing of the conversation
  expect(rowOf(guri, "helper/emilia/page")).toMatchObject({ goal: "page is there", name: "@helper/page" });
  expect(progressOf(guri, "helper/emilia/page")).toEqual({ agent: "helper", by: "guri", from: idOf(guri, "terminal"), state: "working", column: "in progress", step: "Thinking", since: expect.any(Number), waits: [] });

  wait.resolve([send(idOf(guri, "terminal"), "it is in page.html"), call("chat/done", { result: "it is in page.html" })]);
  await settle(guri);
  expect(progressOf(guri, "helper/emilia/page")).toMatchObject({ state: "done", result: "it is in page.html" });
  expect(texts(guri, "terminal")).toEqual(["@guri do it", "opened a chat", "I asked for it", "it is in page.html", "The page is there"]);
  expect(heard(guri, "terminal")[0]).toContain(`sent from the channel ${idOf(guri, "helper/emilia/page")}`);
  const before = provider.requests.length;
  write(guri, "thanks", "helper/emilia/page");
  await settle(guri);
  expect(provider.requests).toHaveLength(before + 1);
  expect(progressOf(guri, "helper/emilia/page")).toMatchObject({ state: "done", result: "it is in page.html" });

  provider.at["helper/emilia/page"] = [[call("chat/done", { result: "now in blue" })], "ok"];
  write(guri, "make it blue", "helper/emilia/page");
  await settle(guri);
  expect(provider.requests).toHaveLength(before + 3);
  expect(progressOf(guri, "helper/emilia/page").result).toBe("now in blue");
  for (const text of ["/compact", "and now?"]) {
    write(guri, text, "helper/emilia/page");
    await settle(guri);
  }
  expect(lastRead()).toContain("Summary of what came before");
  expect(lastRead()).toContain("guri opened this chat from terminal");
  close(guri);
});

test("nobody else sees a progress: not its card, its result or its channel, only what it sends to where it was asked", async () => {
  const guri = create();
  provider.at = { "helper/emilia/secret": [[send("terminal", "it is ready"), call("chat/done", { result: "SECRET" })], "ok"], terminal: ["said"] };
  await open(guri, [{ name: "secret" }]);
  expect(texts(guri, "terminal")).toContain("opened a chat");
  expect(texts(guri, "terminal", "ana").sort()).toEqual(["@guri do it", "I asked for it", "it is ready", "said"]);
  expect(guri.attention.unseen("ana").get(idOf(guri, "terminal"))).toBe(4);
  expect(rowOf(guri, "helper/emilia/secret", "ana")).toBeUndefined();
  provider.at.terminal = [[["read", {}], ["recall", { words: "secret" }]], "done"];
  write(guri, "@guri what happened?", "terminal", "ana");
  await settle(guri);
  expect(lastRead()).not.toContain("SECRET");

  await open(guri, [{ name: "inside" }], { channel: "guri/emilia" });
  expect(progressOf(guri, "helper/emilia/inside").from).toBe(idOf(guri, "guri/emilia"));
  close(guri);
});

test("a chat only reads what everybody who is where it was asked can read", async () => {
  const guri = create();
  provider.at = { "helper/emilia": ["ok"] };
  write(guri, "my key is PURPLE", "helper/emilia");
  await settle(guri);
  const looks = [["recall", { words: "purple" }], ["read", { channel: "helper/emilia" }]];
  for (const [channel, name, times] of [["terminal", "open", 0], ["guri/emilia", "alone", 2]]) {
    provider.requests = [];
    provider.at = { [`helper/emilia/${name}`]: [looks, "done"] };
    await open(guri, [{ name }], { channel });
    await settle(guri);
    const given = provider.requests.map(({ messages }) => JSON.stringify(messages)).findLast((text) => text.includes(`guri in helper/emilia/${name}`));
    expect(given.split("my key is PURPLE")).toHaveLength(times + 1);
  }
  close(guri);
});

test("a bot that is cut in the middle of what it sends sends it once", async () => {
  const guri = create();
  const wait = Promise.withResolvers();
  provider.at = { "helper/emilia/page": [[send("terminal", "R"), call("chat/done", { result: "R" })], wait.promise] };
  await open(guri, [{ name: "page" }]);
  guri.sql("UPDATE messages SET content = jsonb_remove(content, '$.result') WHERE content ->> '$.result' LIKE 'Sent to%'"); // as if it closed before it saved it
  guri.stopped = true;
  guri.stopping.resolve();
  close(guri);
  const again = create(guri.dir);
  again.pump();
  await settle(again);
  expect(texts(again, "terminal").sort()).toEqual(["@guri do it", "I asked for it", "R", "ok", "opened a chat"]);
  expect(lastRead()).toContain("may have been done");
  close(again);
  const third = create(guri.dir);
  third.pump();
  await settle(third);
  expect(provider.requests).toHaveLength(0);
  expect(progressOf(third, "helper/emilia/page").state).toBe("done");
  close(third);
});

test("what an agent creates in a chat is of the person that it is for", async () => {
  const guri = create();
  provider.at = { "helper/emilia/page": [[call("POST /channels", { channel: "terminal/notes" }), call("PATCH /channels/:channel", { channel: "terminal/notes", goal: "G" })], "ok"] };
  await open(guri, [{ name: "page" }]);
  expect(rowOf(guri, "terminal/notes")).toMatchObject({ goal: "G" });
  expect(guri.sql("SELECT channel FROM seen WHERE agent = 'guri' AND joined")).toEqual([]);
  close(guri);
});

test("two chats that send something at once are both heard, also with a bot that gives them to itself", async () => {
  const guri = create();
  const wait = Promise.withResolvers();
  const work = async (result) => { await wait.promise; return [send("terminal", result), call("chat/done", {})]; };
  provider.at = { "helper/emilia/one": [work("ONE")], "guri/emilia/two": [work("TWO")] };
  await open(guri, [{ name: "one" }, { name: "two", agent: undefined }]);
  wait.resolve();
  await settle(guri);
  const all = heard(guri, "terminal").join();
  expect(all).toContain("ONE");
  expect(all).toContain("TWO");
  close(guri);
});

test("a chat starts when the ones that it waits for end, or when a person writes in it", async () => {
  const guri = create();
  const one = Promise.withResolvers();
  provider.at = { "helper/emilia/one": [one.promise, "ok"] };
  await open(guri, [{ name: "one" }]);
  const first = idOf(guri, "helper/emilia/one");
  await open(guri, [{ name: "two", waits: [first] }, { name: "three", waits: [first] }, { name: "wrong", waits: [99] }]);
  expect(JSON.stringify(guri.find("m.content ->> '$.failed' IS NOT NULL").map(({ content }) => content))).toContain("99 is not a chat");
  expect(progressOf(guri, "helper/emilia/two")).toMatchObject({ state: "todo", step: "After one", waits: [first] });
  write(guri, "start now", "helper/emilia/three");
  await rest();
  expect(progressOf(guri, "helper/emilia/three").state).toBe("needs");
  one.resolve([call("chat/done", {})]);
  await settle(guri);
  expect(progressOf(guri, "helper/emilia/two")).toMatchObject({ state: "needs", needs: { text: "ok", failed: false, questions: [{ text: "ok", options: [] }] } });
  close(guri);
});

test("what was written while a chat ended does not leave the others waiting", async () => {
  const guri = create();
  const one = Promise.withResolvers();
  provider.at = { "helper/emilia/one": [one.promise, "ok", [call("chat/done", {})], "ok"], "helper/emilia/two": [new Promise(() => {})] };
  await open(guri, [{ name: "one" }]);
  await open(guri, [{ name: "two", waits: [idOf(guri, "helper/emilia/one")] }]);
  write(guri, "and quickly", "helper/emilia/one");
  const released = Date.now();
  one.resolve([call("chat/done", { result: "R" })]);
  await until(() => progressOf(guri, "helper/emilia/two").state === "working");
  expect(progressOf(guri, "helper/emilia/two").since).toBeGreaterThanOrEqual(released);
  await until(() => provider.requests.some(({ messages }) => JSON.stringify(messages).includes("do two")));
  expect(heard(guri, "terminal")).toEqual([]);
  close(guri);
});

test("an agent asks, and what the person answers is a message, never a command", async () => {
  const guri = create();
  const questions = [{ text: "Which price?", why: "It changes the page", options: [{ title: "Month", note: "Most do" }, "Year"] }, { text: "Which colors?", many: true }];
  provider.at = { "helper/emilia/page": [[call("chat/ask", { questions })], "I need to know"] };
  await open(guri, [{ name: "page" }]);
  const { state, needs } = progressOf(guri, "helper/emilia/page");
  expect([state, needs]).toEqual(["needs", { id: expect.any(Number), failed: false, text: "Which price?", questions: [
    { text: "Which price?", why: "It changes the page", many: false, options: [{ title: "Month", note: "Most do" }, { title: "Year" }] }, { text: "Which colors?", many: true, options: [] },
  ] }]);
  const answer = (answers, id = needs.id) => guri.call("POST /channels/:channel/answers", { channel: idOf(guri, "helper/emilia/page"), id, answers }, person);
  await expect(async () => answer(["Year"], 1)).toThrow("does not ask that");
  await expect(async () => answer([null, " "])).toThrow("no answer");
  answer(["Year", ["red", "blue"]]);
  await settle(guri);
  expect(lastRead()).toContain("Which price? Year\\nWhich colors? red, blue");
  expect(progressOf(guri, "helper/emilia/page").needs.text).toBe("ok");
  answer(["/clear"], progressOf(guri, "helper/emilia/page").needs.id);
  await settle(guri);
  expect(lastRead()).toContain("Which price?"); // it forgot nothing
  close(guri);
});

test("one that failed can be tried again or skipped, and what waited for it goes on", async () => {
  const guri = create();
  provider.at = { terminal: [], "helper/emilia/one": [[call("chat/failed", { why: "no network" })], "sorry"], "helper/emilia/two": ["two started"] };
  await open(guri, [{ name: "one" }]);
  const one = idOf(guri, "helper/emilia/one");
  await open(guri, [{ name: "two", waits: [one] }]);
  const failed = progressOf(guri, "helper/emilia/one");
  expect(failed).toMatchObject({ state: "needs", needs: { failed: true, text: "no network", questions: [{ options: [{ title: "Try again" }, { title: "Archive and skip it" }] }] } });
  expect(await guri.call("POST /channels/:channel/answers", { channel: one, id: failed.needs.id, answers: ["Archive and skip it"] }, person)).toEqual({});
  await settle(guri);
  expect(progressOf(guri, "helper/emilia/one").state).toBe("archived");
  expect(progressOf(guri, "helper/emilia/one").result).toBeUndefined();
  expect(progressOf(guri, "helper/emilia/two").needs.text).toBe("two started");
  expect(JSON.stringify(provider.requests)).toContain("archived, and not done");
  expect(texts(guri, "terminal").at(-1)).toBe("I asked for it"); // it woke nobody
  expect(guri.logOf("channels", one)).toEqual([{ at: expect.any(Number), by: "emilia", was: { skipped: false } }]);
  close(guri);
});

test("archiving stops a chat and keeps it stopped, and writing in it opens it again", async () => {
  const guri = create();
  provider.at = { "helper/emilia/one": [new Promise(() => {}), "back"] };
  await open(guri, [{ name: "one" }]);
  await open(guri, [{ name: "two", waits: [idOf(guri, "helper/emilia/one")] }]);
  const archive = (name) => guri.call("POST /channels/:channel/archive", { channel: idOf(guri, `helper/emilia/${name}`) }, person);
  archive("two");
  archive("one");
  await settle(guri);
  guri.channelId("helper/emilia/two/notes");
  await settle(guri);
  expect(["one", "two"].map((name) => progressOf(guri, `helper/emilia/${name}`).state)).toEqual(["archived", "archived"]);
  expect(guri.logOf("channels", idOf(guri, "helper/emilia/one"))).toEqual([{ at: expect.any(Number), by: "emilia", was: { archived: false } }]);
  close(guri);

  const again = create(guri.dir);
  again.pump();
  await settle(again);
  expect(provider.requests).toHaveLength(0);
  provider.at = { "helper/emilia/one": ["back"] };
  write(again, "go on", "helper/emilia/one");
  await settle(again);
  expect(progressOf(again, "helper/emilia/one")).toMatchObject({ state: "needs", needs: { text: "back" } });
  expect(() => again.call("POST /channels/:channel/archive", { channel: "terminal" }, person)).toThrow("not a chat");
  close(again);
});

test("a chat that is done is archived later, and still says that it was done", async () => {
  const guri = create();
  provider.at = { "helper/emilia/one": [[call("chat/done", {})], "ok"], "helper/emilia/two": [new Promise(() => {})], "helper/emilia/hand": ["Is it like this?"] };
  await open(guri, [{ name: "one" }, { name: "hand" }]);
  const about = (name) => { const { state, column, result } = progressOf(guri, `helper/emilia/${name}`); return [state, column, result]; };
  const archive = (name) => guri.call("POST /channels/:channel/archive", { channel: `@helper/${name}` }, person);
  expect(about("one")).toEqual(["done", "done", ""]);
  await open(guri, [{ name: "two", waits: [idOf(guri, "helper/emilia/one")] }]);
  const { since } = progressOf(guri, "helper/emilia/two");
  archive("one");
  expect(about("one")).toEqual(["archived", undefined, ""]);
  expect(progressOf(guri, "helper/emilia/two")).toMatchObject({ state: "working", since });

  guri.call("PATCH /channels/:channel", { channel: "@helper/hand", status: "done" }, person);
  archive("hand");
  expect(about("hand")).toEqual(["archived", undefined, ""]);
  provider.at["helper/emilia/one"] = [[call("chat/ask", { questions: ["Again?"] })], "ok"];
  write(guri, "once more", "helper/emilia/one");
  await rest();
  expect(about("one")).toEqual(["needs", "blocked", undefined]);
  archive("one");
  expect(about("one")).toEqual(["archived", undefined, undefined]);
  close(guri);
});

test("what waits for a chat that was archived and not done asks the person, and nothing starts without them", async () => {
  const guri = create();
  const slow = Promise.withResolvers();
  provider.at = { "helper/emilia/one": ["Which one?", "And now?"], "helper/emilia/slow": [slow.promise, "ok"], "helper/emilia/two": ["two started"], "helper/emilia/big": [[chatWith({ agent: "helper", goal: "part", text: "a part", name: "part" })], "on its way"], "helper/emilia/part": ["Which part?"] };
  await open(guri, [{ name: "one" }, { name: "slow" }, { name: "big" }]);
  const [one, two] = ["one", "two"].map((name) => `helper/emilia/${name}`);
  await open(guri, [{ name: "two", waits: [idOf(guri, one), idOf(guri, "helper/emilia/slow")] }]);
  const archive = (channel) => guri.call("POST /channels/:channel/archive", { channel }, person);
  const count = () => provider.requests.length;

  archive("@helper/one");
  expect(progressOf(guri, two)).toMatchObject({ state: "todo", step: "After slow", waits: [idOf(guri, "helper/emilia/slow")] });
  slow.resolve([call("chat/done", {})]);
  await settle(guri);
  const before = count();
  expect(progressOf(guri, two)).toMatchObject({ state: "needs", column: "blocked", needs: { text: "Go on without one?", questions: [{ options: [{ title: "Go on anyway" }] }] } });

  write(guri, "wait, I need it", one);
  await settle(guri);
  expect(progressOf(guri, two)).toMatchObject({ state: "todo", step: "After one" });
  archive("@helper/one");
  await settle(guri);
  expect(count()).toBe(before + 1);
  await guri.call("POST /channels/:channel/answers", { channel: idOf(guri, two), id: progressOf(guri, two).needs.id, answers: ["Go on anyway"] }, person);
  await settle(guri);
  expect(progressOf(guri, two).needs.text).toBe("two started");
  expect(texts(guri, two)).toEqual(["do two", "two started"]);
  expect(count()).toBe(before + 2);
  expect(JSON.stringify(provider.requests.at(-1).messages)).toContain('\\"helper/emilia/one\\":\\"archived, and not done\\",\\"helper/emilia/slow\\":\\"done\\"');

  expect(progressOf(guri, "helper/emilia/big").step).toBe("Waiting for part");
  archive("@helper/part");
  expect(progressOf(guri, "helper/emilia/big").needs.text).toBe("on its way");
  close(guri);
});

test("an agent that waits for the chats that it opened says it, and one that a person stopped too", async () => {
  const guri = create();
  provider.at = { "helper/emilia/big": [[chatWith({ goal: "part", text: "a part", agent: "guri" })], "it is on its way", "all done"], "guri/emilia/part": [new Promise(() => {})] };
  await open(guri, [{ name: "big" }]);
  await until(() => progressOf(guri, "guri/emilia/part")?.state === "working" && progressOf(guri, "helper/emilia/big").state === "waiting");
  expect(progressOf(guri, "helper/emilia/big")).toMatchObject({ step: "Waiting for part", waits: [idOf(guri, "guri/emilia/part")] });
  guri.call("DELETE /channels/:channel/turn", { channel: idOf(guri, "guri/emilia/part") }, person);
  await until(() => progressOf(guri, "guri/emilia/part").step === "Stopped by emilia");
  close(guri);
});

test("an agent that spends accounts works for a bot only with the one of the person who asked", async () => {
  const guri = create();
  guri.call("PATCH /agents/:name", { name: "helper", model: "mine" }, person);
  await guri.unlock("emilia", "secret");
  await guri.connect("emilia", "mine", "token-emilia");
  provider.at = { "helper/emilia/page": [[send("terminal", "R"), call("chat/done", {})], "ok"], terminal: ["thanks"] };
  await open(guri, [{ name: "page" }]);
  expect(provider.requests.filter(({ account }) => account).map(({ account }) => account)).toEqual(["token-emilia", "token-emilia"]);
  expect(texts(guri, "terminal").filter((text) => text !== "I asked for it").slice(-2)).toEqual(["R", "thanks"]); // both bots work at once
  provider.at.terminal = [[send("helper/emilia/page", "one more")], "I asked for more"];
  write(guri, "@guri one more");
  await settle(guri);
  expect(heard(guri, "helper/emilia/page")).toHaveLength(1);
  provider.requests = [];
  await open(guri, [{ name: "page" }], { author: "ana" });
  expect(lastRead()).toContain("connect your Mine account");
  expect(provider.requests.filter(({ account }) => account)).toEqual([]);
  expect(guri.exists("helper/ana/page")).toBe(false);
  close(guri);
});

test("what an agent says in its chat wakes nobody, whatever the one that opened it does when it wakes", async () => {
  const guri = create();
  const chat = (name, more) => chatWith({ agent: "helper", goal: name, text: name, name, ...more });
  const done = call("chat/done", { result: "R" });
  const cases = [
    ["one", 2, { terminal: always(chat("a")), "helper/emilia/a": always(done) }],
    ["five", 6, { terminal: always(...[1, 2, 3, 4, 5].map((i) => chat(`b${i}`))), ...Object.fromEntries([1, 2, 3, 4, 5].map((i) => [`helper/emilia/b${i}`, always(done)])) }],
    ["three levels", 3, { terminal: always(chat("c")), "helper/emilia/c": always(chat("d"), done), "helper/emilia/d": always(done) }],
    ["for itself", 2, { terminal: always(chat("e", { agent: "guri" })), "guri/emilia/e": always(done) }],
    ["failed", 2, { terminal: always(chat("f")), "helper/emilia/f": always(call("chat/failed", { why: "no" })) }],
    ["without an end", 2, { terminal: always(chat("g")), "helper/emilia/g": ["ok"] }],
  ];
  for (const [name, turns, at] of cases) {
    provider.requests = [];
    provider.at = at;
    write(guri, "@guri go");
    await settle(guri);
    expect([name, provider.requests.filter(({ messages }) => messages.at(-1).content[0]?.type !== "tool_result").length]).toEqual([name, turns]);
  }
  close(guri);
});

test("agents that send messages to each other, or open chats, without end stop, and a person lets them go on", async () => {
  const guri = create();
  const more = { goal: "more", text: "more", name: "more" };
  for (const [agent, channel] of [["helper", "terminal"], ["helper", "guri/emilia"], ["guri", "guri/emilia"]]) {
    const inside = `${agent}/emilia/${channel.split("/")[0]}`;
    provider.at = { [inside]: always(send(channel, "again")) };
    await open(guri, [{ name: channel.split("/")[0], agent }], { channel });
    await settle(guri);
    provider.at[channel] = always(send(inside, "again"));
    const count = () => guri.find("m.content ->> '$.from' IS NOT NULL AND c.path IN (?, ?)", inside, channel).length;
    for (const _ of [1, 2]) {
      const before = count();
      write(guri, "@guri go on", channel);
      await settle(guri);
      expect(count() - before).toBe(20);
      expect(JSON.stringify(provider.requests.slice(-2).map(({ messages }) => messages))).toContain("20 turns of agents led to this one. Ask the person"); // both bots work at once
    }
  }
  const five = [1, 2, 3, 4, 5].map((i) => `bot${i}`);
  for (const name of five) guri.saveAgent({ name, model: "sonnet", password: null });
  provider.at = Object.fromEntries(five.map((name) => [`${name}/emilia/all`, always(send("guri/emilia", "again"))]));
  await open(guri, five.map((agent) => ({ name: "all", agent })), { channel: "guri/emilia" });
  provider.requests = [];
  provider.at["guri/emilia"] = always(...five.map((name) => send(`${name}/emilia/all`, "again")));
  write(guri, "go on", "guri/emilia");
  await settle(guri);
  expect(provider.requests.length).toBeLessThan(500); // without reading together what they send there would be no end to see
  provider.at = { terminal: [[chatWith({ ...more, agent: "helper" })], "ok"] };
  for (let i = 1; i <= 30; i++) provider.at[`helper/emilia/more${i > 1 ? ` ${i}` : ""}`] = always(chatWith({ ...more, agent: "helper" }));
  write(guri, "@guri begin");
  await settle(guri);
  expect(guri.channels().filter((path) => path.startsWith("helper/emilia/more"))).toHaveLength(20);
  close(guri);
});

test("a chat that a person opened sends to the agent of the channel where they did", async () => {
  const guri = create();
  const [from, channel] = ["guri/emilia", "guri/emilia/plan"].map((path) => idOf(guri, path));
  provider.at = { "guri/emilia/plan": [[send("guri/emilia", "PLAN")], "ok"], "guri/emilia": [[send(channel, "MORE")], "ok"] };
  guri.dispatch({ channel, author: "emilia", content: { text: "plan it", [SAVED]: { from, waits: [] } } });
  guri.pump();
  await settle(guri);
  expect([heard(guri, "guri/emilia")[0], heard(guri, "guri/emilia/plan")[0]]).toEqual([expect.stringContaining("PLAN"), expect.stringContaining("MORE")]);
  close(guri);
});

test("an agent sends nothing where the person cannot read, or to a chat that they archived", async () => {
  const guri = create();
  guri.create("sales", "ana");
  guri.join("sales", "emilia");
  const wait = Promise.withResolvers();
  provider.at = { "helper/emilia/page": [[chatWith({ agent: "helper", name: "photo", goal: "G", text: "T" })], wait.promise], "helper/emilia/photo": [wait.promise.then(() => [send("helper/emilia/page", "LATE")]), "ok"] };
  await open(guri, [{ name: "page" }], { channel: "sales" });
  guri.sql("UPDATE seen SET joined = 0 WHERE agent = 'emilia' AND channel = ?", idOf(guri, "sales"));
  wait.resolve([send("sales", "HIDDEN")]);
  await settle(guri);
  expect(JSON.stringify(provider.requests)).toContain("you are not in #sales");
  expect(guri.find("m.content ->> '$.text' = 'HIDDEN'")).toEqual([]);

  provider.at.terminal = [[send("helper/emilia/page", "x")], "no"];
  write(guri, "@guri tell them", "terminal", "ana");
  await settle(guri);
  expect(lastRead()).toContain("you cannot use helper/emilia/page here");

  provider.at = { "helper/emilia/old": [new Promise(() => {})] };
  await open(guri, [{ name: "old" }]);
  guri.call("POST /channels/:channel/archive", { channel: idOf(guri, "helper/emilia/old") }, person);
  provider.at.terminal = [[send("helper/emilia/old", "x")], "no"];
  write(guri, "@guri go on");
  await settle(guri);
  expect(lastRead()).toContain("helper/emilia/old is archived");
  provider.at["helper/emilia"] = [[send("helper/emilia/old", "UNREAD")], "no"]; // it did not open it
  write(guri, "go on", "helper/emilia");
  await settle(guri);
  expect(lastRead()).toContain("helper/emilia/old is archived");
  expect(texts(guri, "helper/emilia/old")).not.toContain("UNREAD");
  close(guri);
});

test("whoever opens a channel inside the conversation with an agent says its goal, and it is a chat", async () => {
  const guri = create();
  const post = (channel, goal) => guri.create(channel, "emilia", "emilia", goal);
  for (const goal of [undefined, "", "  "]) expect(() => post("@helper/trip", goal)).toThrow("needs a goal");
  await expect((async () => guri.call("POST /messages", { channel: "@helper/trip", text: "hello" }, person))()).rejects.toThrow("there is no channel");
  expect(guri.exists("helper/emilia/trip")).toBe(false);

  provider.at = { "helper/emilia/trip": ["Which hotel?"], "helper/emilia/trip/hotel": [[call("chat/done", { result: "booked" })], "ok"] };
  const join = post("@helper/trip", " /clear is explained ");
  await settle(guri);
  expect(texts(guri, "helper/emilia/trip")).toEqual([" /clear is explained", "Which hotel?"]);
  expect(texts(guri, "helper/emilia")).toEqual(["opened a chat"]);
  expect(rowOf(guri, "helper/emilia/trip")).toMatchObject({ id: join, goal: "/clear is explained", progress: { by: "emilia", agent: "helper", from: idOf(guri, "helper/emilia"), state: "needs" } });

  post("@helper/trip/hotel", "it is booked");
  await settle(guri);
  expect(progressOf(guri, "helper/emilia/trip/hotel")).toMatchObject({ state: "done", result: "booked" });
  expect(texts(guri, "helper/emilia/trip").at(-1)).toBe("opened a chat"); // its result stays there
  expect(() => post("@helper/trip", "again")).toThrow("already exists");

  expect(() => guri.call("PATCH /channels/:channel", { channel: join, goal: "" }, person)).toThrow("a chat inside a private conversation needs a goal");
  const [opening] = guri.find("c.id = ?", join);
  expect(() => guri.take(opening.id, "emilia")).toThrow("Archive it");
  for (const path of ["terminal/x", "#new"]) expect(guri.exists(guri.channelPath(guri.create(path, "emilia")))).toBe(true);
  close(guri);
});

test("one from when no goal was needed opens and answers, and is not a chat", async () => {
  const guri = create();
  const id = idOf(guri, "helper/emilia/old");
  expect(await guri.call("GET /channels/:channel", { channel: "@helper/old" }, person)).toEqual({ join: id });
  provider.at = { "helper/emilia/old": ["hello"] };
  write(guri, "hi", "helper/emilia/old");
  await settle(guri);
  expect(texts(guri, "helper/emilia/old")).toEqual(["hi", "hello"]);
  expect(progressOf(guri, "helper/emilia/old")).toBeUndefined();
  guri.call("PATCH /channels/:channel", { channel: id, name: "older" }, person);
  close(guri);
});

test("a chat that is put in a column stays there until something new happens, and one that was done opens again", async () => {
  const guri = create();
  const wait = Promise.withResolvers();
  provider.at = { "helper/emilia/one": ["Which one?", "And now?", [call("chat/done", { result: "ok" })], "ok"], "helper/emilia/slow": [wait.promise] };
  await open(guri, [{ name: "one" }, { name: "slow" }, { name: "last", waits: [] }]);
  const move = (name, status, who = person) => guri.call("PATCH /channels/:channel", { channel: `@helper/${name}`, status }, who);
  const at = (name) => { const { column, state } = progressOf(guri, `helper/emilia/${name}`); return [column, state]; };
  expect([at("one"), at("slow")]).toEqual([["blocked", "needs"], ["in progress", "working"]]);
  const before = [provider.requests.length, texts(guri, "terminal")];

  for (const column of ["to do", "in progress", "done"]) {
    move("one", column);
    expect(at("one")).toEqual([column, column === "done" ? "done" : "needs"]);
    await rest();
  }
  expect(progressOf(guri, "helper/emilia/one").needs).toBeUndefined();
  move("one", "");
  expect(at("one")).toEqual(["done", "done"]);
  move("slow", "blocked");
  expect(at("slow")).toEqual(["blocked", "working"]); // it goes on
  await rest();
  expect([provider.requests.length, texts(guri, "terminal")]).toEqual(before);

  move("one", "to do");
  write(guri, "the first", "helper/emilia/one");
  await rest();
  expect(at("one")).toEqual(["blocked", "needs"]);
  write(guri, "end it", "helper/emilia/one");
  await rest();
  move("one", "in progress"); // out of Done, and it is not over anywhere
  expect([at("one"), progressOf(guri, "helper/emilia/one").step]).toEqual([["in progress", "stopped"], "Open again"]);
  const count = provider.requests.length;
  guri.pump();
  await rest();
  expect(provider.requests).toHaveLength(count); // the agent does not start
  guri.call("POST /channels/:channel/archive", { channel: "@helper/one" }, person);
  expect(at("one")).toEqual([undefined, "archived"]);

  wait.resolve("Is it like this?");
  await settle(guri);
  expect(at("slow")).toEqual(["blocked", "needs"]); // it asks something new
  provider.at["helper/emilia"] = [[call("PATCH /channels/:channel", { channel: "@helper/slow", status: "done" })], "moved"];
  write(guri, "put it in done", "helper/emilia");
  await settle(guri);
  expect(at("slow")).toEqual(["done", "done"]);
  provider.at["helper/emilia/slow"] = [[call("PATCH /channels/:channel", { status: "to do" })], "moved"];
  write(guri, "put this in to do", "helper/emilia/slow");
  await settle(guri);
  expect(at("slow")).toEqual(["to do", "needs"]);
  close(guri);
});
