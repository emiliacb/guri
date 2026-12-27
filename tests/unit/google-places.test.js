/** Where the agents can use the account of a person, and whose it is when they give each other the work. */
import { afterAll, afterEach, expect, setSystemTime, test } from "bun:test";
import { connect, mailOf, use, useGoogle } from "../gmail.js";
import { attendRoutines, client, createGateway, provider, say, settle } from "../setup.js";

const guri = createGateway();
const fake = useGoogle(guri);
const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
const SEARCH = "GET /google/mail";
afterEach(() => setSystemTime());
afterAll(() => {
  fake.close();
  guri.close();
});
guri.saveAgent({ name: "helper", model: "sonnet", password: null });
guri.saveConfig(guri.config = { ...guri.config, channels: { "/": { ...guri.config.channels["/"], bots: ["guri", "helper"] } } });
fake.mails = [mailOf("e1", { text: "for emilia" }), mailOf("n1", { text: "for ana", of: "ana@example.com" })];
await connect(emilia);
fake.email = "ana@example.com";
await connect(ana);
const setPlace = (who, place) => who.ask("PATCH /google/account", { place });
const search = [["call", { path: SEARCH, input: "{}" }]];
const REFUSED = "does not let the agents use their account in this place";
/** What the agents got of the tools. */
const got = () => provider.requests.map(({ messages }) => messages.at(-1).content).filter(Array.isArray).map(([{ content }]) => content).join("\n");

test("only its person says where, and it begins in private", async () => {
  const { sections } = await emilia.ask("GET /settings?section=accounts");
  expect(sections[0].groups.find(({ title }) => title === "Gmail and Calendar").options.find(({ name }) => name === "google.place")).toMatchObject({ type: "choice", value: "private" });
  await expect(setPlace(emilia, "everywhere")).rejects.toMatchObject({ status: 400 });
  expect(await use(guri, SEARCH, {}, "terminal")).toContain(REFUSED);
  expect(await use(guri, "PATCH /google/account", { place: "all" })).toContain("path can be");
  await setPlace(emilia, "all");
  expect(await use(guri, SEARCH, {}, "terminal")).toContain("for emilia");
  expect(await use(guri, SEARCH, {}, "terminal", "ana")).toContain(REFUSED);
  await connect(ana, { read: true });
  await setPlace(ana, "all");
  await connect(ana, { read: true, see: true });
  expect(await use(guri, SEARCH, {}, "terminal", "ana")).toContain("for ana"); // it stays when they change what they give
});

test("an agent that got the work from another one uses the account of who began", async () => {
  for (const [person, mine, other] of [["ana", "for ana", "for emilia"], ["emilia", "for emilia", "for ana"]]) {
    provider.requests = [];
    provider.answers = ["@helper look at my mail", search, "done"];
    await say(guri, "@guri ask helper", "terminal", person);
    expect(got()).toContain(mine);
    expect(got()).not.toContain(other);
  }
  await setPlace(ana, "private");
  provider.requests = [];
  provider.answers = ["@helper look at my mail", search, "done"];
  await say(guri, "@guri ask helper", "terminal", "ana");
  expect(got()).toContain(`ana ${REFUSED}`);
});

test("in a task, only if nobody else can read where it was asked", async () => {
  await setPlace(emilia, "private");
  for (const [channel, expected] of [["terminal", REFUSED], ["guri/emilia", "for emilia"]]) {
    provider.requests = [];
    provider.at = { [channel]: [[["call", { path: "POST /tasks", input: JSON.stringify({ agent: "helper", name: "mail", goal: "it is read", text: "read it" }) }]], "ok"], [`helper/emilia/mail${channel === "terminal" ? "" : " 2"}`]: [search, "done"] };
    await say(guri, "@guri read my mail", channel, "emilia");
    await settle(guri);
    expect(got()).toContain(expected);
  }
  provider.at = {};
  await setPlace(emilia, "all");
});

test("in a channel the others get the answer, and not the mail", async () => {
  await ana.listen();
  await use(guri, "GET /google/mail/:id", { id: "e1" }, "terminal");
  expect(got()).toContain("for emilia");
  const seen = JSON.stringify([ana.events, await ana.ask("GET /messages?channel=terminal")]);
  expect(seen).toContain("done");
  expect(seen).not.toContain("for emilia");
  provider.requests = [];
  await say(guri, "@guri what does it say?", "terminal", "ana");
  expect(JSON.stringify(provider.requests)).not.toContain("for emilia");
  ana.stop();
});

test("a routine uses it only if its person said so", async () => {
  setSystemTime(new Date("2030-01-01T08:00Z"));
  await guri.call("POST /routines", { first: "09:00", every: "1d", text: "check the mail" }, { person: "ana", channel: guri.enter("terminal", "ana") });
  for (const [day, place, expected] of [[1, "private", REFUSED], [2, "later", "for ana"], [3, "all", "for ana"]]) {
    await guri.call("PATCH /google/account", { place }, { person: "ana" });
    provider.requests = [];
    provider.answers = [search, "done"];
    setSystemTime(new Date(`2030-01-0${day}T09:00Z`));
    await attendRoutines(guri);
    await settle(guri);
    expect(got()).toContain(expected);
  }
  await guri.call("PATCH /google/account", { place: "later" }, { person: "ana" });
  setSystemTime();
  expect(await use(guri, SEARCH, {}, "terminal", "ana")).toContain(REFUSED);
});
