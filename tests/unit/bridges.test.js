/** What the bridges share, with one that only keeps what it gets. */
import { afterEach, expect, test } from "bun:test";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { tryOut } from "../../src/gateway.js";
import { Fatal } from "../../src/guri.js";
import { newKey } from "../../src/sealed.js";
import { PASSWORD, addPlugin, close, codeFor, client, createData, createGateway, createGuri, lastRead, provider, say, settle, until } from "../setup.js";

const CODE = `
  export const open = (_, who) => { pigeon.opened.push((message) => who.call("bridge/receive", { bridge: "pigeon", ...message })); return pigeon.open(who); };
  export const image = ({ id }) => pigeon.image(id);
  export const send = (message) => { pigeon.tried.push(message); pigeon.fail(message); pigeon.sent.push(message); };
  export const typing = ({ to }, { signal }) => { pigeon.typing.push({ to, signal }); return new Promise((done) => signal.addEventListener("abort", done)); };`;
const MANIFEST = { about: { uses: ["bridge/receive"] }, ...Object.fromEntries(["open", "image", "send", "typing"].map((name) => [`bridge/pigeon/${name}`, { function: name, when: "pigeon", help: "is for the tests" }])) };

let pigeon;
const guris = [];
afterEach(() => guris.splice(0).forEach((guri) => { guri.stopping.resolve(); guri.stopped = true; }));

function createOn(dir = createData(), create = createGuri) {
  globalThis.pigeon = pigeon = { opened: [], tried: [], sent: [], typing: [], fail() {}, image() { throw new Error("too big"); }, open: ({ signal }) => new Promise((done) => signal.addEventListener("abort", done)) };
  addPlugin(dir, "pigeon", CODE, MANIFEST);
  const guri = create(dir);
  guri.notices = [];
  guri.onNotice = (_, text) => guri.notices.push(text);
  guri.saveConfig(guri.config = { ...guri.config, plugins: { pigeon: {} } });
  guri.readPaths();
  guris.push(guri);
  return guri;
}

async function openOn(...from) {
  const guri = createOn(...from);
  guri.bridges.open();
  await until(() => pigeon.opened.length);
  return guri;
}

const arrive = async (guri, message) => {
  await pigeon.opened.at(-1)({ from: "7", ...message });
  await settle(guri);
};
async function linked(...where) {
  const guri = await openOn();
  await arrive(guri, { name: "Emi", text: await codeFor(guri, "pigeon", ...where) });
  pigeon.sent.length = 0;
  return guri;
}
const texts = () => pigeon.sent.map(({ text }) => text);
const count = (guri) => guri.find("TRUE").length;

test("somebody who is not linked gets nothing, and nothing of theirs is saved or read", async () => {
  const guri = await openOn();
  const before = count(guri);
  let downloads = 0;
  pigeon.image = () => { downloads++; };
  for (const message of [{ text: "hello" }, { text: "/help" }, { text: "@guri" }, { refuse: "no" }, { text: "guri-aaaaa-bbbbb" }, { images: ["x"] }]) await arrive(guri, message);
  expect([count(guri), downloads, pigeon.tried, provider.requests, pigeon.typing]).toEqual([before, 0, [], [], []]);
});

test("the answer to a deleted message goes where that one was written", async () => {
  const guri = await linked();
  provider.answers = ["one"];
  await arrive(guri, { text: "from the phone" });
  const slow = Promise.withResolvers();
  provider.answers = [slow.promise];
  const { id } = guri.send("from the page", { channel: "guri/emilia", author: "emilia" });
  await until(() => guri.reading.get(`guri ${guri.channelId("guri/emilia")}`) === id || guri.turns.size);
  guri.take(id, "emilia");
  slow.resolve("two");
  await settle(guri);
  expect(texts()).toEqual(["one"]);

  const later = Promise.withResolvers();
  provider.answers = [later.promise];
  const given = arrive(guri, { text: "from the phone again" });
  await until(() => guri.turns.size);
  guri.take(guri.lastId(), "emilia");
  later.resolve("three");
  await given;
  expect(texts()).toEqual(["one", "three"]);
});

