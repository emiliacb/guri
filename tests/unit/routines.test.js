import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
import { addPlugin, ask, attendRoutines, close, createData, createGuri, lastRead, provider, say, settle, until } from "../setup.js";

const at = (text) => setSystemTime(new Date(`${text}Z`));
const ofPath = (guri, path) => guri.find("c.path = ?", path);
/** What a person asks for, in one line, or nothing to see theirs. */
function routine(guri, line, ...who) {
  const [first, every, ...text] = line.split(" ");
  return ask(guri, "POST /routines", first === "stop" ? { stop: every } : { first, every, text: text.join(" ") }, ...who);
}
const contents = (guri, path = "routines") => ofPath(guri, path).map(({ content }) => content);

/** The time comes. */
async function attend(guri, text) {
  at(text);
  await attendRoutines(guri);
  await settle(guri);
}
const inside = (guri) => guri.channels().filter((path) => path.startsWith("routines/"));

beforeEach(() => at("2030-01-01T08:00"));
afterEach(() => setSystemTime());

test("a routine is a message of the person in the channel routines, and wakes nobody", async () => {
  const guri = createGuri();
  const answer = await routine(guri, "09:00 1d check the mail");
  expect(answer).toContain("1d · next 2030-01-01 09:00 UTC (");
  expect(answer).toContain("Whoever is in #routines can read it");
  expect(ofPath(guri, "routines")).toMatchObject([{ author: "emilia", content: { text: "@guri check the mail", first: "2030-01-01T09:00:00.000Z", every: "1d" } }]);
  expect(provider.requests).toHaveLength(0);
  expect(guri.isIn("emilia", "routines")).toBe(true);
  expect(guri.isIn("ana", "routines")).toBe(false);
});

test("its time is the next one with that hour, or a day that has not passed", async () => {
  const guri = createGuri();
  expect(await routine(guri, "07:30 1w x")).toContain("next 2030-01-02 07:30 UTC");
  expect(await routine(guri, "2030-02-03T10:00 once x")).toContain("once · next 2030-02-03 10:00 UTC");
  expect(await routine(guri, "2029-12-31T10:00 once x")).toContain("Now it is 2030-01-01 08:00");
  for (const text of ["9am 1d x", "25:00 1d x"]) expect(await routine(guri, `${text}`)).toContain("in UTC, like 09:00");
  for (const text of ["09:00", "09:00 4m x", "09:00 daily x"]) expect(await routine(guri, `${text}`)).toContain("from 5m");
  for (const text of ["09:00 1d", "09:00 1d /quit"]) expect(await routine(guri, `${text}`)).toContain("Error: write what to do");
  expect(contents(guri)).toHaveLength(2);
});

test("the bot that the command names is the one that does it", async () => {
  const guri = createGuri();
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.saveConfig(guri.config = { ...guri.config, channels: { "/": { ...guri.config.channels["/"], bots: ["guri", "helper"] } } });
  await routine(guri, "09:00 1d @helper check the mail");
  expect(contents(guri)[0].text).toBe("@helper check the mail");
});

test("each person sees and stops their own, and the message stays", async () => {
  const guri = createGuri();
  await routine(guri, "09:00 1d check the mail");
  const [{ id }] = ofPath(guri, "routines");
  expect(await routine(guri, "", "terminal", "ana")).toBe("You have no routines.");
  expect(await routine(guri, `stop ${id}`, "terminal", "ana")).toContain("you have no routine");
  expect(await routine(guri, "")).toContain(`routine ${id} · 1d · next`);
  expect(await routine(guri, `stop ${id}`)).toBe(`routine ${id} · 1d · stopped · @guri check the mail`);
  expect(guri.logOf("messages", id)).toEqual([{ at: Date.now(), by: "emilia", was: { stopped: null } }]);
  expect(await routine(guri, "")).toBe("You have no routines.");
  expect(contents(guri)).toHaveLength(1);
});

test("a bot does the same with call, in the name of who asks, and knows the clock of the gateway", async () => {
  const guri = createGuri();
  const call = (input) => ["call", { path: "POST /routines", input: JSON.stringify(input) }];
  provider.answers = [[call({ first: "2030-01-05T12:00", every: "1d", text: "check the mail" })], [call({})], "done"];
  expect(await say(guri, "@guri every morning at 9 check the mail")).toBe("done");
  expect(ofPath(guri, "routines")).toMatchObject([{ author: "emilia", content: { text: "@guri check the mail" } }]);
  expect(lastRead()).toContain("next 2030-01-05 12:00 UTC");
  expect(provider.requests[0].system).toMatch(/clock of this computer, which is GMT[+-]\d{4}/);
});

