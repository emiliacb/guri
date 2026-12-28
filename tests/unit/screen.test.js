/** What the screens share, with a field that is only a text. */
import { afterAll, expect, test } from "bun:test";
import { join } from "node:path";
import { createApp, createNavigation, createPanel } from "../../src/ui.js";
import { SOCKET } from "../../src/server.js";
import { PASSWORD, addPlugin, createGateway, provider, settle, until } from "../setup.js";

const guri = createGateway();
guri.create("hidden", "ana");
guri.config.channels.hidden = { private: true };
guri.saveConfig(guri.config);
guri.create("public", "ana");
const { app, field, navigation, state } = await openScreen("emilia");
afterAll(() => guri.close());

async function openScreen(name) {
  const state = {};
  const app = createApp({ unix: join(guri.dir, SOCKET) }, { state, quit() {} });
  await app.login({ name, password: PASSWORD });
  const field = { value: "", text: () => field.value, before: () => field.value, replace(typed, word) { field.value = field.value.slice(0, -typed.length) + word; }, set(text) { field.value = text; } };
  const navigation = createNavigation({ app, field, cards: () => [], copier() {}, redraw() {} });
  return { app, field, navigation, state };
}
/** Enter, which clears the field before. */
function submit(text) {
  field.value = "";
  state.notice = "";
  navigation.submit(text);
}
const here = (name) => until(() => state.channel !== null && app.placeName(state.channel) === name, () => `${name} is open, and not ${app.placeName(state.channel)}: ${state.notice}`);

test("a text that is only a place goes there, and creates it if there is none", async () => {
  for (const [text, name] of [["#terminal/trip", "#terminal/trip"], ["#terminal/'new trip'", "#terminal/new trip"], ['#"new trip"', "#new trip"], ["#'new trip'/x", "#new trip/x"], ["#terminal", "#terminal"], ["#2030", "#2030"]]) {
    submit(text);
    await here(name);
  }
  const count = guri.channels().length;
  submit('#terminal/"new trip"');
  await here("#terminal/new trip");
  expect(guri.channels()).toHaveLength(count);
});

test("one inside the conversation with an agent is a chat, so its goal is asked for and the agent starts", async () => {
  const goal = () => navigation.small()?.heading;
  const ways = {
    "a place written by hand": () => submit("@guri/'my trip'"),
    "the field of the place": () => { navigation.seek("@guri/"); navigation.type("@guri/my trip"); navigation.finish(); },
    "a name inside a row": () => app.visit("@guri/my trip"),
  };
  for (const way of Object.values(ways)) {
    way();
    await until(() => goal() === "The goal of @guri/my trip", () => `${goal()}: ${state.notice}`);
    navigation.finish(); // nothing is written yet
    expect(goal()).toBeDefined();
    navigation.leave();
    expect(guri.exists("guri/emilia/my trip")).toBe(false);
  }
  submit("@guri/'my trip'");
  await until(goal);
  navigation.type("the hotel is booked");
  expect(navigation.drawer().items).toMatchObject([{ title: "Create @guri/my trip", help: "the hotel is booked" }]);
  navigation.press("enter");
  navigation.finish();
  await here("@guri/my trip");
  await settle(guri);
  expect(app.places().find(({ id }) => id === state.channel)).toMatchObject({ goal: "the hotel is booked", progress: { by: "emilia", agent: "guri", state: "needs" } });
  submit("@guri/'my trip'/hotel");
  await until(() => goal() === "The goal of @guri/my trip/hotel");
  navigation.leave();
});

test("what cannot be created says why, and nobody is created by writing a name", async () => {
  submit("#terminal");
  await here("#terminal");
  const errors = { "@nobody": "there is nobody called nobody", "@nobody/x": "there is nobody called nobody", "#nothing/x": "there is no channel #nothing", "#hidden": "#hidden is private", "#hidden/x": "#hidden is private", "#Sales": "is not a valid channel" };
  const before = guri.channels();
  for (const [text, error] of Object.entries(errors)) {
    submit(text);
    await until(() => state.notice.includes(error), () => `${error}, and not ${state.notice}`);
  }
  expect(guri.channels()).toEqual(before);
  expect(app.placeName(state.channel)).toBe("#terminal");
});

test("who goes to a channel where they are not is asked before they subscribe to it", async () => {
  const offered = () => navigation.drawer().items.map(({ title }) => title).join();
  for (const text of ["#public/x", "#public"]) {
    submit(text);
    await until(() => offered() === "Subscribe to #public", offered);
    expect(guri.isIn("emilia", "public")).toBe(false);
    navigation.leave();
  }
  submit("#public");
  await until(() => offered() === "Subscribe to #public", offered);
  await navigation.finish("");
  await here("#public");
  expect(guri.isIn("emilia", "public")).toBe(true);
  submit("#terminal");
  await here("#terminal");
});

test("a screen whose session was closed can log in again", async () => {
  const again = {};
  const screen = createApp({ unix: join(guri.dir, SOCKET) }, { state: again, quit() {} });
  await expect(screen.login({ token: "a closed one" })).rejects.toMatchObject({ status: 401 });
  await screen.login({ name: "ana", password: PASSWORD });
  expect(again.person).toBe("ana");
});

