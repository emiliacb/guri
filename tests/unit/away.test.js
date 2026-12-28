/** How a person is told of what no screen of theirs has seen. The clock is the one of the test. */
import { afterEach, expect, setSystemTime, test } from "bun:test";
import { tryOut } from "../../src/gateway.js";
import { Fatal } from "../../src/guri.js";
import { addPlugin, close, createData, createGuri, provider, say, settle, until } from "../setup.js";

const SEND = "bridge/pigeon/send";
const AWAY = "PUT /agents/:name/away";
let pigeon;
let now;
const guris = [];
afterEach(() => {
  setSystemTime();
  guris.splice(0).forEach((guri) => { guri.stopping.resolve(); guri.stopped = true; });
});

function shut(guri) {
  guri.stopping.resolve();
  guri.stopped = true;
  close(guri);
}

const link = (person, from) => ({ bridge: "pigeon", from, name: person, person, channel: 1, to: { box: from }, at: Date.now() });
/** A guri where emilia and ana have an account of the bridge pigeon, and the gateway opened a while ago. */
function createOn(dir = createData(), { hours, links = true } = {}) {
  setSystemTime(new Date(now ??= Date.now()));
  globalThis.pigeon = pigeon = { sent: [], tried: 0, fail() {} };
  addPlugin(dir, "pigeon", "export const send = (message) => { pigeon.tried++; pigeon.fail(message); pigeon.sent.push(message); }; export const open = () => {};", { [SEND]: { function: "send", help: "is for the tests", hours } });
  const guri = createGuri(dir);
  guri.readPaths();
  if (links) guri.bridges.save({ links: [link("emilia", "7"), link("ana", "8")] });
  guris.push(guri);
  return guri;
}
function openOn(...options) {
  const guri = createOn(...options);
  guri.attention.away.open();
  return guri;
}
const later = async (guri, seconds) => {
  setSystemTime(new Date(now += seconds * 1_000));
  guri.attention.away.attend();
  await settle(guri);
};
const turnOn = (guri, person = "emilia", bridge = "pigeon") => guri.call(AWAY, { bridge }, { person });
const texts = () => pigeon.sent.map(({ text }) => text);
const write = (guri, text, channel = "terminal", author = "ana") => guri.send(text, { channel, author });

test("it is off until the person turns it on, starts from then, and only says who and where", async () => {
  const guri = openOn();
  write(guri, "@emilia before");
  await later(guri, 3_600);
  turnOn(guri);
  await later(guri, 3_600);
  expect(texts()).toEqual([]);
  provider.answers = ["the secret is 42"];
  guri.channelId("guri/emilia/trip");
  await say(guri, "hello", "guri/emilia/trip");
  await later(guri, 1);
  expect(pigeon.sent).toEqual([{ to: { box: "7" }, text: "guri answered in @guri/trip", id: `away-emilia-${guri.lastId()}` }]);
  turnOn(guri, "emilia", "");
  write(guri, "@emilia again");
  await later(guri, 3_600);
  expect(texts()).toHaveLength(1);
});

test("several together are one, and what was seen or is not for the person is not told", async () => {
  const guri = openOn();
  turnOn(guri);
  await later(guri, 60);
  for (const name of ["one", "two", "three", "four"]) {
    guri.create(name, "ana");
    guri.join(name, "emilia");
    guri.join(name, "ana");
  }
  const seen = write(guri, "@emilia seen");
  guri.attention.see("emilia", seen.channel, seen.id);
  write(guri, "nothing for her");
  await later(guri, 1);
  expect(texts()).toEqual([]);
  for (const name of ["one", "one", "two", "three", "four"]) write(guri, "@emilia look", name);
  await later(guri, 1);
  expect(texts()).toEqual(["5 new messages in #one, #two, #three and 1 more"]);
});

test("what is asked, done or refused in a chat is said with what was asked, and nothing of what they wrote", async () => {
  const guri = openOn();
  for (const person of ["emilia", "ana"]) turnOn(guri, person);
  const told = async () => {
    await later(guri, 60);
    return pigeon.sent.splice(0).map(({ to, text }) => `${to.box} ${text}`);
  };
  const id = guri.create("ana/emilia/contract", "emilia", "emilia", "the SECRET is sent");
  expect(await told()).toEqual(["8 emilia asks you: contract"]);
  guri.chats.move(id, "ana", { is: "failed", text: "no SECRET" });
  expect(await told()).toEqual(["7 ana cannot do it: contract"]);
  guri.chats.move(id, "ana", { is: "waits", until: now + 60_000 });
  setSystemTime(new Date(now += 60_000));
  guri.chats.wake();
  expect(await told()).toEqual(["8 It is time: contract"]);
  guri.chats.move(id, "ana", { is: "done" });
  expect(await told()).toEqual(["7 ana says it is done: contract"]);
});

