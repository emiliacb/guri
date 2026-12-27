import { expect, test } from "bun:test";
import { seenBy } from "../../src/rows.js";
import { addPlugin, close, createData, createGuri, provider, settle, until } from "../setup.js";

/** Opens a chat for each one, whose answers only come when the test says. */
function crowd(guri, count, host) {
  const asked = Array.from({ length: count }, () => Promise.withResolvers());
  provider.answers = asked.map(({ promise }) => promise);
  const chats = asked.map((_, i) => guri.create(`@guri/chat ${i}`, "emilia", "emilia", `goal ${i}`, host));
  return { asked, chats };
}
const began = (count) => until(() => provider.requests.length === count, () => `${count} requests, and there were ${provider.requests.length}`);
const stateIn = (guri, channel) => guri.chats.rowOf(channel).state;
const workIn = (guri, channel) => seenBy(guri, "emilia").rows.work.find(({ id }) => id === channel);

test("eight turns ask the model at once, and who ends gives the place to the next one", async () => {
  const guri = createGuri();
  const { asked, chats } = crowd(guri, 10);
  await began(8);
  await Bun.sleep(20);
  expect(provider.requests).toHaveLength(8);
  expect(stateIn(guri, chats[0])).toBe("working");
  expect(guri.chats.rowOf(chats[9])).toMatchObject({ state: "todo", step: "Waiting for others to end" });
  expect(workIn(guri, chats[9])).toMatchObject({ bot: "guri", queued: true });
  expect(workIn(guri, chats[9]).busy).toBeFalsy();
  asked[0].resolve("done");
  await began(9);
  expect(stateIn(guri, chats[9])).toBe("working"); // the newest of what they wrote
  expect(stateIn(guri, chats[8])).toBe("todo");
  for (const { resolve } of asked) resolve("done");
  await began(10);
  await settle(guri);
  close(guri);
});

test("a person stops what waits for a place, and it asks no model", async () => {
  const guri = createGuri();
  const { asked, chats } = crowd(guri, 9);
  await began(8);
  await guri.call("DELETE /channels/:channel/turn", { channel: chats[8] }, { person: "emilia" });
  expect(guri.chats.rowOf(chats[8])).toMatchObject({ state: "stopped", step: "Stopped by emilia" });
  for (const { resolve } of asked) resolve("done");
  await settle(guri);
  expect(provider.requests).toHaveLength(8);
  close(guri);
});

test("when a model says that they are too many, half of them ask at once", async () => {
  const guri = createGuri();
  const { asked } = crowd(guri, 14);
  await began(8);
  const crowded = () => Object.assign(new Error("Claude answered 429"), { crowded: true });
  for (const { reject } of asked.slice(0, 2)) reject(crowded()); // both were asked before the first one failed, so it counts once
  for (const { resolve } of asked.slice(2, 6)) resolve("done"); // the two that failed wait to try again, in their places
  await Bun.sleep(50);
  expect(provider.requests).toHaveLength(8);
  asked[6].resolve("done");
  await began(9);
  for (const { resolve } of asked) resolve("done");
  await guri.stop(); // the two that wait to try again
  close(guri);
});

test("a host with room for one has one turn of what no person just wrote, and nobody else waits for it", async () => {
  const dir = createData();
  addPlugin(dir, "small", "export const run = () => ({ output: '' }); export const place = () => ({ text: 'far' }); export const room = () => 1;", {
    "host/small/run": { function: "run", title: "Small", help: "runs" }, "host/small/room": { function: "room", help: "how many" }, "host/small/place": { function: "place", help: "what it is" },
  });
  const guri = createGuri(dir);
  await guri.call("agent/machines/refresh");
  const { id: asked } = guri.send("something", { channel: "terminal", author: "ana" });
  const first = Promise.withResolvers();
  provider.answers = [first.promise];
  for (const name of ["one", "two"]) guri.dispatch({ channel: guri.channelId(name), author: "emilia", content: { text: "@guri every day", asked, host: "small" } });
  guri.pump();
  await began(1);
  await Bun.sleep(20);
  expect(provider.requests).toHaveLength(1);
  guri.send("here", { channel: "guri/emilia", author: "emilia", host: "here" });
  guri.create("@guri/now", "emilia", "emilia", "now", "small");
  await began(3);
  first.resolve("done");
  await began(4);
  await settle(guri);
  close(guri);
});

test("a chat that is done while it waits in the middle of a tool has the result of the tool", async () => {
  const guri = createGuri();
  guri.stopped = true; // as when it opens again and there is no place yet
  const channel = guri.create("@guri/one", "emilia", "emilia", "one");
  const blocks = [{ type: "tool_use", id: "a", name: "bash", input: {} }];
  guri.dispatch({ channel, author: "guri", content: { blocks }, read: guri.lastId() });
  guri.meet("guri", channel, "emilia");
  expect(guri.find("m.channel = ? AND m.content ->> '$.call' = 'a'", channel)[0].content).toMatchObject({ result: "Error: emilia stopped it before it started", failed: true });
  expect(stateIn(guri, channel)).toBe("done");
  close(guri);
});
