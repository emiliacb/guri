/** How a person is told of what no screen of theirs has seen, in a bridge and in a browser that is closed. The clock is the one of the test. */
import { afterEach, expect, setSystemTime, test } from "bun:test";
import { tryOut } from "../../src/gateway.js";
import { Fatal } from "../../src/guri.js";
import { PASSWORD, addPlugin, close, createData, createGuri, provider, say, settle, until } from "../setup.js";

const SEND = "bridge/pigeon/send";
const AWAY = "PUT /agents/:name/away";
const PUSH = "PUT /sessions/current/push";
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
  globalThis.pigeon = pigeon = { sent: [], tried: 0, fail() {}, told: [], tell(one) { pigeon.told.push(one); return {}; } };
  addPlugin(dir, "pigeon", "export const send = (message) => { pigeon.tried++; pigeon.fail(message); pigeon.sent.push(message); }; export const open = () => {}; export const key = () => ({ key: \"a key\" }); export const tell = ({ to, title, ...about }) => { if (to.box === \"bad\") return { gone: true }; return title ? pigeon.tell({ to, title, ...about }) : {}; };", {
    [SEND]: { function: "send", help: "is for the tests", hours },
    "pigeon/ui/key": { function: "key", help: "is for the tests" },
    "pigeon/ui/tell": { function: "tell", help: "is for the tests" },
  });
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
  expect(pigeon.sent).toEqual([{ to: { box: "7" }, text: "guri answered in guri/trip", id: `away-emilia-${guri.lastId()}` }]);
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

