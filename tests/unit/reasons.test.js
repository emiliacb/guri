/** Which messages notify each person, and why. */
import { afterAll, expect, test } from "bun:test";
import { Fatal } from "../../src/guri.js";
import { addPlugin, addRoutine, client, createGateway, createGuri, provider, say, settle, until } from "../setup.js";

// Who is not the owner has no place for commands here, and the channel says it once with a message that notifies nobody.
/** Why each message of a channel notifies a person, or a - for the ones that do not. */
const reasons = (guri, path, person = "emilia", after = 0) => guri.find("c.path = ? AND m.id > ? AND m.content ->> '$.text' IS NOT NULL", path, after).map((message) => guri.attention.reasonFor(person, message) ?? "-").join(" ");
function withHelper(guri = createGuri()) {
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.config.defaults.bots = ["guri", "helper"];
  guri.saveConfig(guri.config);
  return guri;
}
const setLevel = (guri, path, level, person = "emilia") => guri.attention.setLevel(person, guri.channelId(path), level);

test("in a channel only what is for the person notifies: an answer, a failure or their name", async () => {
  const guri = createGuri();
  provider.answers = ["hi", new Fatal("no money"), "hi ana", "tell @emilia"];
  for (const [text, author] of [["@guri hello", "emilia"], ["@guri again", "emilia"], ["@guri hello", "ana"], ["@guri tell her", "ana"], ["look, @emilia", "ana"], ["nothing", "ana"]]) await say(guri, text, "terminal", author);
  expect(reasons(guri, "terminal")).toBe("- answer - failed - - - - mention mention -");
  expect(reasons(guri, "terminal", "ana")).toBe("- - - - - - answer - answer - -");
});

test("the level of the channel decides the rest", async () => {
  const guri = createGuri();
  provider.answers = ["hi ana"];
  await say(guri, "@guri hello", "terminal", "ana");
  await say(guri, "@emilia look", "terminal", "ana");
  setLevel(guri, "terminal", "all");
  expect(reasons(guri, "terminal")).toBe("new - new mention");
  setLevel(guri, "terminal", "nothing");
  expect(reasons(guri, "terminal")).toBe("- - - -");
  await say(guri, "hello", "guri/emilia");
  expect(reasons(guri, "guri/emilia")).toBe("- answer");
  setLevel(guri, "guri/emilia", "nothing");
  expect(reasons(guri, "guri/emilia")).toBe("- -");
});

test("what an agent says of its chat is told as that, like the one of a person", async () => {
  const guri = createGuri();
  const path = "guri/emilia/page";
  const uses = (name, input) => [[["call", { path: name, input: JSON.stringify(input) }]], "I looked at it"];
  provider.at = { [path]: [...uses("chat/ask", { questions: ["Is it blue?"] }), ...uses("chat/failed", { why: "no paint" }), ...uses("chat/done", {})] };
  guri.create(path, "emilia", "emilia", "the page is there");
  await settle(guri);
  for (const text of ["yes", "try again"]) await say(guri, text, path);
  expect(reasons(guri, path)).toBe("- question - refused - done");
});

test("a person who writes in private notifies, and nobody else gets to know", async () => {
  const guri = createGuri();
  guri.send("hello @bea", { channel: guri.channelId("emilia/ana"), author: "ana" });
  guri.saveAgent({ name: "bea", model: null, password: null });
  expect([reasons(guri, "emilia/ana"), reasons(guri, "emilia/ana", "bea")]).toEqual(["new", "-"]);
  setLevel(guri, "emilia/ana", "all", "bea");
  expect(reasons(guri, "emilia/ana", "bea")).toBe("-");
});

test("steps, thumbs up, empty answers, new channels and names do not", async () => {
  const guri = createGuri();
  setLevel(guri, "terminal", "all");
  provider.answers = [[["bash", { command: "echo 1" }]], "👍", "", "done"];
  for (const text of ["@guri one", "@guri two"]) await say(guri, text);
  guri.create("terminal/trip", "ana");
  guri.rename(guri.channelId("terminal/trip"), "journey");
  guri.send("👍", { channel: "terminal", author: "ana" });
  expect(reasons(guri, "terminal")).toBe("- - - - - -");
});