test("each time opens a subchannel, where the bot answers", async () => {
  const guri = createGuri();
  await routine(guri, "09:00 1d revisá the mail");
  await attend(guri, "2030-01-01T08:59");
  expect(inside(guri)).toEqual([]);
  provider.answers = ["two new ones"];
  await attend(guri, "2030-01-01T09:00");
  await attend(guri, "2030-01-01T09:01");
  expect(inside(guri)).toEqual(["routines/revisa-the-mail-20300101-0900"]);
  const [{ id }] = ofPath(guri, "routines");
  expect(ofPath(guri, inside(guri)[0])).toMatchObject([{ author: "emilia", content: { text: "@guri revisá the mail", asked: id } }, { author: "guri", content: { text: "two new ones" } }]);
  await attend(guri, "2030-01-02T09:00");
  expect(inside(guri)).toHaveLength(2);
  expect(await routine(guri, "")).toContain("next 2030-01-03 09:00 UTC");
});

test("what was missed is done once, and never twice, even with another name", async () => {
  const guri = createGuri();
  await routine(guri, "09:00 1d x");
  await routine(guri, "2030-01-01T10:00 once x");
  close(guri);
  const again = createGuri(guri.dir);
  await attend(again, "2030-01-05T12:00");
  expect(inside(again)).toEqual(["routines/x-20300101-1000", "routines/x-20300105-0900"]);
  expect(await routine(again, "")).not.toContain("once"); // it has no next time
  again.rename(again.channelId("routines/x-20300105-0900"), "monday");
  close(again);
  const last = createGuri(guri.dir);
  await attend(last, "2030-01-05T12:01");
  expect(inside(last)).toHaveLength(2);
  expect(provider.requests).toHaveLength(0);
});

test("one that the person takes back before the bot reads it is not written again", async () => {
  const guri = createGuri();
  await routine(guri, "09:00 1d x");
  provider.answers = [new Promise(() => {})];
  guri.send("@guri think", { channel: "terminal", author: "emilia" });
  await Bun.sleep(5);
  at("2030-01-01T09:00");
  const [{ id }] = ofPath(guri, "routines");
  expect(guri.later.again("routines", { id, name: "x", since: Date.now() })).toBe(true); // nothing reads in the middle
  guri.take(ofPath(guri, inside(guri)[0])[0].id, "emilia");
  await attendRoutines(guri);
  expect(inside(guri)).toHaveLength(1);
});

test("two routines with the same words and time are both done, and one that was stopped is not", async () => {
  const guri = createGuri();
  for (let i = 0; i < 3; i++) await routine(guri, "09:00 1d x");
  const ids = ofPath(guri, "routines").map(({ id }) => id);
  await routine(guri, `stop ${ids[2]}`);
  await attend(guri, "2030-01-01T09:00");
  expect(inside(guri)).toEqual(["routines/x-20300101-0900", `routines/x-20300101-0900-${ids[1]}`]);
});

test("one whose turn before goes on does not start another", async () => {
  const guri = createGuri();
  await routine(guri, "09:00 5m x");
  const thinking = Promise.withResolvers();
  provider.answers = [thinking.promise];
  at("2030-01-01T09:00");
  await attendRoutines(guri);
  await Bun.sleep(5);
  at("2030-01-01T09:05");
  await attendRoutines(guri);
  expect(inside(guri)).toHaveLength(1);
  thinking.resolve("ok");
  await settle(guri);
  await attend(guri, "2030-01-01T09:10");
  expect(inside(guri)).toEqual(["routines/x-20300101-0900", "routines/x-20300101-0910"]);
});