test("a person links their account with a code that only their screen shows, and writes as them", async () => {
  const guri = await openOn();
  const code = await codeFor(guri, "pigeon");
  expect(guri.find("TRUE").some(({ content }) => content.text.includes(code))).toBe(false);
  await arrive(guri, { name: "Emi", text: ` ${code.toUpperCase()} ` });
  expect(texts()[0]).toContain("Here you are emilia now, and you write in guri");
  expect(guri.notices.at(-1)).toContain("Emi in pigeon is emilia now");
  expect(statSync(join(guri.dir, "bridges.json")).mode & 0o777).toBe(0o600);

  provider.answers = ["hi emilia"];
  await arrive(guri, { text: "hello" });
  expect(guri.find("m.content ->> '$.text' = 'hello'")).toMatchObject([{ author: "emilia", path: "guri/emilia" }]);
  expect(pigeon.sent.at(-1)).toMatchObject({ to: "7", text: "hi emilia" });
  await arrive(guri, { from: "8", text: code }); // it was used
  await arrive(guri, { from: "8", text: "hello" });
  expect(texts()).toHaveLength(2);
});

test("a code is only for its bridge, expires, and has few tries", async () => {
  const guri = await openOn();
  const old = await codeFor(guri, "pigeon");
  const code = await codeFor(guri, "pigeon");
  await arrive(guri, { text: old }); // the new one replaced it
  guri.bridges.codes.get(code).until = 0;
  await arrive(guri, { text: code });

  const last = await codeFor(guri, "pigeon");
  for (let i = 0; i < 9; i++) await arrive(guri, { text: "hello" }); // not a try
  for (let i = 0; i < 5; i++) await arrive(guri, { from: String(i), text: "guri-aaaaa-bbbbb" });
  await arrive(guri, { text: last });
  expect(guri.notices.join()).toContain("too many wrong codes");
  expect(pigeon.tried).toEqual([]);

  const other = await codeFor(guri, "pigeon");
  guri.bridges.codes.get(other).bridge = "raven";
  await arrive(guri, { text: other });
  expect(guri.bridges.read().links).toEqual([]);
});

test("only the settings of a person give a code, for a channel where they are", async () => {
  const guri = await linked();
  guri.create("sales", "emilia");
  await expect(codeFor(guri, "raven")).rejects.toMatchObject({ status: 404, message: "there is no bridge called raven. It can be pigeon" });
  await expect(codeFor(guri, "pigeon", "sales", "ana")).rejects.toMatchObject({ status: 403 });
  await arrive(guri, { text: "/link pigeon" });
  await arrive(guri, { text: "/settings" });
  expect(texts()).toEqual([expect.stringContaining("/link does not exist"), "The settings do not open from here. Open them on a screen of guri"]);
  expect(guri.bridges.codes.size).toBe(0);
});

test("a page of the wiki is said by its title there", async () => {
  const guri = await openOn();
  guri.create("wiki", "emilia");
  guri.create("wiki/lisbon trip", "emilia");
  await arrive(guri, { text: await codeFor(guri, "pigeon", "wiki/lisbon trip") });
  expect(texts()[0]).toContain("you write in Lisbon trip.");
});

test("what they write goes where they linked it, and to another place when they say it", async () => {
  const guri = await linked("terminal");
  await arrive(guri, { text: "nobody is named" });
  expect(provider.requests).toHaveLength(0);
  await arrive(guri, { text: "@guri hello" });
  expect(texts()).toEqual(["ok"]);
  await arrive(guri, { text: "@guri" });
  await arrive(guri, { text: "in private" });
  expect(guri.find("TRUE").at(-1).path).toBe("guri/emilia");
  await arrive(guri, { text: "#secret" });
  expect(texts()).toEqual(["ok", "You write in @guri now.", "ok", "there is no channel #secret"]);
});