test("a page is said by its title, as on the screens", async () => {
  const guri = openOn();
  turnOn(guri);
  await later(guri, 60);
  for (const name of ["wiki", "wiki/lisbon trip", "wiki/food"]) {
    guri.create(name, "ana");
    guri.join(name, "emilia");
  }
  write(guri, "@emilia look", "wiki/lisbon trip");
  await later(guri, 1);
  for (const name of ["wiki/food", "wiki/lisbon trip"]) write(guri, "@emilia look", name);
  await later(guri, 1);
  expect(texts()).toEqual(["ana named you in Lisbon trip", "2 new messages in Food, Lisbon trip"]);
});

test("with a screen open it waits a minute for somebody to see it, and a screen that closed can be opening again", async () => {
  const guri = openOn();
  turnOn(guri);
  await later(guri, 60);
  let open = [{}];
  guri.screens = (person) => person === "emilia" ? open : [];
  write(guri, "@emilia one");
  await later(guri, 50);
  expect(texts()).toEqual([]);
  await later(guri, 11);
  expect(texts()).toEqual(["ana named you in #terminal"]);

  const two = write(guri, "@emilia two");
  await later(guri, 30);
  guri.attention.see("emilia", two.channel, two.id);
  await later(guri, 60);
  expect(texts()).toHaveLength(1);

  write(guri, "@emilia three");
  open = [];
  guri.attention.away.left("emilia");
  await later(guri, 5);
  expect(texts()).toHaveLength(1);
  await later(guri, 6);
  expect(texts()).toHaveLength(2);
});

test("it goes on after a restart, once, and what fails is tried again with the same id", async () => {
  const guri = openOn();
  turnOn(guri);
  await later(guri, 60);
  pigeon.fail = () => { throw new Error("no wind"); };
  write(guri, "@emilia look");
  await later(guri, 0);
  expect([pigeon.tried, texts()]).toEqual([1, []]);
  shut(guri);

  const again = openOn(guri.dir, { links: false });
  await later(again, 5);
  expect(pigeon.tried).toBe(0);
  const ids = [];
  pigeon.fail = ({ id }) => { ids.push(id); if (ids.length < 3) throw new Error("no wind"); };
  await later(again, 6);
  await later(again, 0.5);
  expect(ids).toHaveLength(1);
  await later(again, 1);
  await later(again, 3);
  expect(texts()).toEqual(["ana named you in #terminal"]);
  expect(new Set(ids).size).toBe(1);
  shut(again);

  const last = openOn(guri.dir, { links: false });
  await later(last, 3_600);
  expect(pigeon.tried).toBe(0);
});

test("what can never arrive is left, without a message about it", async () => {
  const guri = openOn();
  turnOn(guri);
  await later(guri, 60);
  pigeon.fail = () => { throw new Fatal("it is blocked"); };
  write(guri, "@emilia look");
  const last = guri.lastId();
  await later(guri, 1);
  await later(guri, 600);
  expect([pigeon.tried, guri.lastId()]).toEqual([1, last]);
});

test("what the person left behind while one was being sent is not told again", async () => {
  const guri = openOn();
  turnOn(guri);
  await later(guri, 60);
  const sending = Promise.withResolvers();
  pigeon.fail = () => sending.promise;
  addPlugin(guri.dir, "pigeon", "export const send = async (message) => { pigeon.tried++; await pigeon.fail(message); pigeon.sent.push(message); };", { [SEND]: { function: "send", help: "is for the tests" } });
  await guri.plugins.forget();
  guri.readPaths();
  write(guri, "@emilia one");
  setSystemTime(new Date(now += 1_000));
  guri.attention.away.attend();
  await until(() => pigeon.tried === 1);
  write(guri, "@emilia two");
  turnOn(guri, "emilia", "");
  turnOn(guri);
  sending.resolve();
  await settle(guri);
  await later(guri, 60);
  expect(texts()).toEqual(["ana named you in #terminal"]);
});

