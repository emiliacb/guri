/** The routines that ask a person, each time in a chat of the two people. */
import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
import { attendRoutines, createGuri, lastRead, provider, say, settle } from "../setup.js";

const TALK = "ana/emilia";
const emilia = { person: "emilia" };
let guri;
const at = (text) => setSystemTime(new Date(`${text}Z`));
beforeEach(() => {
  at("2030-01-04T08:00");
  guri = createGuri();
  for (const name of ["emilia", "ana", "bea"]) guri.saveAgent({ name, model: null, password: "a hash" });
  guri.saveAgent({ name: "carla", model: null, password: null });
});
afterEach(() => {
  setSystemTime();
  guri.stopped = true;
});

const kept = () => guri.find("c.path = 'routines' AND m.content ->> '$.first' IS NOT NULL").at(-1);
const save = (more) => guri.call("POST /routines", { first: "09:00", every: "1w", text: "send the hours", who: "ana", ...more }, emilia);
const change = (more) => guri.call("PATCH /routines/:id", { id: kept().id, ...more }, emilia).then(() => "", ({ message }) => message);
const row = async () => (await guri.call("GET /routines", {}, emilia)).rows[0];
const chats = (talk = TALK) => guri.channels().filter((path) => path.startsWith(`${talk}/`));
const rowOf = (path) => guri.chats.rowOf(guri.channelId(path));
const says = (path, is, person = "ana") => guri.call("POST /channels/:channel/progress", { channel: guri.channelId(path), is, text: "x" }, { person });
const textsIn = (path) => guri.find("c.path = ?", path).map(({ content }) => content.text);
async function attend(text) {
  at(text);
  await attendRoutines(guri);
  await settle(guri);
}

test("at its time it opens a chat of the person in charge, in the name of who made it, and they are told", async () => {
  expect(await save()).toContain("It opens a chat with ana each time");
  await attend("2030-01-04T09:00");
  await attend("2030-01-04T09:01");
  expect(chats()).toEqual([`${TALK}/send the hours`]);
  expect(rowOf(chats()[0])).toMatchObject({ agent: "ana", by: "emilia", state: "todo", on: "ana" });
  expect(guri.attention.reasonFor("ana", guri.chats.openingOf(guri.channelId(chats()[0])))).toBe("new");
});

test("while one is not done the next time says so there, and after it another one is opened", async () => {
  await save();
  await attend("2030-01-04T09:00");
  const [first] = chats();
  await says(first, "started");
  await attend("2030-01-11T09:00");
  await attend("2030-01-11T09:01");
  expect(chats()).toEqual([first]);
  expect(textsIn(first)).toEqual(["send the hours", "ana started.", expect.stringContaining("this one is not done")]);
  expect(rowOf(first).state).toBe("working");
  expect((await row()).beside.groups[1].facts.map(([, result]) => result)).toEqual(["not answered yet"]);
  await says(first, "done");
  await attend("2030-01-18T09:00");
  expect(chats()).toHaveLength(2);
  guri.chats.archive([guri.channelId(chats()[1])], "emilia");
  await attend("2030-01-25T09:00");
  expect(chats()).toHaveLength(3);
});

test("nothing that is said there reaches a model", async () => {
  await save();
  await attend("2030-01-04T09:00");
  guri.send("they are SECRET", { channel: guri.channelId(chats()[0]), author: "ana" });
  await settle(guri);
  expect(provider.requests).toEqual([]);
  provider.answers = [[["read", { q: "secret" }], ["read", { channel: chats()[0] }], ["call", { path: "POST /routines", input: "{}" }]], "done"];
  await say(guri, "@guri what did ana say?");
  expect(JSON.stringify(provider.requests)).not.toContain("SECRET");
});

test("who cannot log in is not asked, nor who lost their access since then", async () => {
  await expect(save({ who: "carla" })).rejects.toThrow("emilia cannot ask carla");
  await expect(save({ who: "nobody" })).rejects.toThrow("emilia cannot ask nobody");
  await expect(save({ text: "/quit" })).rejects.toThrow("not a command");
  await save();
  guri.sessions.remove("ana", "emilia");
  at("2030-01-04T08:30");
  guri.editPassword("ana", "of somebody else", "emilia");
  await attend("2030-01-04T09:00");
  await attend("2030-01-04T09:01");
  expect(chats()).toEqual([]);
  expect(textsIn("routines").slice(1)).toEqual([expect.stringContaining("failed: emilia cannot ask ana")]);
  expect((await row()).beside.groups[1].facts[0][1]).toBe("failed");
});

test("the view has who does it to choose, people and agents, and goes from one to the other", async () => {
  await save();
  const { fields } = (await row()).beside.actions[0];
  expect(fields.at(-1)).toMatchObject({ name: "who", value: "ana" });
  expect(fields.at(-1).choices.map(({ value }) => value).sort()).toEqual(["ana", "bea", "emilia", "guri"]);
  expect(await change({ text: "send the bills" })).toBe("");
  expect(kept().content).toMatchObject({ text: "@ana send the bills", to: guri.channelId(TALK) });
  expect(await change({ who: "carla" })).toContain("cannot ask carla");
  expect(await change({ text: "@bea send the bills", who: "ana" })).toBe("");
  expect(kept().content).toMatchObject({ text: "@bea send the bills", to: guri.channelId("bea/emilia") });
  expect(await change({ text: "@guri send the bills", who: "bea" })).toBe("");
  expect([kept().content.text, kept().content.to]).toEqual(["@guri send the bills", undefined]);
  expect(await change({ who: "ana" })).toBe("");

  expect(await change({ who: "guri" })).toBe("");
  expect([kept().content.text, kept().content.to]).toEqual(["@guri send the bills", undefined]);
  await attend("2030-01-04T09:00");
  expect([chats(), textsIn("routines/send-the-bills")]).toEqual([[], ["@guri send the bills", "ok"]]);

  expect(await change({ who: "bea" })).toBe("");
  await attend("2030-01-11T09:00");
  const [path] = chats("bea/emilia");
  expect(rowOf(path)).toMatchObject({ agent: "bea", state: "todo" });
  const { title, beside } = await row();
  expect([title, beside.channel, beside.groups[1].facts[0][1]]).toEqual(["send the bills", guri.channelId(path), "not answered yet"]);
  await says(path, "done", "bea");
  expect((await row()).beside.groups[1].facts[0][1]).toBe("done");
});

test("one that a bot leaves for a person is paused until who asked for it resumes it", async () => {
  provider.answers = [[["call", { path: "POST /routines", input: JSON.stringify({ first: "09:00", every: "1w", text: "send the hours", who: "ana" }) }]], "saved"];
  await say(guri, "@guri every Friday, ask ana for the hours");
  expect(lastRead()).toContain("emilia has to resume it in Routines");
  await attend("2030-01-04T09:00");
  expect(chats()).toEqual([]);
  await change({ paused: false });
  await attend("2030-01-11T09:00");
  expect(chats()).toHaveLength(1);
});
