/** What a person asked for and did not end well stays in its channel. */
import { afterEach, expect, setSystemTime, test } from "bun:test";
import { Fatal } from "../../src/guri.js";
import { seenBy } from "../../src/rows.js";
import { addRoutine, attendRoutines, createGuri, lastRead, provider, say, settle, until } from "../setup.js";

afterEach(() => setSystemTime());
const failures = (guri, path = "terminal") => guri.find("c.path = ? AND m.content ->> '$.failed' AND m.content ->> '$.system'", path);

test("a bot that cannot finish says it as the system, and goes on with the next thing", async () => {
  const guri = createGuri();
  provider.answers = [new Fatal("no money left"), "fine"];
  expect(await say(guri, "@guri do it", "guri/emilia")).toBe("guri could not finish: no money left");
  expect(failures(guri, "guri/emilia")).toMatchObject([{ author: "guri", content: { system: true, failed: true } }]);
  expect(guri.attention.unseen("emilia").get(guri.channelId("guri/emilia"))).toBe(1);
  expect(await say(guri, "again", "guri/emilia")).toBe("fine");
  expect(lastRead()).toContain("[system in guri/emilia, ");
});

test("a try that is not the last one leaves nothing in the channel", async () => {
  const guri = createGuri();
  const notices = [];
  guri.onNotice = (_, text) => notices.push(text);
  provider.answers = [new Error("no wind")];
  guri.send("@guri do it", { channel: "terminal", author: "emilia" });
  await Bun.sleep(50);
  expect(notices).toEqual(["guri failed in terminal, retrying: no wind"]);
  expect(failures(guri)).toEqual([]);
  [...guri.turns.values()][0].stop.abort("emilia");
  await settle(guri);
  expect(failures(guri)).toMatchObject([{ content: { text: "emilia stopped guri.", by: "emilia" } }]);
});

test("a routine that fails says it once for each time, and does not end what a bot is doing", async () => {
  setSystemTime(new Date("2030-01-01T08:00Z"));
  const guri = createGuri();
  await addRoutine(guri, { first: "09:00" });
  const answer = Promise.withResolvers();
  provider.answers = [answer.promise];
  guri.send("@guri something long", { channel: "terminal", author: "emilia" });
  const { create } = guri;
  guri.create = () => { throw new Error("the disk is full"); };
  for (const time of ["2030-01-01T09:00Z", "2030-01-01T09:01Z", "2030-01-02T09:00Z"]) {
    setSystemTime(new Date(time));
    await attendRoutines(guri);
  }
  guri.create = create;
  expect(failures(guri, "routines").map(({ author, content }) => [author, content.text])).toEqual(Array(2).fill(["guri", expect.stringContaining("failed: the disk is full")]));
  answer.resolve("it goes on");
  await settle(guri);
  expect(guri.find("c.path = 'terminal'").at(-1).content.text).toBe("it goes on");
});

test("agents that name each other stop and say it, also if they use tools, and go on when a person writes", async () => {
  const guri = createGuri();
  const others = ["helper", "third"];
  for (const name of others) guri.saveAgent({ name, model: "sonnet", password: null });
  guri.config.defaults.bots = ["guri", ...others];
  guri.saveConfig(guri.config);
  const turns = () => guri.find("c.path = 'terminal' AND m.content ->> '$.text' LIKE '@%'").filter(({ person }) => !person).length;
  for (const tools of [[], [[["read", {}]]]]) {
    const before = [turns(), failures(guri).length];
    let i = 0;
    provider.at.terminal = { shift: () => [...tools, i++ % (2 * (tools.length + 1)) < tools.length + 1 ? "@helper no" : "@guri yes"][(i - 1) % (tools.length + 1)] };
    await say(guri, "@guri talk to helper");
    expect([turns() - before[0], failures(guri).length - before[1]]).toEqual([21, 1]);
  }
  expect(failures(guri).at(-1).content.text).toBe("20 turns of agents led to this one. Write to them if they have to go on");

  const before = turns();
  provider.at.terminal = { shift: () => "@guri @helper @third go" };
  await say(guri, "@guri talk to both");
  expect(turns() - before).toBeLessThan(100);
});

test("a screen gets the mark of a failure with its message and in the row of the channel, until it is seen", async () => {
  const guri = createGuri();
  provider.answers = [new Fatal("no money")];
  await say(guri, "@guri hello");
  const see = (person) => seenBy(guri, person);
  const row = (person) => see(person).rows.channel.find(({ path }) => path === "terminal");
  expect(see("emilia").messages("TRUE").at(-1)).toMatchObject({ content: { system: true, failed: true } });
  expect([row("emilia").unseen, row("emilia").failed, row("ana").failed]).toEqual([1, 1, 1]);
  guri.attention.see("emilia", guri.channelId("terminal"), guri.lastId());
  expect([row("emilia").failed, row("ana").failed]).toEqual([0, 1]);
});

test("a routine that breaks is kept, does not stop the others, and is tried again", async () => {
  const guri = createGuri();
  for (const text of ["one", "two"]) await addRoutine(guri, { first: "2030-01-01T09:00", text });
  const { again } = guri.later;
  let broken = true;
  guri.later.again = (plugin, input) => {
    if (broken && input.name === "one") throw new TypeError("a bug");
    return again(plugin, input);
  };
  const attend = async (text) => {
    setSystemTime(new Date(`${text}Z`));
    await attendRoutines(guri);
    await settle(guri);
    return guri.channels().filter((path) => path.startsWith("routines/")).sort();
  };
  expect(await attend("2030-01-01T09:00")).toEqual(["routines/two"]);
  expect(guri.errors.all()).toMatchObject([{ path: "later/again", text: "a bug" }]);
  broken = false;
  expect(await attend("2030-01-01T09:01")).toEqual(["routines/one", "routines/two"]);
});

test("a model that answers in a wrong shape is said, and not left as an empty message", async () => {
  const guri = createGuri();
  for (const answer of [{ content: "hello", stop: "end_turn" }, { content: [{ type: "text", content: "hello" }], stop: "end_turn" }]) {
    provider.answers = [answer];
    expect(await say(guri, "@guri do it", "guri/emilia")).toContain("could not finish: the plugin of");
  }
});

test("a turn that breaks in guri itself leaves its place, and the bot answers there after", async () => {
  const guri = createGuri();
  const { accessOf } = guri.sessions;
  const waits = [];
  guri.bridges.pause = async (ms) => { waits.push(ms); };
  provider.answers = ["here"];
  guri.send("@guri hello", { channel: "terminal", author: "emilia" }); // its turn begins after this
  guri.sessions.accessOf = () => {
    Object.assign(guri.sessions, { accessOf });
    throw new TypeError("a bug");
  };
  await settle(guri);
  await until(() => !guri.turns.size && guri.find("m.author = 'guri'").some(({ content }) => content.text === "here"));
  expect([waits, guri.turns.size]).toEqual([[5_000], 0]);
  expect(guri.errors.all()).toMatchObject([{ name: "TypeError", agent: "guri", count: 1 }]);
});