test("an answer goes only where the question came from", async () => {
  const guri = await linked();
  await say(guri, "from a screen", "guri/emilia");
  await say(guri, "@guri from ana", "terminal", "ana");
  expect(pigeon.sent).toEqual([]);
  await arrive(guri, { text: "/help", to: { chat: 9 } });
  expect(pigeon.sent).toMatchObject([{ to: { chat: 9 }, text: expect.stringContaining("/clear") }]);
  provider.answers = [[["bash", { command: "echo 1" }]], "done"];
  await arrive(guri, { text: "use a tool" });
  expect(texts().slice(1)).toEqual(["done"]);
});

test("what the bots say to each other after a question goes where it came from", async () => {
  const guri = await openOn();
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.config.defaults.bots = ["guri", "helper"];
  guri.saveConfig(guri.config);
  await arrive(guri, { text: await codeFor(guri, "pigeon", "terminal") });
  pigeon.sent.length = 0;
  provider.answers = ["@helper look for it", "@guri found", "done"];
  await arrive(guri, { text: "@guri plan it" });
  expect(texts()).toEqual(["@helper look for it", "@guri found", "done"]);
  provider.answers = ["@helper look again", "@guri found it", "all done"];
  expect(await say(guri, "@guri from a screen")).toBe("all done");
  expect(texts()).toHaveLength(3);
});

test("a place with spaces is written with quotes from there too, and one that is not there is not created", async () => {
  const guri = await linked();
  guri.create("terminal/new trip", "emilia");
  await arrive(guri, { text: "#terminal/'new trip'" });
  expect(texts().at(-1)).toBe("You write in #terminal/new trip now.");
  await arrive(guri, { text: "#terminal/'new trip" });
  expect(texts().at(-1)).toContain("a quote is not closed");
  await arrive(guri, { text: "#terminal/'other trip'" });
  expect(texts().at(-1)).toContain("there is no channel #terminal/other trip");
  await arrive(guri, { text: "@guri's idea" });
  expect(guri.find("c.path = 'terminal/new trip'").map(({ content }) => content.text)).toEqual(["@guri's idea", "ok"]);
});

test("the same message is saved once", async () => {
  const guri = await linked();
  for (let i = 0; i < 2; i++) await arrive(guri, { id: 5, text: "hello" });
  await arrive(guri, { id: 6, text: "hello" });
  expect(texts()).toEqual(["ok", "ok"]);
});

test("an answer that could not be sent is sent again, and one that never can be is not", async () => {
  const guri = await linked();
  pigeon.fail = () => { if (pigeon.tried.length === 2) throw new Error("no wind"); };
  await arrive(guri, { text: "hello" });
  await until(() => pigeon.sent.length === 1);
  expect(pigeon.tried.at(-1)).toEqual(pigeon.tried.at(-2));
  expect(guri.notices.at(-1)).toContain("trying again in 1 s: no wind");
  pigeon.fail = ({ text }) => { if (text === "lost") throw new Fatal("it does not live there"); };
  provider.answers = ["lost", "next"];
  await arrive(guri, { text: "one" });
  await arrive(guri, { text: "two" });
  expect(texts()).toEqual(["ok", "next"]);
  expect(guri.find("m.content ->> '$.failed'")).toMatchObject([{ path: "guri/emilia", author: "guri", content: { text: "pigeon could not take an answer: it does not live there", system: true } }]);
});

test("an answer that was left is sent once when guri opens again", async () => {
  const guri = await linked();
  pigeon.fail = () => { throw new Error("no wind"); };
  const before = pigeon.tried.length;
  await pigeon.opened[0]({ from: "7", text: "hello" });
  await until(() => pigeon.tried.length > before);
  await guri.stop();
  close(guri);

  const again = await openOn(guri.dir);
  await settle(again);
  expect(texts()).toEqual(["ok"]);
  await again.stop();
  close(again);
  await settle(await openOn(guri.dir));
  expect(pigeon.tried).toEqual([]);
});