test("what a routine answers notifies, and what it writes to start does not, for anybody", async () => {
  const guri = createGuri();
  await addRoutine(guri);
  guri.join("routines", "ana");
  setLevel(guri, "routines", "all", "ana");
  const [{ id }] = guri.find("c.path = 'routines'");
  const channel = guri.create("routines/check", "emilia");
  guri.dispatch({ channel, author: "emilia", content: { text: "@guri check the mail", asked: id, routine: id } });
  guri.pump();
  await settle(guri);
  expect([reasons(guri, "routines"), reasons(guri, "routines/check"), reasons(guri, "routines/check", "ana")]).toEqual(["- -", "- answer", "- new"]);
  guri.attention.fail("the routine failed", { channel: guri.channelId("routines"), asked: id, routine: id });
  expect([reasons(guri, "routines"), reasons(guri, "routines", "ana")]).toEqual(["- - failed", "- - -"]);
});

test("what the bots ask each other does not notify, and what comes out of it does", async () => {
  const guri = withHelper();
  setLevel(guri, "terminal", "all");
  provider.answers = ["@helper look for it", "@guri found", "it is there"];
  await say(guri, "@guri plan it");
  expect(reasons(guri, "terminal")).toBe("- - - answer");

  guri.channelId("guri/emilia/trip");
  const before = guri.lastId();
  provider.answers = [[["call", { path: "POST /messages", input: JSON.stringify({ channel: "guri/emilia/trip", text: "plan the trip" }) }]], "I am on it", "the plan"];
  await say(guri, "plan my trip there", "guri/emilia");
  expect([reasons(guri, "guri/emilia", "emilia", before), reasons(guri, "guri/emilia/trip")]).toEqual(["- answer", "- answer"]);
});

test("who stops a bot is not told that it stopped, and who asked is", async () => {
  const guri = createGuri();
  guri.join("terminal", "ana");
  provider.answers = [new Promise(() => {}), "after"];
  guri.send("@guri wait", { channel: "terminal", author: "ana" });
  await until(() => guri.turns.size);
  [...guri.turns.values()][0].stop.abort("emilia");
  await settle(guri);
  setLevel(guri, "terminal", "all");
  expect([reasons(guri, "terminal"), reasons(guri, "terminal", "ana")]).toEqual(["new - -", "- - failed"]);
});

test("what a bridge takes whole to the person does not, unless it is not theirs anymore", async () => {
  const guri = createGuri();
  addPlugin(guri.dir, "pigeon", "export const send = () => {};", { "bridge/pigeon/send": { function: "send", help: "is for the tests" } });
  guri.readPaths();
  guri.bridges.save({ links: [{ bridge: "pigeon", from: "7", name: "Emi", person: "emilia", channel: 1 }] });
  guri.send("@guri hello", { channel: "terminal", author: "emilia", via: { bridge: "pigeon", from: "7", to: "7" } });
  await settle(guri);
  expect(reasons(guri, "terminal")).toBe("- -");
  guri.bridges.save({ links: [] });
  expect(reasons(guri, "terminal")).toBe("- answer");
});

const gateway = createGateway();
const terminal = gateway.channelId("terminal");
const screens = [];
afterAll(() => {
  screens.forEach(({ stop }) => stop());
  gateway.close();
});

test("the reason goes in the event of the message, and not while a screen of the person has the channel in front", async () => {
  const open = async (name) => {
    const screen = await client(gateway).login(name);
    screens.push(screen);
    await screen.listen();
    await until(() => screen.of("ready").length);
    screen.look = (channel) => screen.ask(`PUT /screens/${screen.of("hello")[0].screen}`, { channel, message: gateway.lastId() });
    screen.notify = async (text) => (await until(() => screen.of("message").find(({ content }) => content.text === text), text)).notify;
    return screen;
  };
  const [emilia, other, ana] = [await open("emilia"), await open("emilia"), await open("ana")];
  await say(gateway, "@emilia one", "terminal", "ana");
  expect([await emilia.notify("@emilia one"), await other.notify("@emilia one"), await ana.notify("@emilia one")]).toEqual(["mention", "mention", undefined]);
  await emilia.look("terminal");
  await say(gateway, "@emilia two", "terminal", "ana");
  expect([await emilia.notify("@emilia two"), await other.notify("@emilia two")]).toEqual([undefined, undefined]);
  await emilia.look();
  await say(gateway, "@emilia three", "terminal", "ana");
  expect(await other.notify("@emilia three")).toBe("mention");
  await emilia.look("terminal");
  emilia.stop();
  await until(() => !gateway.attention.isLooking("emilia", terminal), "the gateway knows that it was closed");
  await say(gateway, "@emilia four", "terminal", "ana");
  expect(await other.notify("@emilia four")).toBe("mention");
  expect(JSON.stringify(await other.ask("GET /messages?channel=terminal"))).not.toContain("notify");
});
