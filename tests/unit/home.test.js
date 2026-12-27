/** The screen where no conversation is open: the last ones, and who the next message goes to. */
import { afterAll, expect, test } from "bun:test";
import { join } from "node:path";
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
const say = (text, channel, author = "ana") => guri.dispatch({ channel: guri.channelId(channel), author, content: { text } });
const group = (title) => navigation.recent().find((one) => one.title === title).rows;
const said = (channel) => guri.find("c.id = ?", guri.channelId(channel)).map(({ content }) => content.text);

test("without conversations both groups are there with nothing", () => {
  expect(navigation.recent()).toEqual([{ title: "Channels", rows: [] }, { title: "Team", rows: [] }]);
});

test("the last three channels are apart from the last people and agents, with who said the last words", async () => {
  for (const name of ["one", "two", "three", "four", "nothing"]) guri.create(name, "emilia");
  guri.join("@ana", "emilia");
  for (const name of ["one", "two", "three", "four"]) {
    say(`words of ${name}`, name);
    await Bun.sleep(2);
  }
  say("see [image 0123456789abcdef.jpg]", guri.channelPath(guri.enter("@ana", "emilia")));
  await until(() => group("Team")[0]?.text);
  await until(() => group("Channels")[0].text);
  expect(group("Channels").map(({ name, text }) => [name, text])).toEqual([["#four", "ana: words of four"], ["#three", "ana: words of three"], ["#two", "ana: words of two"]]);
  expect(group("Team")).toMatchObject([{ name: "@ana", text: "see [image]", when: expect.stringMatching(/^\d\d:\d\d$/) }]);
});

test("Down goes to the last conversations, Up comes back from the first one, and Enter opens it", () => {
  const press = (...keys) => keys.map((key) => navigation.press(key)).at(-1);
  press("down");
  expect(navigation.picked()).toBe(group("Channels")[0].id);
  press("down", "down", "down");
  expect(navigation.picked()).toBe(group("Team")[0].id);
  press("up", "up", "up", "up");
  expect(navigation.picked()).toBeUndefined();
  press("down", "enter");
  expect(app.placeName(state.channel)).toBe("#four");
  navigation.open(null);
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
  expect(navigation.drawer().items).toEqual([]);
  navigation.leave();
  app.views = views;
});
