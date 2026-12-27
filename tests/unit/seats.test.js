import { expect, test } from "bun:test";
import { queueText } from "../../src/machines.js";
import { seenBy } from "../../src/rows.js";
import { when } from "../../src/thread.js";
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
  expect(guri.chats.rowOf(chats[9])).toMatchObject({ state: "todo", queued: { before: 0 } });
  expect(queueText(guri.chats.rowOf(chats[8]).queued)).toBe("Waiting for the model · 1 before");
  expect(workIn(guri, chats[9])).toMatchObject({ bot: "guri", queued: { before: 0 } });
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

test("a host with room for one has one turn, and the others do not wait for it", async () => {
  const dir = createData();
  addPlugin(dir, "small", "export const run = () => ({ output: '' }); export const place = () => ({ text: 'far' }); export const room = () => ({ turns: 1 });", {
    "host/small/run": { function: "run", title: "Small", help: "runs" }, "host/small/room": { function: "room", help: "how many" }, "host/small/place": { function: "place", help: "what it is" },
  });
  const guri = createGuri(dir);
  await guri.call("agent/machines/refresh");
  const { asked, chats } = crowd(guri, 3, "small");
  await began(1);
  guri.send("here", { channel: "guri/emilia", author: "emilia", host: "here" });
  await Bun.sleep(20);
  expect(provider.requests).toHaveLength(2);
  expect(chats.map((id) => guri.chats.rowOf(id).queued).filter(Boolean).map(queueText).sort()).toEqual(["Waiting for a computer · 1 before · the one ahead began 1s ago", "Waiting for a computer · the one ahead began 1s ago"]);
  asked[0].resolve("done");
  await began(3);
  for (const { resolve } of asked) resolve("done");
  await settle(guri);
  close(guri);
});

test("with few starts of machines left, what no person just wrote waits, and one that has its machine does not", async () => {
  const dir = createData();
  addPlugin(dir, "small", "export const run = () => ({ output: '' }); export const place = () => ({ text: 'far' }); export const room = () => globalThis.roomForTests; export const list = () => globalThis.machinesForTests;", {
    "host/small/run": { function: "run", title: "Small", help: "runs" }, "host/small/room": { function: "room", help: "how many" }, "host/small/place": { function: "place", help: "what it is" }, "host/small/list": { function: "list", help: "which" },
  });
  const guri = createGuri(dir);
  const join = (name) => { const id = guri.channelId(name); guri.join(name, "emilia"); return id; };
  const routine = (name) => guri.dispatch({ channel: join(name), author: "emilia", content: { text: "@guri every day", asked, host: "small" } }).channel;
  const { id: asked } = guri.send("something", { channel: "terminal", author: "ana" });
  const set = async (room, machines = []) => {
    Object.assign(globalThis, { roomForTests: room, machinesForTests: machines });
    await guri.call("agent/machines/refresh");
    await Bun.sleep(20);
  };
  const later = Date.now() + 60_000;
  await set({ starts: 0, again: later, next: later });
  const first = routine("one");
  routine("two");
  routine("three");
  guri.pump();
  await Bun.sleep(20);
  expect(provider.requests).toHaveLength(0);
  expect(queueText(workIn(guri, first).queued)).toBe(`Small starts no more computers for now · next at ${when(later)}`);
  guri.create("@guri/now", "emilia", "emilia", "now", "small");
  await began(1);
  await set({ starts: 0, again: later, next: later }, [{ bot: "guri", channel: first, person: "emilia", state: "on" }]);
  expect(provider.requests).toHaveLength(2);
  await set({ starts: 1, again: later, next: later });
  expect(provider.requests).toHaveLength(2); // two wait for one start, so each one waits for its hour
  provider.answers = [Promise.withResolvers().promise];
  await set({ starts: 1, again: later, next: Date.now() - 1 });
  expect(provider.requests).toHaveLength(3); // and the other one waits until that one has its machine
  await set({ starts: 5, again: later, next: later });
  expect(provider.requests).toHaveLength(4);
  for (const { stop } of guri.turnsIn(guri.channelId("two"))) stop("emilia");
  await guri.stop();
  close(guri);
});
