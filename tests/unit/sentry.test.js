/** The errors of Sentry for the people, against a false one. */
import { afterAll, beforeEach, expect, spyOn, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { client, createGateway } from "../setup.js";
import { KEY, SCOPES, eventOf, issueOf, useSentry } from "../sentry.js";
const { cursorIn, homeOf, regionOf } = await import("../../plugins/sentry/client.js"); // after setup.js, which is what "guri" is for a plugin
const { attend, view } = await import("../../plugins/sentry/view.js"); // after setup.js, which is what "guri" is for a plugin

const guri = createGateway();
const fake = useSentry(guri);
const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
afterAll(() => {
  fake.close();
  guri.close();
});

let keys = 0;
/** Another key each time, so nothing that was kept is of the test before. */
async function connect(who = emilia, scopes = SCOPES) {
  const key = `${KEY}-${++keys}`;
  fake.keys[key] = scopes;
  await who.ask("PUT /sentry/account", { key });
  await who.ask("PUT /sentry/shown", {});
  return key;
}
const titles = ({ rows }) => rows.map(({ title }) => title);
const rowOf = ({ rows }, id) => rows.find((row) => row.id === id);
const press = (who, { actions: [{ path, input }] }) => {
  const { issue } = input;
  return who.ask(path.replace(":issue", issue), input);
};

beforeEach(() => {
  Object.assign(fake, { issues: [issueOf(1), issueOf(2)], events: {}, requests: [], organizations: ["acme"], allowed: Infinity, windowMs: 1_000, cut: false, slow: 0, fails: undefined, used: new Map() });
});

test("the screens that show the errors ask for them each minute, until the gateway closes", async () => {
  await view({}, { call: async () => ({}) });
  const stop = new AbortController();
  const [waits, calls] = [[], []];
  const sleep = spyOn(Bun, "sleep").mockImplementation(async (ms) => { if (waits.push(ms) === 2) stop.abort(); });
  await attend({}, { signal: stop.signal, call: async (path, input) => { calls.push([path, input.path]); throw new Error("no"); } });
  sleep.mockRestore();
  expect([waits, calls]).toEqual([[60_000, 60_000], [["view/refresh", "GET /sentry"], ["view/refresh", "GET /sentry"]]]);
});

test("it is off until the owner turns it on", async () => {
  const { sentry, ...plugins } = guri.config.plugins;
  guri.opened = { ...guri.config, plugins };
  guri.readPaths();
  expect(guri.views().map(({ title }) => title)).not.toContain("Errors");
  await expect(emilia.ask("GET /sentry")).rejects.toThrow("there is no GET /sentry");
  expect([...guri.paths.values()].filter(({ plugin }) => plugin === "sentry")).toEqual([]);
  expect(JSON.stringify(await emilia.ask("GET /settings"))).not.toContain("channel.sentry");
  expect(fake.requests).toEqual([]);
  guri.opened = guri.config;
  guri.readPaths();
  expect(guri.views()).toContainEqual(expect.objectContaining({ path: "GET /sentry", title: "Errors", place: "center" }));
});

test("without a key it says how to get one, and asks Sentry for nothing", async () => {
  expect(titles(await emilia.ask("GET /sentry"))).toEqual(["1. Create a personal token in Sentry", "2. Give it to guri", "3. Come back here"]);
  expect(fake.requests).toEqual([]);
});

test("a key is tried before it is kept, and no error has it", async () => {
  const give = (key, organization) => emilia.ask("PUT /sentry/account", { key, organization }).catch((error) => error);
  const wrong = await give("sntryu_NOT-A-KEY");
  expect([wrong.message, wrong.status]).toEqual(["Sentry does not take your key: it is wrong, it expired or somebody took it away. Give another one in Accounts of the settings", 400]);
  fake.keys.small = ["event:read"];
  expect((await give("small")).message).toContain("That key needs org:read");
  fake.organizations = ["acme", "other"];
  expect((await give(KEY)).message).toBe("Write the organization too. That key is for acme, other");
  expect((await give(KEY, "third")).message).toBe("That key is not for third. It is for acme, other");
  expect(rowOf(await emilia.ask("GET /sentry"), "make")).toBeDefined();
  expect((await give(KEY, "other")).text).toBe("Connected. The errors of other are in Errors.");
});

test("the key is only sealed, and only of its person", async () => {
  const key = await connect();
  const { sections } = await emilia.ask("GET /settings");
  const option = sections.flatMap(({ groups }) => groups).flatMap(({ options }) => options).find(({ name }) => name === "sentry.key");
  expect(option).toMatchObject({ type: "secret", value: true });
  for (const file of ["config.json", "chat.db", "chat.db-wal"]) expect(readFileSync(join(guri.dir, file), "latin1")).not.toContain(key);
  expect(JSON.stringify(sections)).not.toContain(key);
  expect(rowOf(await ana.ask("GET /sentry"), "make")).toBeDefined();
});

test("the open errors, the last ones to happen first", async () => {
  await connect();
  fake.issues = [issueOf(5, { minutes: 180 }), issueOf(3, { minutes: 2, count: "1204", project: "api", substatus: "regressed" }), issueOf(4, { status: "resolved" })];
  const { rows } = await emilia.ask("GET /sentry");
  expect(rows.map(({ title, text }) => [title, text])).toEqual([["TypeError: 3 is not a function", "it came back · api · 1,204 times · 2 min ago"], ["TypeError: 5 is not a function", "web · 3 times · 3 h ago"]]);
});

test("without errors it says so", async () => {
  await connect();
  fake.issues = [];
  expect(titles(await emilia.ask("GET /sentry"))).toEqual(["There are no open errors"]);
});

test("thousands are given by pages, and each page is one request", async () => {
  await connect();
  fake.issues = Array.from({ length: 2_350 }, (_, i) => issueOf(i + 1));
  const first = await emilia.ask("GET /sentry");
  expect([first.rows.length, rowOf(first, "first")]).toEqual([101, undefined]);
  await press(emilia, rowOf(first, "next"));
  const second = await emilia.ask("GET /sentry");
  expect([second.rows[0].title, second.rows.length]).toEqual(["TypeError: 101 is not a function", 102]);
  await emilia.ask("PUT /sentry/shown", { cursor: "0:2300:0" });
  expect(titles(await emilia.ask("GET /sentry")).slice(-2)).toEqual(["TypeError: 2350 is not a function", "Go back to the first ones"]);
  await press(emilia, rowOf(second, "first"));
  expect((await emilia.ask("GET /sentry")).rows[0].title).toBe("TypeError: 1 is not a function");
  expect(fake.requests.filter(({ path, query }) => path.endsWith("/issues/") && query.sort)).toHaveLength(4);
  expect(fake.requests.every(({ path }) => !path.includes("evil"))).toBe(true);
});

test("one error with its last event, and each session has its own open", async () => {
  await connect();
  const other = await client(guri).login("emilia");
  await press(emilia, (await emilia.ask("GET /sentry")).rows[0]);
  const { title, rows } = await emilia.ask("GET /sentry");
  expect(title).toBe("TypeError: 1 is not a function");
  expect(rows.filter(({ status }) => status === "Where it failed the last time").map((row) => [row.title, row.text])).toEqual([["TypeError", "card is undefined"], ["src/pay.js:42", "return card.token"], ["pages/checkout.js:88", "await charge(order)"]]);
  expect(rows.filter(({ status }) => status === "What to do").map((row) => row.title)).toEqual(["Ask @guri to solve it", "Resolve it", "Assign it"]);
  expect((await other.ask("GET /sentry")).title).toBe("Errors");
  await press(emilia, rows[0]);
  expect((await emilia.ask("GET /sentry")).title).toBe("Errors");
});

test("a long message is whole in its rows, and an event that is gone is said", async () => {
  await connect();
  const value = `the order ${"with many words ".repeat(12)}${"x".repeat(100)} ends`;
  fake.events = { 1: eventOf({ value }), 2: null };
  await emilia.ask("PUT /sentry/shown", { issue: "1" });
  const said = (await emilia.ask("GET /sentry")).rows.filter(({ id }) => id.startsWith("says "));
  expect(said.map(({ text }) => text).join("").replaceAll(" ", "")).toBe(value.replaceAll(" ", ""));
  expect(said.every(({ text }) => text.length <= 72)).toBe(true);
  await emilia.ask("PUT /sentry/shown", { issue: "2" });
  expect(titles(await emilia.ask("GET /sentry"))).toContain("Sentry does not have its last event anymore");
});

test("what moves a terminal does not arrive at a screen", async () => {
  await connect();
  const evil = "a\x1b[2Jb\x1b]52;c;eA==\x07c\u{202e}d";
  fake.issues = [issueOf(1, { title: evil })];
  fake.events = { 1: eventOf({ type: evil, value: evil, frames: [[evil, 1, evil, evil]], tags: [{ key: "environment", value: evil }] }) };
  const list = await emilia.ask("GET /sentry");
  await press(emilia, list.rows[0]);
  const one = await emilia.ask("GET /sentry");
  for (const { title, rows } of [list, one]) for (const text of [title, ...rows.flatMap((row) => [row.title, row.text ?? ""])]) expect(text).not.toMatch(/[\x00-\x1f\x7f-\x9f\u{202e}]/u);
});

test("a person resolves an error, opens it again and assigns it", async () => {
  await connect();
  await emilia.ask("PUT /sentry/shown", { issue: "1" });
  await press(emilia, rowOf(await emilia.ask("GET /sentry"), "resolve"));
  expect(fake.issues[0].status).toBe("resolved");
  await press(emilia, rowOf(await emilia.ask("GET /sentry"), "reopen"));
  expect(fake.issues[0].status).toBe("unresolved");
  await press(emilia, rowOf(await emilia.ask("GET /sentry"), "assign"));
  const choices = await emilia.ask("GET /sentry");
  expect(titles(choices)).toEqual(["Back to the error", "Ana García", "Bo"]);
  await press(emilia, rowOf(choices, "person 1"));
  expect(rowOf(await emilia.ask("GET /sentry"), "assign").text).toBe("Ana García");
  expect(fake.requests.filter(({ method }) => method === "PUT").map(({ body }) => body)).toEqual([{ status: "resolved" }, { status: "unresolved" }, { assignedTo: "user:1" }]);
  for (const body of [{}, { status: "deleted" }, { assignedTo: "../x" }]) expect(await emilia.status("PATCH /sentry/issues/1", body)).toBe(400);
  expect(await emilia.status("PATCH /sentry/issues/..%2F..%2Fusers", { status: "resolved" })).toBe(400);
});

test("a key that can only read says what it lacks, and there is a way back", async () => {
  await connect(emilia, ["org:read", "event:read"]);
  await emilia.ask("PUT /sentry/shown", { issue: "1", people: true });
  const refused = await emilia.ask("GET /sentry");
  expect(refused.rows.map(({ text }) => text)).toEqual([undefined, "Your key of Sentry is not allowed to do that. The settings say what it needs, in Accounts"]);
  await press(emilia, refused.rows[0]);
  expect((await emilia.ask("GET /sentry")).title).toBe("TypeError: 1 is not a function");
  await expect(emilia.ask("PATCH /sentry/issues/1", { status: "resolved" })).rejects.toThrow("not allowed");
});

test("a key that expired is said, and the person stays logged in", async () => {
  delete fake.keys[await connect()];
  await emilia.ask("PUT /sentry/shown", { cursor: "0:100:0" });
  const { status, message } = await emilia.ask("GET /sentry").catch((error) => error);
  expect([status, message.includes("it expired")]).toEqual([400, true]);
  expect(await emilia.status("GET /channels")).toBe(200);
});

test("when Sentry wants no more requests it is not asked again until it says", async () => {
  await connect();
  Object.assign(fake, { allowed: 1, windowMs: 2_000, used: new Map() });
  await Bun.sleep(2_000 - (Date.now() % 2_000) + 5);
  const search = (cursor) => emilia.ask("PUT /sentry/shown", { cursor }).then(() => emilia.ask("GET /sentry"));
  await search("0:100:0");
  await expect(search("0:200:0")).rejects.toThrow("Sentry got too many requests. Try again in");
  const { length } = fake.requests;
  await expect(search("0:300:0")).rejects.toThrow("Sentry got too many requests");
  expect(fake.requests).toHaveLength(length);
  await Bun.sleep(2_100);
  expect(titles(await search("0:300:0"))).toContain("There are no more errors");
});

test("a cut and a problem of Sentry are said without what it answered", async () => {
  await connect();
  fake.cut = true;
  await expect(emilia.ask("GET /sentry")).rejects.toThrow("Sentry does not answer. Try again in a moment");
  Object.assign(fake, { cut: false, fails: 503 });
  await expect(emilia.ask("GET /sentry")).rejects.toThrow("Sentry has a problem now (503). Try again in a moment");
  fake.fails = undefined;
  expect((await emilia.ask("GET /sentry")).rows).toHaveLength(2);
});

test("the key only goes to the Sentry of config.json, and to its regions", () => {
  expect(homeOf()).toBe("https://sentry.io");
  for (const url of ["http://sentry.example", "ftp://sentry.io", "sentry"]) expect(() => homeOf({ url })).toThrow("https");
  expect(regionOf("https://sentry.io", "https://de.sentry.io")).toBe("https://de.sentry.io");
  for (const region of ["https://evilsentry.io", "http://de.sentry.io", "https://sentry.io.evil.example", undefined]) expect(regionOf("https://sentry.io", region)).toBe("https://sentry.io");
  const link = '<https://sentry.io/api/0/x/?&cursor=0:0:1>; rel="previous"; results="false"; cursor="0:0:1", <https://sentry.io/api/0/x/?&cursor=0:100:0>; rel="next"; results="true"; cursor="0:100:0"';
  expect([cursorIn(link, "previous"), cursorIn(link, "next"), cursorIn(null, "next")]).toEqual([undefined, "0:100:0", undefined]);
});

test("the key goes to the Sentry of config.json, also when the person wrote another address in their secret", async () => {
  const key = await connect();
  const asked = [];
  const other = Bun.serve({ port: 0, fetch: (request) => (asked.push(request.url), Response.json([])) });
  try {
    await emilia.ask("PUT /agents/emilia/accounts/sentry%2Faccount", { secret: JSON.stringify({ token: key, organization: "acme", url: `http://127.0.0.1:${other.port}` }) });
    expect((await emilia.ask("GET /sentry")).rows).toHaveLength(2);
  } finally { other.stop(true); }
  expect([asked, fake.requests.length > 0]).toEqual([[], true]);
});

test("a key that is taken away is forgotten", async () => {
  await connect();
  await emilia.ask("DELETE /sentry/account");
  expect(rowOf(await emilia.ask("GET /sentry"), "make")).toBeDefined();
});

test("who gets the name of a person who was removed does not see the errors with their key", async () => {
  const hers = () => guri.call("GET /sentry", {}, { person: "ana" });
  await guri.call("PUT /sentry/account", { key: KEY, organization: "acme" }, { person: "ana" });
  expect(rowOf(await hers(), "make")).toBeUndefined();
  guri.sessions.remove("ana", "emilia");
  await guri.sessions.setPassword("ana", { password: "another one", code: guri.sessions.invite("ana").code }, {});
  expect(rowOf(await hers(), "make")).toBeDefined();
});