test("without the link nothing goes in or out", async () => {
  const guri = await linked();
  provider.answers = [new Promise((done) => setTimeout(done, 100, "late"))];
  await pigeon.opened[0]({ from: "7", text: "hello" });
  await guri.call("DELETE /links/:bridge", { bridge: "pigeon" }, { person: "emilia" });
  await settle(guri);
  await arrive(guri, { text: "hello again" });
  expect(texts()).toEqual([]);
  expect((await guri.call("DELETE /links/:bridge", { bridge: "pigeon" }, { person: "emilia" })).text).toContain("nothing linked");
});

test("when it is encrypted and nobody logged in since it opened, a bridge writes only where a bot reads", async () => {
  const key = newKey();
  const open = (dir) => createGuri(dir, key);
  const first = await openOn(createData(), (dir) => { const guri = createGateway(dir); guri.seal(key); return guri; });
  await client(first).login("emilia"); // who holds the key of what is only of people
  await arrive(first, { text: await codeFor(first, "pigeon", "@ana") });
  await arrive(first, { text: "the lighthouse" });
  first.close();
  await first.stop();
  close(first);

  const again = await openOn(first.dir, open);
  pigeon.sent.length = 0;
  const before = count(again);
  await arrive(again, { text: "the telescope" });
  expect([count(again), texts()]).toEqual([before, [expect.stringContaining("is closed until one of its people logs in")]]);
  await arrive(again, { text: "#terminal" });
  await arrive(again, { text: "@guri the compass" });
  expect(texts().slice(1)).toEqual(["You write in #terminal now.", "ok"]);
  expect(readFileSync(join(again.dir, "chat.db-wal")).toString("latin1")).not.toContain("compass");
});

test("/unlink ends it from the service, only for who is linked, and never as something that they forward", async () => {
  const guri = await linked();
  const before = count(guri);
  await arrive(guri, { from: "8", text: "/unlink" });
  await arrive(guri, { text: "/unlink", refuse: "I do not read what is forwarded" });
  expect(guri.bridges.read().links).toHaveLength(1);
  await arrive(guri, { text: "/unlink" });
  await arrive(guri, { text: "/unlink" });
  await arrive(guri, { text: "hello" });
  expect(texts()).toEqual(["I do not read what is forwarded", "Done. What arrives from your pigeon is ignored now."]);
  expect([guri.bridges.read().links, count(guri)]).toEqual([[], before]);
});

test("what cannot be done is told only to who is linked", async () => {
  const guri = await linked();
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  await arrive(guri, { refuse: "I only read text" });
  await arrive(guri, { text: "@helper" });
  await arrive(guri, { images: ["x"] });
  expect(texts()).toEqual(["I only read text", expect.stringContaining("Do it on a screen of guri, never here"), expect.stringContaining("nobody got this message: too big")]);
  expect(provider.requests).toHaveLength(0);
});

test("a text arrives also when its image cannot be read", async () => {
  const guri = await linked();
  await arrive(guri, { text: "look", images: ["x"] });
  expect(guri.find("TRUE").findLast(({ person }) => person).content.text).toBe("look\n[it came with an image that guri could not read]");
  expect(texts()).toEqual(["ok"]);
});

test("a photo arrives as one that a screen attaches", async () => {
  const guri = await linked();
  pigeon.image = () => "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  await arrive(guri, { text: "look", images: ["x"] });
  expect(lastRead()).toContain('"media_type":"image/jpeg"');
});

test("a bot that uses the account of a person says that they have to log in", async () => {
  const guri = await linked();
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  await guri.unlock("emilia", PASSWORD);
  await guri.connect("emilia", "mine", "token-1");
  await arrive(guri, { text: "@helper" });
  guri.unlocked.clear();
  const now = Date.now;
  Date.now = () => { Date.now = now; return now() - 60_000; }; // it does not wait for the screens
  await expect(guri.accountOf("emilia", "mine", "helper")).rejects.toThrow("log in on a screen of guri");
  Date.now = now;
});

