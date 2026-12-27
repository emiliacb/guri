/** The chats that wait for a time, with a clock that each test moves. */
import { afterEach, expect, setSystemTime, test } from "bun:test";
import { seenBy } from "../../src/rows.js";
import { chatWith, close, createGuri, lastRead, provider, settle, until } from "../setup.js";

const person = { person: "emilia" };
const call = (path, input) => ["call", { path, input: JSON.stringify(input) }];
const write = (guri, text, channel) => guri.send(text, { channel, author: "emilia" });
const texts = (guri, path) => seenBy(guri, "emilia").messages("c.path = ?", path).map(({ content }) => content.text);
const progressOf = (guri, path) => seenBy(guri, "emilia").rows.channel.find((row) => row.path === path)?.progress;

afterEach(() => { setSystemTime(); });

/** With helper, another bot, in #terminal. */
function create(dir) {
  const guri = createGuri(dir);
  if (!guri.agent("helper")) guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.saveConfig(guri.config = { ...guri.config, channels: { "/": { ...guri.config.channels["/"], bots: ["guri", "helper"] } } });
  return guri;
}
/** guri opens the chat of helper. */
async function open(guri) {
  provider.at.terminal = [[chatWith({ agent: "helper", text: "do page", goal: "page is there", name: "page" })], "I asked for it"];
  write(guri, "@guri do it", "terminal");
  await settle(guri);
}

const page = "helper/emilia/page";
const waitFor = (until) => [call("chat/wait", { until })];
/** The clock of the gateway gets there, and it looks. */
async function at(guri, time) {
  setSystemTime(new Date(time));
  guri.pump();
  await settle(guri);
}
/** A guri at eight with a chat that waits until nine. */
async function waiting(answers = [], agent = "helper") {
  setSystemTime(new Date("2030-01-01T08:00Z"));
  const guri = create();
  if (agent === "mine") {
    guri.call("PATCH /agents/:name", { name: "helper", model: "mine" }, person);
    await guri.unlock("emilia", "secret");
    await guri.connect("emilia", "mine", "token-emilia");
  }
  provider.at = { [page]: [waitFor("2030-01-01T09:00"), "later", ...answers] };
  await open(guri);
  return guri;
}

test("a chat that waits for a time needs nobody, and goes on then in the same place until it ends", async () => {
  for (const [end, state] of [[call("chat/done", { result: "R" }), "done"], [call("chat/failed", { why: "no" }), "needs"]]) {
    const guri = await waiting([[call("POST /messages", { channel: "sales", text: "news" }), end], "ok"]);
    guri.create("sales", "emilia");
    expect(progressOf(guri, page)).toMatchObject({ state: "waiting", column: "blocked", step: "Waiting until", until: Date.parse("2030-01-01T09:00Z"), waits: [] });
    const before = provider.requests.length;
    await at(guri, "2030-01-01T08:59Z");
    expect(provider.requests).toHaveLength(before);
    await at(guri, "2030-01-01T09:00Z");
    expect(progressOf(guri, page)).toMatchObject({ state });
    expect(progressOf(guri, page).until).toBeUndefined();
    expect(texts(guri, page)).toEqual(["do page", "later", "The time that this chat waited for came. Go on with it.", "ok"]);
    expect(texts(guri, "sales")).toEqual(["news"]); // it can do what it could before
    await at(guri, "2030-01-01T10:00Z");
    expect(provider.requests).toHaveLength(before + 2);
    close(guri);
  }
});

test("its own timer wakes it, also with an agent that spends accounts", async () => {
  const guri = await waiting([[call("chat/done", {})], "ok"], "mine");
  expect(progressOf(guri, page).state).toBe("waiting");
  setSystemTime(new Date("2030-01-01T08:59:59.900Z"));
  guri.pump();
  setSystemTime(new Date("2030-01-01T09:00Z"));
  await until(() => progressOf(guri, page).state === "done");
  close(guri);
});

test("a time that passed while the gateway was closed wakes it once", async () => {
  const guri = await waiting();
  close(guri);
  setSystemTime(new Date("2030-01-03T08:00Z"));
  for (const count of [1, 0]) {
    const again = create(guri.dir);
    again.pump();
    await settle(again);
    expect(provider.requests).toHaveLength(count);
    expect(progressOf(again, page)).toMatchObject({ state: "needs", needs: { text: "ok" } });
    close(again);
  }
});

test("a person can write before the time: it still waits, unless its agent says another end, or they archive it or move it to Done", async () => {
  const guri = await waiting(["at nine", [call("chat/done", {})], "ok"]);
  write(guri, "when?", page);
  await settle(guri);
  expect(progressOf(guri, page).state).toBe("waiting");
  write(guri, "do it now", page);
  await settle(guri);
  expect(progressOf(guri, page).state).toBe("done");
  const count = provider.requests.length;
  await at(guri, "2030-01-01T09:00Z");
  expect(provider.requests).toHaveLength(count);
  close(guri);

  const other = await waiting(["hello"]);
  other.call("POST /channels/:channel/archive", { channel: other.channelId(page) }, person);
  await at(other, "2030-01-01T09:00Z");
  expect(texts(other, page)).toEqual(["do page", "later"]);
  write(other, "hi", page);
  await settle(other);
  expect(texts(other, page)).toEqual(["do page", "later", "hi", "hello"]);
  expect(progressOf(other, page).state).toBe("needs");
  close(other);

  const moved = await waiting();
  const put = (status) => moved.call("PATCH /channels/:channel", { channel: moved.channelId(page), status }, person);
  put("to do");
  expect(progressOf(moved, page)).toMatchObject({ state: "waiting", column: "to do", until: expect.any(Number) });
  put("done");
  expect(progressOf(moved, page).state).toBe("done");
  put("blocked");
  await at(moved, "2030-01-01T09:00Z");
  expect(texts(moved, page)).toEqual(["do page", "later", "emilia moved it to Done."]);
  close(moved);
});

test("one that waits again and again has to ask the person in the end", async () => {
  const guri = await waiting();
  let hour = Date.parse("2030-01-01T09:00Z");
  provider.at[page] = { shift: () => (provider.at[page].i = !provider.at[page].i) ? waitFor(new Date(hour + 3_600_000).toISOString().slice(0, 16)) : "later" };
  let times = 0;
  for (; progressOf(guri, page).state === "waiting" && times < 50; hour += 3_600_000, times++) await at(guri, hour);
  expect(times).toBe(19); // and the turn of who opened it
  expect(lastRead()).toContain("20 turns of agents led to this one. Ask the person");
  expect(progressOf(guri, page).state).toBe("needs");
  write(guri, "go on", page);
  await settle(guri);
  expect(progressOf(guri, page).state).toBe("waiting");
  close(guri);
});

test("a time is in UTC or says its zone, and one that passed or is not whole is not taken", async () => {
  setSystemTime(new Date("2030-01-01T08:00Z"));
  const guri = create();
  const run = (until) => guri.call("chat/wait", { until }, { channel, work: { rows: [{ ...guri.find("c.id = ?", channel)[0], asks: true }] } });
  await open(guri);
  const channel = guri.channelId(page);
  for (const time of ["2030-01-01T09:00", "2030-01-01 09:00Z", "2030-01-01T06:00-03:00"]) expect(run(time).end).toEqual({ until: Date.parse("2030-01-01T09:00Z") });
  for (const time of ["2030-01-01T08:00", "2030-01-02", "09:00", "tomorrow", undefined]) expect(() => run(time)).toThrow("Now it is 2030-01-01T08:00");
  close(guri);
});