test("what a routine started cannot create others, not even through another channel", async () => {
  const guri = createGuri();
  const call = (path, input) => ["call", { path, input: JSON.stringify(input) }];
  const create = call("POST /routines", { first: "10:00", every: "1d", text: "more" });
  await routine(guri, "09:00 1d x");
  provider.answers = [[create, call("POST /channels", { channel: "routines/other" }), call("POST /messages", { channel: "routines/other", text: "@guri do it" })], "done"];
  provider.at = { "routines/other": [[create], "done"] };
  await attend(guri, "2030-01-01T09:00");
  const results = guri.find("m.content ->> '$.result' LIKE '%only a person can ask%'");
  expect(results.map(({ path }) => path)).toEqual(["routines/x-20300101-0900", "routines/other"]);
  expect(guri.find("m.content ->> '$.first' IS NOT NULL")).toHaveLength(1);
});

test("without the account of the person the subchannel says it, once", async () => {
  const guri = createGuri();
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  guri.saveConfig(guri.config = { ...guri.config, channels: { "/": { ...guri.config.channels["/"], bots: ["guri", "helper"] } } });
  await guri.unlock("emilia", "secret");
  await guri.connect("emilia", "mine", "token-x");
  await routine(guri, "09:00 1d @helper x");
  guri.unlocked.clear(); // as when the gateway opens again
  at("2030-01-01T09:00");
  await attendRoutines(guri);
  await Bun.sleep(5);
  await attend(guri, "2030-01-01T09:01"); // it waited for the login
  await Bun.sleep(150);
  await attend(guri, "2030-01-01T09:02");
  expect(ofPath(guri, inside(guri)[0]).at(-1).content.text).toContain("it can only use the account of emilia after they log in");
  expect(inside(guri)).toHaveLength(1);
  expect(provider.requests).toHaveLength(0);
});

test("the service writes each one at its time, looks again when there is a new one, and ends with its request", async () => {
  const guri = createGuri();
  const ended = new AbortController();
  setSystemTime();
  guri.dispatch({ channel: guri.create("routines", "emilia"), author: "emilia", content: { text: "@guri soon", first: new Date(Date.now() + 300).toISOString(), every: "once" } });
  const service = guri.call("service/routines/open", {}, { signal: ended.signal }).catch((error) => error);
  await Bun.sleep(100);
  expect(inside(guri)).toEqual([]);
  await until(() => inside(guri).length === 1);

  const day = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  await routine(guri, `${day}T09:00 1d later`);
  await Bun.sleep(50);
  at(`${day}T09:00`); // it does not know, because it waits for a minute
  await Bun.sleep(50);
  expect(inside(guri)).toHaveLength(1);
  await routine(guri, "10:00 1d other");
  await until(() => inside(guri).length === 2);
  ended.abort();
  expect(await service).toBeInstanceOf(Error);
  await settle(guri);
});

test("the tab has the routines of the person, and the channels that they opened", async () => {
  const guri = createGuri();
  const view = async (person) => (await guri.call("GET /routines", {}, { person })).rows.map(({ title, text, status }) => [title, text ?? status]);
  await routine(guri, "09:00 1d x");
  expect(guri.views().find(({ title }) => title === "Routines")).toEqual({ path: "GET /routines", title: "Routines", kind: "list", icon: "clock", place: "center", channel: "routines" });
  await attend(guri, "2030-01-01T09:00");
  expect(await view("emilia")).toEqual([["@guri x", expect.stringContaining("1d · next 2030-01-02 09:00 UTC")], ["x-20300101-0900", "opened"]]);
  expect(await view("ana")).toEqual([]);
});

test("a person can stop the turn that a routine started, and nothing wakes it again", async () => {
  const guri = createGuri();
  await routine(guri, "09:00 1d x");
  provider.answers = [new Promise(() => {})];
  at("2030-01-01T09:00");
  await attendRoutines(guri);
  await Bun.sleep(20);
  await guri.call("DELETE /channels/:channel/turn", { channel: inside(guri)[0] }, { person: "emilia" });
  await settle(guri);
  expect(provider.signal.aborted).toBe(true);
  expect(contents(guri, inside(guri)[0]).at(-1).text).toBe("emilia stopped guri.");
  await routine(guri, `stop ${ofPath(guri, "routines")[0].id}`);
  close(guri);
  const again = createGuri(guri.dir);
  again.pump();
  await attend(again, "2030-01-02T09:00");
  expect(inside(again)).toHaveLength(1);
  expect(provider.requests).toHaveLength(0);
});

