import { expect, test } from "bun:test";
import { startWork } from "../../src/gateway.js";
import { queueText } from "../../src/machines.js";
import { seenBy } from "../../src/rows.js";
import { when } from "../../src/thread.js";
import { addPlugin, close, createData, createGuri, provider, rest, settle, until } from "../setup.js";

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
  expect(queueText(guri.chats.rowOf(chats[8]).queued, Date.now())).toBe("Waiting for the model · 1 before");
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

test("a host with room for one has one turn of what no person just wrote, and nobody else waits for it", async () => {
  const dir = createData();
  addPlugin(dir, "small", "export const run = () => ({ output: '' }); export const place = () => ({ text: 'far' }); export const room = () => ({ turns: 1 });", {
    "host/small/run": { function: "run", title: "Small", help: "runs" }, "host/small/room": { function: "room", help: "how many" }, "host/small/place": { function: "place", help: "what it is" },
  });
  const guri = createGuri(dir);
  await guri.call("agent/machines/refresh");
  const { id: asked } = guri.send("something", { channel: "terminal", author: "ana" });
  const first = Promise.withResolvers();
  provider.answers = [first.promise];
  const [, two] = ["one", "two"].map((name) => {
    const channel = guri.channelId(name);
    guri.join(name, "emilia");
    return channel;
  });
  for (const name of ["one", "two"]) guri.dispatch({ channel: guri.channelId(name), author: "emilia", content: { text: "@guri every day", asked, host: "small" } });
  guri.pump();
  await began(1);
  await Bun.sleep(20);
  expect(provider.requests).toHaveLength(1);
  expect(queueText(workIn(guri, two).queued, Date.now())).toBe("Waiting for a computer · the one ahead began 1s ago");
  guri.send("here", { channel: "guri/emilia", author: "emilia", host: "near" });
  guri.create("@guri/now", "emilia", "emilia", "now", "small");
  await began(3);
  first.resolve("done");
  await began(4);
  await settle(guri);
  close(guri);
});

test("with few starts of machines left, what would wake a machine and no person just wrote waits", async () => {
  const dir = createData();
  addPlugin(dir, "small", "export const run = () => ({ output: '' }); export const place = () => ({ text: 'far' }); export const room = () => globalThis.roomForTests; export const list = () => globalThis.machinesForTests;", {
    "host/small/run": { function: "run", title: "Small", help: "runs" }, "host/small/room": { function: "room", help: "how many" }, "host/small/place": { function: "place", help: "what it is" }, "host/small/list": { function: "list", help: "which" },
  });
  const guri = createGuri(dir);
  const join = (name) => { const id = guri.channelId(name); guri.join(name, "emilia"); return id; };
  const routine = (name) => guri.dispatch({ channel: join(name), author: "emilia", content: { text: "@guri every day", asked, host: "small" } }).channel;
  const { id: asked } = guri.send("something", { channel: "terminal", author: "ana" });
  const machines = ["one", "two", "three"].map((name) => ({ bot: "guri", channel: guri.channelId(name), person: "emilia", state: "asleep" }));
  const set = async (room) => {
    Object.assign(globalThis, { roomForTests: room, machinesForTests: machines });
    await guri.call("agent/machines/refresh");
    await rest(guri);
  };
  const later = Date.now() + 60_000;
  await set({ starts: 0, again: later, next: later });
  const first = routine("one");
  routine("two");
  routine("three");
  guri.pump();
  await Bun.sleep(20);
  expect(provider.requests).toHaveLength(0);
  expect(queueText(workIn(guri, first).queued, Date.now())).toBe(`Small starts no more computers for now · next at ${when(later)}`);
  guri.create("@guri/now", "emilia", "emilia", "now", "small");
  routine("no machine"); // it may never use one, and the host says no if it does
  guri.pump();
  await began(2);
  machines[0].state = "on";
  await set({ starts: 0, again: later, next: later });
  expect(provider.requests).toHaveLength(3);
  await set({ starts: 1, again: later, next: later });
  expect(provider.requests).toHaveLength(3); // two wait for one start, so each one waits for its hour
  provider.answers = [Promise.withResolvers().promise];
  await set({ starts: 1, again: later, next: Date.now() - 1 });
  expect(provider.requests).toHaveLength(4); // and the other one waits until that one has its machine
  await set({ starts: 5, again: later, next: later });
  expect(provider.requests).toHaveLength(5);
  for (const { stop } of guri.turnsIn(guri.channelId("two"))) stop("emilia");
  await guri.stop();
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

test("the first turns wait until the hosts say their room, and one that fails or does not answer stops nobody", async () => {
  for (const [room, asks, most] of [[async () => ({ starts: 0, again: Date.now() + 60_000 }), 0], [() => { throw new Error("no room"); }, 1], [() => new Promise(() => {}), 1, 100]]) {
    const dir = createData();
    Object.assign(globalThis, { roomForTests: room, machinesForTests: [] });
    addPlugin(dir, "small", "export const run = () => ({ output: '' }); export const place = () => ({ text: 'far' }); export const room = () => globalThis.roomForTests(); export const list = () => globalThis.machinesForTests;", {
      "host/small/run": { function: "run", title: "Small", help: "runs" }, "host/small/room": { function: "room", help: "how many" }, "host/small/place": { function: "place", help: "what it is" }, "host/small/list": { function: "list", help: "which" },
    });
    const guri = createGuri(dir);
    const { id: asked } = guri.send("something", { channel: "terminal", author: "ana" });
    const channel = guri.channelId("one");
    globalThis.machinesForTests.push({ bot: "guri", channel, person: "emilia", state: "asleep" });
    guri.dispatch({ channel, author: "emilia", content: { text: "@guri every day", asked, host: "small" } });
    await startWork(guri, most);
    await rest(guri);
    expect(provider.requests).toHaveLength(asks);
    await guri.stop();
    close(guri);
  }
});
