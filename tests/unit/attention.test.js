/** What each person has not seen yet. */
import { afterAll, expect, test } from "bun:test";
import { stateKey } from "../../src/guri.js";
import { client, close, createGateway, createGuri, provider, say, until } from "../setup.js";

const guri = createGateway();
const screens = [];
afterAll(() => {
  screens.forEach(({ stop }) => stop());
  guri.close();
});

/** A screen of somebody, that says what it has in front of them with `look(channel, message)`. */
async function openScreen(name) {
  const screen = await client(guri).login(name);
  screens.push(screen);
  await screen.listen();
  await until(() => screen.of("ready").length);
  const { screen: number } = screen.of("hello")[0];
  screen.look = (channel, message = guri.lastId()) => screen.ask(`PUT /screens/${number}`, { channel, message });
  screen.unseen = (path) => screen.of("channel").findLast((row) => row.path === path)?.unseen;
  return screen;
}
const unseen = (name, path, one = guri) => one.attention.unseen(name).get(one.channelId(path)) ?? 0;

test("a message is new for everybody but who wrote it, until a screen of theirs has it in front", async () => {
  const [emilia, other, ana] = [await openScreen("emilia"), await openScreen("emilia"), await openScreen("ana")];
  expect(emilia.unseen("terminal")).toBe(0);
  await say(guri, "@guri hello");
  await until(() => emilia.unseen("terminal") === 1 && ana.unseen("terminal") === 2);
  await emilia.look("terminal");
  await until(() => emilia.unseen("terminal") === 0 && other.unseen("terminal") === 0);
  expect(ana.unseen("terminal")).toBe(2);
  await say(guri, "another", "terminal", "ana");
  await until(() => other.unseen("terminal") === 1);
  expect(unseen("ana", "terminal")).toBe(2);
});

test("only what was in front is seen, and it never goes back", async () => {
  const emilia = await openScreen("emilia");
  await emilia.look("terminal");
  const first = guri.lastId();
  for (const text of ["one", "two", "three"]) await say(guri, text, "terminal", "ana");
  await emilia.look("terminal", first + 1);
  await until(() => emilia.unseen("terminal") === 2);
  await emilia.look("terminal", first);
  expect(unseen("emilia", "terminal")).toBe(2);
  await emilia.look("terminal", first + 1_000_000);
  expect(unseen("emilia", "terminal")).toBe(0);
  await say(guri, "four", "terminal", "ana");
  expect(unseen("emilia", "terminal")).toBe(1); // a number from the future did not hide it
});

test("whether one of the new ones notifies a person is said apart, and it is what they chose for the channel", async () => {
  const notifies = () => guri.attention.countsOf("emilia").get(guri.channelId("terminal")).notifies;
  const emilia = await openScreen("emilia");
  await emilia.look("terminal");
  expect(notifies()).toBe(false);
  await say(guri, "for nobody", "terminal", "ana");
  await say(guri, "I am @emilia", "terminal", "emilia");
  expect(notifies()).toBe(false);
  guri.attention.setLevel("emilia", guri.channelId("terminal"), "all");
  expect(notifies()).toBe(true);
  guri.attention.setLevel("emilia", guri.channelId("terminal"), "");
  await say(guri, "@emilia look", "terminal", "ana");
  expect(notifies()).toBe(true);
  guri.attention.setLevel("emilia", guri.channelId("terminal"), "nothing");
  expect(notifies()).toBe(false);
  guri.attention.setLevel("emilia", guri.channelId("terminal"), "");
  await emilia.look("terminal");
  expect(notifies()).toBe(false);
});

test("a message that was taken back is not new", async () => {
  await say(guri, "@guri hello", "terminal", "ana");
  const before = unseen("emilia", "terminal");
  const answer = Promise.withResolvers();
  provider.answers = [answer.promise];
  guri.send("@guri wait", { channel: "terminal", author: "ana" });
  await until(() => guri.reading.get(stateKey("guri", guri.channelId("terminal"))) === guri.lastId());
  const { id } = guri.send("@guri wrong", { channel: "terminal", author: "ana" });
  expect(unseen("emilia", "terminal")).toBe(before + 2);
  guri.take(id, "ana");
  expect(unseen("emilia", "terminal")).toBe(before + 1);
  answer.resolve("done");
});

test("nobody gets a count of a channel where they are not, or knows that there is one inside", async () => {
  const ana = await openScreen("ana");
  await ana.look("terminal");
  await say(guri, "for me", "guri/emilia");
  guri.saveConfig({ ...guri.config, channels: { ...guri.config.channels, "terminal/secret": { private: true } } });
  guri.readConfig();
  guri.create("terminal/secret", "emilia");
  await say(guri, "quiet", "terminal/secret");
  await ana.ask("GET /channels");
  expect(unseen("ana", "terminal")).toBe(0);
  expect(JSON.stringify([ana.events, await ana.ask("GET /channels")])).not.toMatch(/secret|guri\/emilia/);
  await expect(ana.look("terminal/secret")).rejects.toMatchObject({ status: 403 });
  await expect(ana.look("guri/emilia")).rejects.toMatchObject({ status: 403 });
});

test("a screen is only of its person", async () => {
  const [emilia, ana] = [await openScreen("emilia"), await openScreen("ana")];
  const { screen } = emilia.of("hello")[0];
  await expect(ana.ask(`PUT /screens/${screen}`, { channel: "terminal", message: 1 })).rejects.toMatchObject({ status: 404 });
});

test("what was there before somebody gets in is not new for them", async () => {
  guri.create("sales", "emilia");
  guri.create("sales/old", "emilia");
  for (const path of ["sales", "sales/old"]) await say(guri, "from before", path);
  guri.join("sales", "ana");
  expect([unseen("ana", "sales"), unseen("ana", "sales/old")]).toEqual([0, 0]);
  await say(guri, "from now", "sales/old");
  expect(unseen("ana", "sales/old")).toBe(1);
  guri.saveAgent({ name: "bea", model: null, password: null });
  guri.join("terminal", "bea");
  expect(unseen("bea", "terminal")).toBe(0);
});

test("a guri from before starts with everything seen, and what is new stays new when it opens again", async () => {
  let one = createGuri();
  await say(one, "old", "terminal", "ana");
  one.sql("DROP TABLE seen");
  close(one);
  one = createGuri(one.dir);
  expect(unseen("emilia", "terminal", one)).toBe(0);
  await say(one, "new", "terminal", "ana");
  close(one);
  one = createGuri(one.dir);
  expect(unseen("emilia", "terminal", one)).toBe(1);
  close(one);
});