test("each message is told, however many came in the same hour", async () => {
  const guri = openOn();
  turnOn(guri);
  await later(guri, 60);
  for (let i = 0; i < 12; i++) {
    write(guri, "@emilia look");
    await later(guri, 60);
  }
  expect(texts()).toEqual(Array(12).fill("ana named you in #terminal"));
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

/** A session of a person in a browser that is closed. `put` is what its page says to the gateway. */
async function browserOf(guri, person = "emilia") {
  await guri.sessions.open({ name: person, password: PASSWORD, device: "a test" }, "1.1.1.1");
  const id = guri.sql("SELECT max(id) AS id FROM sessions")[0].id;
  const who = { person, screen: { id } };
  return {
    id,
    put: async (box, more) => (await guri.call(PUSH, { ui: "pigeon", ...(box && { to: { box } }), ...more }, who)).on,
    isOn: async () => (await guri.call("GET /sessions/current/push", { ui: "pigeon" }, who)).on,
    end: () => guri.sessions.close(person, { id }),
    told: () => JSON.parse(guri.sql("SELECT push FROM sessions WHERE id = ?", id)[0].push)?.told,
  };
}
const boxes = () => pigeon.told.splice(0).map(({ to, title }) => `${to.box}: ${title}`);

test("a browser is told of who and where, only from the press on, and nothing of what they said", async () => {
  const guri = openOn();
  const one = await browserOf(guri);
  write(guri, "@emilia before");
  await later(guri, 60);
  expect([await one.isOn(), await one.put("a"), await one.isOn()]).toEqual([false, false, false]); // entering turns nothing on
  expect(await one.put("a", { press: true })).toBe(true);
  expect(await guri.call("GET /sessions/current/push", { ui: "pigeon" }, { person: "emilia", screen: one })).toEqual({ key: "a key", on: true });
  await later(guri, 60);
  expect(boxes()).toEqual([]);
  write(guri, "@emilia the SECRET");
  const { id, channel } = write(guri, "nothing for her") && write(guri, "@emilia more");
  await later(guri, 1);
  expect(pigeon.told).toEqual([{ to: { box: "a" }, title: "2 new messages in #terminal", name: "#terminal", channel, message: id }]);
  await later(guri, 3_600);
  expect(boxes()).toHaveLength(1);
  expect(texts()).toEqual([]); // the bridge is another choice
  expect(await one.put()).toBe(false);
  write(guri, "@emilia after");
  await later(guri, 60);
  expect(boxes()).toEqual([]);
});

test("a browser is told at once with no screen open, after a minute with another one, and soon if only its own seems open", async () => {
  const guri = openOn();
  const one = await browserOf(guri);
  await one.put("a", { press: true });
  await later(guri, 60);
  let open = [];
  guri.screens = (person) => person === "emilia" ? open : [];
  const waits = async (...sessions) => {
    open = sessions.map((session) => ({ session }));
    write(guri, "@emilia look");
    for (let seconds = 0; seconds < 70; seconds++) {
      await later(guri, seconds && 1);
      if (boxes().length) return seconds;
    }
  };
  expect([await waits(), await waits(one.id), await waits(one.id + 1), await waits(one.id, one.id + 1)]).toEqual([0, 10, 60, 60]);

  const seen = write(guri, "@emilia seen");
  guri.attention.see("emilia", seen.channel, seen.id);
  guri.call("PUT /channels/:channel/subscription", { channel: "terminal", level: "nothing" }, { person: "emilia" });
  write(guri, "@emilia muted");
  await later(guri, 100);
  expect(boxes()).toEqual([]);
  guri.call("PUT /channels/:channel/subscription", { channel: "terminal", level: "" }, { person: "emilia" });
  open = [];
  write(guri, "@emilia closed just now");
  guri.attention.away.left("emilia");
  await later(guri, 5);
  expect(boxes()).toEqual([]);
  await later(guri, 6);
  expect(boxes()).toHaveLength(1);
});

test("each browser goes on its own: one that fails is tried again, one that is gone ends, and a restart repeats nothing", async () => {
  const guri = openOn();
  const [one, two, three] = [await browserOf(guri), await browserOf(guri), await browserOf(guri)];
  for (const [box, browser] of Object.entries({ a: one, b: two, c: three })) await browser.put(box, { press: true });
  await later(guri, 60);
  const { tell } = pigeon;
  pigeon.tell = (message) => {
    if (message.to.box === "a") return { gone: true };
    if (message.to.box === "b") throw new Error("no wind");
    return tell(message);
  };
  write(guri, "@emilia look");
  await later(guri, 0);
  expect([boxes(), await one.isOn(), await two.isOn()]).toEqual([["c: ana named you in #terminal"], false, true]);
  pigeon.tell = () => { throw new Fatal("it is too big"); };
  await later(guri, 2);
  pigeon.tell = tell;
  await later(guri, 600);
  expect([boxes(), await two.isOn()]).toEqual([[], true]); // that message is lost, and not the next ones
  write(guri, "@emilia again");
  shut(guri);
  const again = openOn(guri.dir, { links: false });
  await later(again, 11);
  expect(boxes().sort()).toEqual(["b: ana named you in #terminal", "c: ana named you in #terminal"]);
  shut(again);
  await later(openOn(guri.dir, { links: false }), 60);
  expect(boxes()).toEqual([]);
});

test("one that is gone does not end the one that its page gave meanwhile", async () => {
  const guri = openOn();
  const one = await browserOf(guri);
  await one.put("a", { press: true });
  await later(guri, 60);
  pigeon.tell = async ({ to }) => { await one.put("new"); return { gone: to.box === "a" }; };
  write(guri, "@emilia look");
  await later(guri, 0);
  expect(await one.isOn()).toBe(true);
});

test("it ends with the session: a log out, a new password, a person who is removed and 30 days without being used", async () => {
  const guri = openOn();
  const [one, two, three, four] = [await browserOf(guri), await browserOf(guri), await browserOf(guri), await browserOf(guri, "ana")];
  for (const [box, browser] of Object.entries({ a: one, b: two, c: three, d: four })) await browser.put(box, { press: true });
  await later(guri, 60);
  const tells = async () => {
    write(guri, "@emilia look");
    write(guri, "@ana look", "terminal", "emilia");
    await later(guri, 1);
    return boxes().map((text) => text[0]).sort().join("");
  };
  expect(await tells()).toBe("abcd");
  one.end();
  expect(await tells()).toBe("bcd");
  guri.sql("UPDATE sessions SET used = ? WHERE id = ?", now - 31 * 24 * 3_600_000, two.id);
  expect(await tells()).toBe("cd");
  await guri.sessions.setPassword("emilia", { password: "another long password", old: PASSWORD }, { person: "emilia", screen: { id: -1 }, address: "1.1.1.1" });
  expect(await tells()).toBe("d");
  guri.sessions.close("ana", {});
  expect(await tells()).toBe("");
});

test("a browser is of who is in it: it follows its person to another session, and ends with anybody else", async () => {
  const guri = openOn();
  const [old, fresh, ana] = [await browserOf(guri), await browserOf(guri), await browserOf(guri, "ana")];
  await old.put("a", { press: true });
  const first = write(guri, "@emilia look").id;
  write(guri, "@emilia look");
  expect(await fresh.put("a")).toBe(true);
  expect([await old.isOn(), fresh.told()]).toEqual([false, first - 1]);
  expect(await fresh.put("b")).toBe(true); // the browser changed it
  expect(fresh.told()).toBe(first - 1);

  expect(await ana.put("b", { message: first })).toBe(false); // an old tab of somebody else
  expect([await fresh.isOn(), fresh.told()]).toEqual([true, first - 1]);
  expect(await old.put("b", { message: first })).toBe(true); // a notice that a page showed
  expect([await fresh.isOn(), old.told()]).toEqual([false, first]);
  await old.put("b", { message: first - 1 });
  expect(old.told()).toBe(first);
  await old.put("b", { message: 1e9 });
  expect(old.told()).toBe(guri.lastId());
  await later(guri, 60);
  expect(boxes()).toEqual([]);

  expect(await ana.put("b")).toBe(false); // an old tab that loads again
  expect(await old.isOn()).toBe(true);
  expect(await ana.put("b", { login: true })).toBe(false);
  expect([await old.isOn(), await ana.isOn()]).toEqual([false, false]);
  await old.put("b", { press: true });
  expect(await ana.put("b", { press: true })).toBe(true);
  expect(await old.isOn()).toBe(false);
  await old.put("c", { press: true });
  expect(await old.put("b")).toBe(false); // it has one of its own, and that one is of ana
  expect([await ana.isOn(), await old.isOn()]).toEqual([true, true]);
});

test("what no browser can be is refused, and nothing is saved", async () => {
  const guri = openOn();
  const one = await browserOf(guri);
  await expect(one.put("bad", { press: true })).rejects.toThrow("does not know the push service");
  await expect(one.put("a".repeat(2_000), { press: true })).rejects.toThrow("too long");
  await expect(one.put("a", { press: true, ui: "raven" })).rejects.toThrow("raven cannot be told");
  expect(await one.isOn()).toBe(false);
});