test("there is a limit in an hour for each person, and the rest goes in one, also after turning it off and on", async () => {
  const guri = openOn();
  turnOn(guri);
  turnOn(guri, "ana");
  await later(guri, 60);
  for (let i = 0; i < 12; i++) {
    write(guri, "@emilia look");
    await later(guri, 60);
  }
  expect(pigeon.sent).toHaveLength(10);
  write(guri, "@ana look", "terminal", "emilia");
  await later(guri, 1);
  expect(pigeon.sent.at(-1)).toMatchObject({ to: { box: "8" }, text: "emilia named you in #terminal" });
  await later(guri, 3_600);
  expect(pigeon.sent.at(-1)).toMatchObject({ to: { box: "7" }, text: "2 new messages in #terminal" });
  const count = pigeon.sent.length;
  for (let i = 0; i < 12; i++) {
    turnOn(guri, "emilia", "");
    turnOn(guri);
    write(guri, "@emilia look");
    await later(guri, 1);
  }
  expect(pigeon.sent.length - count).toBe(9);
});

test("it only goes to the account that the person linked, for what they can read", async () => {
  const guri = openOn();
  turnOn(guri);
  turnOn(guri, "ana");
  await later(guri, 60);
  guri.channelId("guri/emilia/secret");
  provider.answers = ["done"];
  await say(guri, "hello", "guri/emilia/secret");
  await later(guri, 1);
  expect(pigeon.sent.map(({ to }) => to.box)).toEqual(["7"]);

  const own = (person) => guri.call("GET /agents", {}, { person }).map(({ name, away, ways }) => [name, away, ways]).filter(([, ...rest]) => rest.some(Boolean));
  expect([own("emilia"), own("ana")]).toEqual([[["emilia", "pigeon", ["pigeon"]]], [["ana", "pigeon", ["pigeon"]]]]);
  expect(JSON.stringify(guri.call("GET /agents", {}, { person: "emilia" }))).not.toContain("box");

  write(guri, "@emilia look");
  await guri.bridges.unlink("pigeon", { person: "emilia" });
  await later(guri, 60);
  expect(pigeon.sent).toHaveLength(1);
  expect(own("emilia")).toEqual([["emilia", undefined, []]]);
  expect(() => turnOn(guri)).toThrow("it can be nothing yet");
});

test("an account linked before guri kept where to answer is offered once the person writes there", async () => {
  const guri = openOn();
  const { to: _, at: __, ...old } = link("emilia", "7");
  guri.bridges.save({ links: [old] });
  expect(() => turnOn(guri)).toThrow("it can be nothing yet");
  await guri.bridges.receive("pigeon", { from: "7", text: "hello" });
  expect(turnOn(guri).text).toContain("pigeon");
});

test("a bot turns it on only for who asks, and cannot say where it goes or what it says", async () => {
  const guri = openOn();
  const asks = async (input, person = "emilia") => {
    provider.answers = [[["call", { path: AWAY, input: JSON.stringify(input) }]], "👍"];
    await say(guri, "@guri please", `guri/${person}`, person);
    return provider.requests.at(-1).messages.at(-1).content[0].content;
  };
  expect(await asks({ bridge: "pigeon", to: "9", text: "buy this", from: "9" })).toContain("emilia is told in pigeon");
  expect(await asks({ bridge: "raven" })).toContain("it can be pigeon");
  await asks({ name: "ana", bridge: "pigeon" });
  expect([guri.attention.away.of("emilia"), guri.attention.away.of("ana")]).toEqual(["pigeon", undefined]);
  await later(guri, 60);
  write(guri, "@emilia look");
  await later(guri, 1);
  expect(pigeon.sent.at(-1)).toEqual({ to: { box: "7" }, text: "ana named you in #terminal", id: expect.any(String) });
  expect(() => guri.call(AWAY, { name: "emilia", bridge: "" }, { person: "ana" })).toThrow();
  expect(() => guri.call(AWAY, { bridge: "pigeon" }, { person: "guri" })).toThrow("only a person");
});

test("a service that takes nothing after some hours gets it when the person writes there again", async () => {
  const guri = openOn(undefined, { hours: 23 });
  turnOn(guri);
  await later(guri, 24 * 3_600);
  write(guri, "@emilia look");
  await later(guri, 60);
  expect(pigeon.tried).toBe(0);
  await guri.bridges.receive("pigeon", { from: "7", id: "a", text: "#terminal", to: { box: "7b" } });
  expect(pigeon.sent.splice(0)).toHaveLength(1); // the answer to that
  await guri.bridges.receive("pigeon", { from: "7", id: "b", text: "I am back", to: { box: "7b" } });
  await later(guri, 1);
  expect(pigeon.sent).toMatchObject([{ to: { box: "7b" }, text: "ana named you in #terminal" }]);
});

test("checking new code with a copy of the data tells nobody", async () => {
  const guri = openOn();
  turnOn(guri);
  write(guri, "@emilia look");
  shut(guri);
  setSystemTime();
  now = undefined;
  await tryOut(guri.dir);
  await Bun.sleep(50);
  expect(pigeon.tried).toBe(0);
});