test("a message whose answer was lost is written once when it is sent again, also in a thread", async () => {
  submit("#terminal");
  await here("#terminal");
  const { fetch } = globalThis;
  const lost = (address, { method }) => method === "POST" && address.endsWith("/messages");
  const cut = async (...request) => {
    const answer = await fetch(...request);
    if (!lost(...request)) return answer;
    globalThis.fetch = fetch;
    throw new Error("the connection was cut");
  };
  const written = (text) => guri.find("m.content ->> '$.text' = ?", text);
  const loses = async (text) => {
    globalThis.fetch = cut;
    submit(text);
    await until(() => field.value === text);
    expect(written(text)).toHaveLength(1);
  };
  const asked = provider.requests.length;
  await loses("@guri only once");
  submit(field.value);
  await until(() => state.unsure === undefined);
  submit("after it");
  await until(() => written("after it").length);
  await settle(guri);
  expect(written("@guri only once")).toHaveLength(1);
  expect(provider.requests).toHaveLength(asked + 1);
  submit("@guri only once"); // the same words, but another message
  await until(() => written("@guri only once").length === 2);

  state.quoting = { id: written("after it")[0].id, channel: state.channel, thread: true };
  await loses("in the thread");
  submit(field.value);
  await until(() => app.placeName(state.channel).startsWith("#terminal/"));
  expect(written("in the thread").map(({ channel }) => channel)).toEqual([state.channel]);
  expect(JSON.stringify(app.messages(state.channel))).not.toContain("once");
  await settle(guri);
  submit("#terminal");
  await here("#terminal");
});

test("a session without the password asks for it once, and then goes what waited for it", async () => {
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  guri.config.defaults.bots = ["guri", "helper"];
  guri.saveConfig(guri.config);
  await guri.connect("emilia", "mine", "token-SECRET");
  const lock = () => {
    guri.unlocked.clear();
    guri.sql("UPDATE sessions SET key = ''");
  };
  const asked = (label) => until(() => navigation.asking()?.label === label, () => `${label}, and not ${JSON.stringify(navigation.asking())}`);
  submit("#terminal");
  await here("#terminal");
  lock();
  submit("@helper hello");
  await asked("your password");
  expect(navigation.asking()).toMatchObject({ heading: "Write your password", about: expect.stringContaining("the one of Mine for @helper") });
  expect(await navigation.connect("a wrong one")).toContain("Wrong");
  guri.sessions.waits.clear();
  navigation.submit(PASSWORD);
  await until(() => !navigation.asking());
  await until(() => provider.requests.at(-1)?.account === "token-SECRET");
  await settle(guri);

  await guri.connect("emilia", "mine", null);
  lock();
  submit("@helper hello again");
  await asked("your password");
  navigation.submit(PASSWORD);
  await until(() => navigation.asking()?.command); // and now the account, for the same message
  navigation.submit("token-OTHER");
  await until(() => provider.requests.at(-1)?.account === "token-OTHER");
  await settle(guri);
  expect(guri.unlocked.get("emilia").accounts.mine).toBe("token-OTHER");
});

test("a quote that is not closed gives the text back, and something after the place is a message", async () => {
  submit("#terminal/'new");
  expect([state.notice, field.value]).toEqual(["a quote is not closed in #terminal/'new", "#terminal/'new"]);
  submit("#terminal/'new trip' is where we talk");
  await until(() => guri.find("m.content ->> '$.text' LIKE '%where we talk'").length);
});

test("a name with spaces is completed with its quotes, and then Enter goes there", async () => {
  await until(() => app.places().some(({ name }) => name === "#terminal/new trip"));
  for (const start of ["#terminal/n", "#terminal/'new t", '#terminal/"new t']) {
    field.value = start;
    expect(navigation.drawer().items.map(({ title }) => title)).toEqual(["#terminal/new trip"]);
    expect(navigation.press("enter")).toBe(true);
    expect(field.value).toBe("#terminal/'new trip'");
    expect(navigation.press("enter")).toBe(false);
  }
  field.value = '#terminal/"new trip"';
  expect(navigation.press("enter")).toBe(false);
  field.value = "hello @gu";
  expect(navigation.drawer().items.map(({ word }) => word)).toEqual(["@guri"]);
});

test("another way to log in is linked from the settings, in the browser", async () => {
  addPlugin(guri.dir, "moon", "export const login = () => ({});", { "POST /logins/moon": { function: "login", by: "guest person", login: "Moon", help: "log in with Moon" } });
  guri.readPaths();
  const { app } = await openScreen("emilia");
  await until(() => app.ways.length);
  expect(app.ways).toEqual([{ name: "moon", title: "Moon", path: "POST /logins/moon" }]);
  const went = [];
  app.goOut = async (...where) => { went.push(where); };
  await createPanel({ app, redraw() {} }).change({ path: "POST /logins/moon" }, { password: PASSWORD }, "on");
  expect(went).toEqual([["POST /logins/moon", { password: PASSWORD }, "on"]]);
});

test("the messages of a channel that was read long ago are asked for again", async () => {
  const { app } = await openScreen("emilia");
  const read = async (channel) => {
    app.messages(channel);
    await until(() => !app.loading(channel), "they are here");
  };
  const ids = Array.from({ length: 21 }, (_, i) => {
    guri.create(`many${i}`, "emilia");
    return guri.channelId(`many${i}`);
  });
  for (const id of ids) await read(id);
  app.messages(ids[20]);
  expect(app.loading(ids[20])).toBe(false);
  app.messages(ids[0]);
  expect(app.loading(ids[0])).toBe(true);
});
