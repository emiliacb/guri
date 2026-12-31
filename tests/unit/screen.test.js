/** What the screens share, with a field that is only a text. */
import { afterAll, expect, test } from "bun:test";
import { join } from "node:path";
import { createApp, createNavigation, createPanel, workTexts } from "../../src/ui.js";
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
    await way();
    await until(() => goal() === "The goal of guri/my trip", () => `${goal()}: ${state.notice}`);
    navigation.finish(); // nothing is written yet
    expect(goal()).toBeDefined();
    navigation.leave();
    expect(guri.exists("guri/emilia/my trip")).toBe(false);
  }
  submit("@guri/'my trip'");
  await until(goal);
  navigation.type("the hotel is booked");
  expect(navigation.drawer().items).toMatchObject([{ title: "Create @Guri/my trip", help: "the hotel is booked" }]);
  navigation.press("enter");
  navigation.finish();
  await here("@guri/my trip");
  await settle(guri);
  expect(app.places().find(({ id }) => id === state.channel)).toMatchObject({ goal: "the hotel is booked", progress: { by: "emilia", agent: "guri", state: "needs" } });
  submit("@guri/'my trip'/hotel");
  await until(() => goal() === "The goal of guri/my trip/hotel");
  navigation.leave();
});

test("what cannot be created says why, and nobody is created by writing a name", async () => {
  submit("#terminal");
  await here("#terminal");
  const errors = { "@nobody": "there is nobody called nobody", "@nobody/x": "there is nobody called nobody", "#nothing/x": "there is no channel #nothing", "#hidden": "#hidden is private", "#hidden/x": "#hidden is private", "#Sales]": "is not a valid channel" };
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
  expect(navigation.asking()).toMatchObject({ heading: "Write your password", about: expect.stringContaining("the one of Mine for helper") });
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
  expect(navigation.drawer().items.map(({ word }) => word)).toEqual(["@Guri"]);
});

test("another way to log in is linked from the settings, in the browser", async () => {
  addPlugin(guri.dir, "moon", "export const login = () => ({});", { "POST /logins/moon": { function: "login", by: "anyone", login: "Moon", help: "log in with Moon" } });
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

test("what an agent does is counted with the clock of the gateway, also if the one of the screen is another", async () => {
  const there = Date.now() + 3_600_000;
  const said = [["hello", { person: "emilia", role: "owner", now: there }], ["work", { id: 1, bot: "guri", type: "step", since: there - 5_000, waiting: [] }], ["ready", {}]];
  const far = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (request) => request.url.endsWith("/events")
    ? new Response(new ReadableStream({ start: (stream) => said.forEach(([event, data]) => stream.enqueue(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)) }))
    : Response.json(request.url.endsWith("/sessions") ? { token: "one" } : request.url.endsWith("/paths") ? { paths: [] } : []) });
  const its = createApp({ url: far.url.origin }, { state: {}, quit() {} });
  await its.login({ name: "emilia", password: PASSWORD });
  expect(workTexts(its.work(1), its.now())).toEqual(["Thinking", "· 5s"]);
  await its.quit();
  await far.stop(true);
});

test("only the owner is asked for the yes to a plugin that an agent made", async () => {
  const { id } = guri.dispatch({ channel: guri.channelId("public"), author: "guri", content: { text: "made the plugin Kite", draft: "kite", system: true, quiet: true, sent: true } });
  const sees = async ({ app, navigation }) => {
    await app.visit("#public");
    const message = await until(() => app.messages(guri.channelId("public")).find((one) => one.id === id), "the message arrives");
    navigation.leave();
    return message.content.draft;
  };
  expect([await sees({ app, navigation }), await sees(await openScreen("ana"))]).toEqual(["kite", undefined]);
});
