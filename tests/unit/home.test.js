/** The screen where no conversation is open: who the next message goes to, and where it runs. */
import { afterAll, expect, test } from "bun:test";
import { join } from "node:path";
import { deleteChannel } from "../../src/deleting.js";
import { SOCKET } from "../../src/server.js";
import { createApp, createNavigation } from "../../src/ui.js";
import { PASSWORD, createGateway, until } from "../setup.js";

const guri = createGateway();
const state = {};
const app = createApp({ unix: join(guri.dir, SOCKET) }, { state, quit() {} });
await app.login({ name: "emilia", password: PASSWORD });
const field = { value: "", text: () => field.value, before: () => field.value, replace() {}, set(text) { field.value = text; } };
const navigation = createNavigation({ app, field, cards: () => [], copier() {}, redraw() {} });
afterAll(() => guri.close());

/** Enter, which clears the field before. */
function submit(text) {
  field.value = "";
  navigation.submit(text);
}
const said = (channel) => guri.find("c.id = ?", guri.channelId(channel)).map(({ content }) => content.text);

test("the arrows are for the text, because there is nothing over it to choose", () => {
  for (const name of ["one", "two", "three"]) guri.create(name, "emilia");
  expect(["up", "down"].map((key) => navigation.press(key))).toEqual([false, false]);
  expect(navigation.greeting).toEndWith("?");
});

test("the computer is chosen from a list that is written over its button, without what cannot be used", async () => {
  const [hosts, computer] = [app.hosts, app.computer];
  const ran = [];
  app.hosts = () => ["Auto", "Boat", "Far server"].map((short, i) => ({ title: short, short, about: i ? undefined : "Auto runs in Boat now", checked: i === 1, run: () => ran.push(short) }));
  app.computer = () => ({ value: "Boat", lines: ["The computer of guri is asleep"] });
  navigation.chooseHost();
  expect(navigation.small()).toMatchObject({ place: true, over: "host", about: "Auto runs in Boat now\nThe computer of guri is asleep" });
  expect(navigation.drawer().items.map(({ title }) => title)).toEqual(["Auto", "Boat", "Far server"]);
  expect(navigation.drawer().items[navigation.drawer().chosen].title).toBe("Boat");
  navigation.type("FAR");
  expect(navigation.drawer().items.map(({ title }) => title)).toEqual(["Far server"]);
  navigation.type("nowhere");
  expect(navigation.drawer().items.at(-1)).toMatchObject({ title: "Nothing has that name", header: true });
  navigation.finish("nowhere");
  expect(ran).toEqual([]);
  navigation.type("far");
  navigation.finish("far");
  expect(ran).toEqual(["Far server"]);
  expect(navigation.small()).toBeUndefined();
  app.hosts = () => ["Auto", "Boat"].map((short) => ({ title: short, short, checked: false, run: () => ran.push(short) })); // the one that was chosen cannot be used
  navigation.chooseHost();
  navigation.finish("");
  expect(ran).toEqual(["Far server", "Auto"]);
  Object.assign(app, { hosts, computer });
});

test("a message without a place is not sent or lost: the place is asked for, and the next Enter sends it there, once", async () => {
  submit("hello");
  expect(field.value).toBe("hello");
  expect(navigation.small()).toMatchObject({ place: true, missing: true });
  navigation.leave();
  expect(navigation.small()).toBeUndefined();
  submit("hello");
  navigation.type("one");
  navigation.finish("one");
  await until(() => !navigation.small());
  expect([state.channel, app.placeName(state.to)]).toEqual([null, "#one"]);
  submit("hello");
  await until(() => said("one").includes("hello"));
  expect(app.placeName(state.channel)).toBe("#one");
  expect(said("one").filter((text) => text === "hello")).toHaveLength(1);
});

test("a new channel can be chosen without leaving the screen, and nothing is chosen the next time", async () => {
  navigation.open(null);
  expect(state.to).toBeUndefined();
  navigation.seek();
  navigation.type("a new one");
  navigation.finish("a new one");
  await until(() => app.placeName(state.to) === "#a new one");
  expect(state.channel).toBeNull();
  navigation.seek("");
  navigation.type("two");
  navigation.finish("two");
  await until(() => app.placeName(state.channel) === "#two");
  expect(state.to).toBeUndefined();
});

test("the person can choose where new messages go, in every screen, and until then each one asks for its place", async () => {
  navigation.open(null);
  const choose = () => navigation.options(undefined, null).flat().find(({ is }) => is === "usual").run();
  const pick = async (title) => { choose(); await navigation.finish(navigation.type(title)); };
  const isUsual = (name) => until(() => app.titleOf(app.goesTo()) === name, `it goes to ${name}`);
  expect(app.goesTo()).toBeUndefined();
  choose();
  expect(navigation.drawer().items[0]).toMatchObject({ title: "Choose each time", help: "Chosen now" });
  navigation.leave();
  await pick("two");
  await isUsual("#two");
  expect([state.channel, state.to]).toEqual([null, undefined]);
  const { hosts } = app;
  app.hosts = (channel) => [{ title: `for ${app.titleOf(channel)}`, run() {} }];
  expect(navigation.options(undefined, null).flat().map(({ title, inside }) => inside?.[0].title ?? title)).toEqual(["New messages go to…", "for #two"]);
  app.hosts = hosts;
  app.aim(guri.channelId("one")); // this time
  expect(app.titleOf(app.goesTo())).toBe("#one");
  navigation.home();
  await isUsual("#two");
  submit("to the usual one");
  await until(() => said("two").includes("to the usual one"));
  navigation.home();
  expect(app.goesTo()).toBe(guri.channelId("two"));
  await pick("");
  await until(() => app.goesTo() === undefined, "it is asked for again");
  expect(() => guri.call("PUT /usual", { channel: "nowhere" }, { person: "emilia" })).toThrow("there is no channel");
  await guri.call("PUT /usual", { channel: "a new one" }, { person: "emilia" });
  await isUsual("#a new one");
  await deleteChannel(guri, guri.channelId("a new one"), "emilia");
  await until(() => app.goesTo() === undefined, "the one that is deleted is not it anymore");
  expect(guri.config.sidebars.emilia.usual).toBeUndefined();
});

test("a question that was not seen is not answered with what was written before opening its channel", async () => {
  const id = guri.channelId("three");
  const { places } = app;
  app.places = () => places().map((one) => one.id === id ? { ...one, progress: { state: "needs", needs: { id: 77, questions: [{ text: "Which price?", options: [{ title: "Month" }] }] } } } : one);
  const answers = [];
  const { call } = app;
  app.call = async (path, input) => path === "POST /channels/:channel/answers" ? void answers.push(input.answers) : call(path, input);
  navigation.open(null);
  state.to = id;
  submit("hello");
  expect([state.channel, field.value, navigation.question.shown().text, answers]).toEqual([id, "hello", "Which price?", []]);
  submit("hello");
  await until(() => answers.length);
  expect(answers).toEqual([["hello"]]);
  Object.assign(app, { places, call });
  navigation.open(null);
});

test("the full name of a page does not offer to create a channel with it", async () => {
  guri.create("wiki", "emilia");
  guri.create("wiki/trip", "emilia");
  await until(() => app.places().some(({ name }) => name === "#wiki/trip"));
  const { views } = app;
  app.views = () => [{ channel: "wiki", kind: "pages" }];
  navigation.seek();
  navigation.type("wiki/trip");
  expect(navigation.drawer().items).toMatchObject([{ title: "Nothing has that name", header: true }]);
  navigation.leave();
  app.views = views;
});