test("it shows that a bot is on it until it answers", async () => {
  const guri = await linked();
  provider.answers = [new Promise((done) => setTimeout(done, 100, "done"))];
  await pigeon.opened[0]({ from: "7", text: "hello" });
  await until(() => pigeon.typing.length);
  expect(pigeon.typing[0].signal.aborted).toBe(false);
  await settle(guri);
  await until(() => pigeon.typing[0].signal.aborted);
});

test("a bridge that fails is opened again, and one that cannot work is left", async () => {
  const guri = createOn();
  pigeon.open = () => { throw pigeon.opened.length === 1 ? new Error("no wind") : new Fatal("no pigeon"); };
  guri.bridges.open();
  await until(() => guri.notices.length === 2);
  expect(guri.notices).toEqual(["pigeon failed, trying again in 1 s: no wind", "pigeon is off until the gateway opens again: no pigeon"]);
  expect(await say(guri, "@guri hello")).toBe("ok");
});

test("the check of new code does not open the bridges", async () => {
  const guri = createOn();
  await tryOut(guri.dir);
  expect(pigeon.opened).toEqual([]);
  expect(JSON.parse(readFileSync(join(guri.dir, "config.json"), "utf8")).plugins.pigeon).toEqual({});
});

test("a message with a place goes there, also a photo or a sticker, and the link stays where it was", async () => {
  const guri = await linked();
  pigeon.image = () => "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const { channel } = guri.bridges.read().links[0];
  const places = () => guri.find("m.content -> '$.via' IS NOT NULL").map(({ path }) => path);
  await arrive(guri, { text: "@guri hello", place: "terminal" });
  await arrive(guri, { images: ["x"], place: "terminal" });
  await arrive(guri, { sticker: { name: "hat", id: "x" }, place: "terminal" });
  await arrive(guri, { text: "hello", place: "guri" });
  await arrive(guri, { text: "hello" });
  expect(places()).toEqual(["terminal", "terminal", "terminal", "guri/emilia", "guri/emilia"]);
  expect(guri.bridges.read().links[0].channel).toBe(channel);

  pigeon.sent.length = 0;
  let downloads = 0;
  pigeon.image = () => { downloads++; };
  await arrive(guri, { images: ["x"], place: "nothing" });
  await arrive(guri, { from: "8", text: "hello", place: "terminal" });
  expect([places().length, downloads, texts()]).toEqual([5, 0, ["Nobody got this message: there is no channel #nothing"]]);
});

test("a message that guri cannot take is said to who wrote it, and the next ones arrive", async () => {
  const guri = await linked();
  const { send } = guri;
  guri.send = () => { throw new TypeError("a bug"); };
  await arrive(guri, { text: "one" });
  Object.assign(guri, { send });
  await arrive(guri, { text: "two" });
  expect(texts()).toEqual([expect.stringContaining("Nobody got this message: Something broke here"), "ok"]);
  expect(guri.errors.all()).toMatchObject([{ path: "bridge/receive", plugin: "pigeon", agent: "emilia" }]);

  // Nobody can be told, so the service gives it again, and in the end the owner reads that it is lost.
  guri.send = () => { throw new TypeError("a bug"); };
  pigeon.fail = () => { throw new Error("the service is down"); };
  for (let i = 0; i < 9; i++) await expect(arrive(guri, { id: "3", text: "three" })).rejects.toThrow("Something broke here");
  Object.assign(guri, { send });
  const lost = () => guri.find("m.content ->> '$.failed'").map(({ content }) => content.text);
  expect(lost()).toEqual([]);
  guri.send = () => { throw new TypeError("a bug"); };
  await arrive(guri, { id: "3", text: "three" });
  Object.assign(guri, { send });
  expect(lost()).toEqual([expect.stringContaining("A message from pigeon could not be taken after 10 times")]);
});