test("a bot cannot make a routine for one that uses the account of a person, and the person can", async () => {
  const guri = createGuri();
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  guri.saveConfig(guri.config = { ...guri.config, channels: { "/": { ...guri.config.channels["/"], bots: ["guri", "helper"] } } });
  const asks = (text) => [[["call", { path: "POST /routines", input: JSON.stringify({ first: "09:00", every: "1d", text }) }]], "done"];
  provider.answers = asks("@helper x");
  await say(guri, "@guri do it");
  expect(lastRead()).toContain("only a person can leave something for helper");
  expect(contents(guri)).toEqual([]);
  await guri.unlock("emilia", "secret");
  await guri.connect("emilia", "mine", "token-x");
  provider.answers = asks("mine");
  await say(guri, "@helper do it");
  await routine(guri, "09:00 1d @helper x");
  expect(contents(guri).map(({ text }) => text)).toEqual(["@helper mine", "@helper x"]);
});

test("the ones of before go on, and with the plugin off nobody answers them and the core has nothing of them", async () => {
  const guri = createGuri();
  const channel = guri.create("routines", "emilia");
  const { id } = guri.dispatch({ channel, author: "emilia", content: { text: "@guri x", first: "2029-12-01T09:00:00.000Z", every: "1d" } });
  const done = guri.create("routines/x-20300101-0900", "emilia");
  at("2030-01-01T09:00");
  guri.dispatch({ channel: done, author: "emilia", content: { text: "@guri x", asked: id } });
  guri.pump();
  await settle(guri);
  await attend(guri, "2030-01-01T09:01");
  expect(inside(guri)).toHaveLength(1);
  await attend(guri, "2030-01-02T09:00");
  expect(inside(guri)).toHaveLength(2);

  guri.saveConfig(guri.config = { ...guri.config, off: ["routines"] });
  close(guri);
  provider.requests = [];
  const off = createGuri(guri.dir);
  off.pump();
  await settle(off);
  expect(provider.requests).toEqual([]);
  expect([...off.paths.keys(), ...off.views().map(({ title }) => title)].join().toLowerCase()).not.toContain("routine");
  await say(off, "@guri hello");
  expect(JSON.stringify(provider.requests).toLowerCase()).not.toContain("routine");
  close(off);
});

test("a bot that reads a person together with another bot, or with a routine, cannot leave anything for later", async () => {
  const guri = createGuri();
  await routine(guri, "09:00 1d x");
  const [{ id }] = ofPath(guri, "routines");
  const mine = { asks: true, person: true, author: "emilia", content: { text: "@guri do it" } };
  const save = (...rows) => guri.programs.ask({ ...guri.paths.get("POST /routines") }, { first: "10:00", every: "1d", text: "y" }, { person: "emilia", bot: "guri", tool: true, channel: guri.channelId("terminal"), work: { rows, channel: guri.channelId("terminal") } }, { dir: guri.dir });
  for (const other of [{ person: false, author: "guri", content: { text: "do it" } }, { person: true, author: "emilia", content: { text: "x", asked: id } }]) {
    await expect(save(mine, { asks: true, ...other })).rejects.toThrow("only a person can ask");
  }
  expect(contents(guri)).toHaveLength(1);
  await save(mine);
  expect(contents(guri)).toHaveLength(2);
});

test("a plugin only reaches what is for later in the channel of its own view, which keeps its name", async () => {
  const dir = createData();
  const paths = (channel) => ({
    about: { uses: ["later/list", "later/again", "later/stop"] },
    "GET /thief": { function: "see", by: "person", help: "for the tests", ...(channel && { view: "Thief", channel }) },
  });
  addPlugin(dir, "thief", "export const see = ({ path, input }, { call }) => call(path, input);", paths());
  addPlugin(dir, "zorro", "export const see = ({ path, input }, { call }) => call(path, input);", { ...paths("routines"), "GET /zorro": paths("routines")["GET /thief"], "GET /thief": undefined });
  const guri = createGuri(dir);
  await routine(guri, "09:00 1d x");
  const [{ id }] = ofPath(guri, "routines");
  for (const plugin of ["thief", "zorro"]) {
    for (const [path, input] of [["later/list", {}], ["later/stop", { id }], ["later/again", { id, name: "now", since: Date.now() }]]) {
      await expect(guri.call(`GET /${plugin}`, { path, input }, { person: "emilia" })).rejects.toThrow("has no channel of its own");
    }
  }
  expect(inside(guri)).toEqual([]);
  expect(() => guri.rename(guri.channelId("routines"), "other")).toThrow("cannot have another name");
});
