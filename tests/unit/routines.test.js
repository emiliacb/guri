import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
import { createGuri, lastRead, provider, say } from "../setup.js";

const at = (text) => setSystemTime(new Date(`${text}Z`));
const ofPath = (guri, path) => guri.find("c.path = ?", path);
const contents = (guri, path = "routines") => ofPath(guri, path).map(({ content }) => content);

beforeEach(() => at("2030-01-01T08:00"));
afterEach(() => setSystemTime());

test("a routine is a message of the person in the channel routines, and wakes nobody", async () => {
  const guri = createGuri();
  const answer = await say(guri, "/routine 09:00 1d check the mail");
  expect(answer).toContain("1d · next 2030-01-01 09:00 UTC (");
  expect(answer).toContain("Whoever is in #routines can read it");
  expect(ofPath(guri, "routines")).toMatchObject([{ author: "emilia", content: { text: "@guri check the mail", first: "2030-01-01T09:00:00.000Z", every: "1d" } }]);
  expect(provider.requests).toHaveLength(0);
  expect(guri.isIn("emilia", "routines")).toBe(true);
  expect(guri.isIn("ana", "routines")).toBe(false);
});

test("its time is the next one with that hour, or a day that has not passed", async () => {
  const guri = createGuri();
  expect(await say(guri, "/routine 07:30 1w x")).toContain("next 2030-01-02 07:30 UTC");
  expect(await say(guri, "/routine 2030-02-03T10:00 once x")).toContain("once · next 2030-02-03 10:00 UTC");
  expect(await say(guri, "/routine 2029-12-31T10:00 once x")).toContain("Now it is 2030-01-01 08:00");
  for (const text of ["9am 1d x", "25:00 1d x"]) expect(await say(guri, `/routine ${text}`)).toContain("in UTC, like 09:00");
  for (const text of ["09:00", "09:00 4m x", "09:00 daily x"]) expect(await say(guri, `/routine ${text}`)).toContain("from 5m");
  for (const text of ["09:00 1d", "09:00 1d /quit"]) expect(await say(guri, `/routine ${text}`)).toContain("Error: write at the end what to do");
  expect(contents(guri)).toHaveLength(2);
});

test("the bot that the command names is the one that does it", async () => {
  const guri = createGuri();
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.saveConfig({ ...guri.config, channels: { "/": { ...guri.config.channels["/"], bots: ["guri", "helper"] } } });
  await say(guri, "/routine 09:00 1d @helper check the mail");
  expect(contents(guri)[0].text).toBe("@helper check the mail");
});

test("each person sees and stops their own, and the message stays", async () => {
  const guri = createGuri();
  await say(guri, "/routine 09:00 1d check the mail");
  const [{ id }] = ofPath(guri, "routines");
  expect(await say(guri, "/routine", "terminal", "ana")).toBe("You have no routines.");
  expect(await say(guri, `/routine stop ${id}`, "terminal", "ana")).toContain("you have no routine");
  expect(await say(guri, "/routine")).toContain(`routine ${id} · 1d · next`);
  expect(await say(guri, `/routine stop ${id}`)).toBe(`routine ${id} · 1d · stopped · @guri check the mail`);
  expect(await say(guri, "/routine")).toBe("You have no routines.");
  expect(contents(guri)).toHaveLength(1);
});

test("a bot does the same with call, in the name of who asks, and knows the clock of the gateway", async () => {
  const guri = createGuri();
  const call = (input) => ["call", { path: "routine/edit", input: JSON.stringify(input) }];
  provider.answers = [[call({ first: "2030-01-05T12:00", every: "1d", text: "check the mail" })], [call({})], "done"];
  expect(await say(guri, "@guri every morning at 9 check the mail")).toBe("done");
  expect(ofPath(guri, "routines")).toMatchObject([{ author: "emilia", content: { text: "@guri check the mail" } }]);
  expect(lastRead()).toContain("next 2030-01-05 12:00 UTC");
  expect(provider.requests[0].tools.find(({ name }) => name === "call").description).toMatch(/clock here is GMT[+-]\d{4}/);
});
