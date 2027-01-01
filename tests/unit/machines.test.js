/** What the machines of the bots do, as a plugin says it and each person gets it. */
import { afterAll, expect, test } from "bun:test";
import { startWork } from "../../src/gateway.js";
import { NOT_HIDDEN, both, machineLines, machineText } from "../../src/machines.js";
import { loadingText } from "../../src/ui.js";
import { addPlugin, client, createData, createGateway, until } from "../setup.js";

const dir = createData();
let list = [];
globalThis.machinesForTests = () => list;
addPlugin(dir, "machines", "export const machines = () => globalThis.machinesForTests(); export const wake = (_, { starter }) => { throw new Error('no machine for ' + starter); };", {
  "agent/machines": { function: "machines", when: "machines" }, "agent/wake": { function: "wake", when: "machines" },
});
const guri = createGateway(dir);
const open = [];
afterAll(() => {
  open.forEach(({ stop }) => stop());
  guri.close();
});

async function listen(name) {
  const screen = await client(guri).login(name);
  open.push(screen);
  await screen.listen();
  await until(() => screen.of("ready").length);
  return screen;
}
const terminal = guri.channelId("terminal");
const last = (screen) => screen.of("channel").findLast(({ id }) => id === terminal);

test("without a plugin of machines nothing is said of them", async () => {
  const screen = await listen("emilia");
  await guri.call("agent/machines/refresh");
  expect(JSON.stringify(screen.events)).not.toContain("machines");
});

test("each person gets what their machines do, in the row of the channel, and never the ones of another person", async () => {
  guri.saveConfig(guri.config = { ...guri.config, plugins: { machines: {} } });
  guri.readPaths();
  const [emilia, ana] = [await listen("emilia"), await listen("ana")];
  const one = { bot: "guri", channel: terminal, person: "emilia", state: "starting", at: 5 };
  list = [{ ...one, secret: "x" }, { ...one, bot: "stranger" }];
  await guri.call("agent/machines/refresh");
  await until(() => last(emilia).machines);
  expect(last(emilia).machines).toEqual([{ bot: "guri", state: "starting", at: 5 }]);
  expect((await emilia.ask("GET /channels")).find(({ id }) => id === terminal)).toEqual(last(emilia));
  expect(emilia.of("channel").filter(({ id, machines }) => id !== terminal && machines)).toEqual([]);

  list = [{ ...one, state: "failed", text: "why", again: 9 }];
  await guri.call("agent/machines/refresh");
  await until(() => last(emilia).machines[0].state === "failed");
  expect(last(emilia).machines).toEqual([{ bot: "guri", state: "failed", at: 5, text: "why", again: 9 }]);
  list = [];
  await guri.call("agent/machines/refresh");
  await until(() => !last(emilia).machines);
  expect(JSON.stringify([ana.events, await ana.ask("GET /channels")])).not.toContain("machines");
});

test("why the machine of a person did not start is told only to them", async () => {
  const [emilia, ana] = [await listen("emilia"), await listen("ana")];
  const { error } = console;
  console.error = () => {};
  try {
    await emilia.ask("POST /messages", { channel: "terminal", text: "@guri hello" });
    await until(() => emilia.of("notice").length);
  } finally { console.error = error; }
  await until(() => ana.of("message").length === 2);
  expect(emilia.of("notice")).toEqual([{ channel: terminal, text: "guri: no machine for emilia" }]);
  expect(ana.of("notice")).toEqual([]);
});

test("a gateway that opens asks for them, and a plugin that fails does not stop it", async () => {
  list = [{ bot: "guri", channel: terminal, person: "emilia", state: "asleep" }];
  const again = createGateway(createData());
  addPlugin(again.dir, "machines", "export const machines = () => globalThis.machinesForTests();", { "agent/machines": "machines" });
  again.close();
  again.readPaths();
  const { serve } = await import("../../src/server.js");
  const stop = serve(again);
  await startWork(again);
  const screen = await client(again).login("emilia");
  await until(async () => (await screen.ask("GET /channels")).some(({ machines }) => machines?.[0].state === "asleep"));
  const { error } = console;
  const said = [];
  console.error = (text) => said.push(text);
  globalThis.machinesForTests = () => { throw new Error("broken"); };
  await again.call("agent/machines/refresh");
  Object.assign(console, { error });
  expect(said).toEqual([expect.stringMatching(/^agent\/machines: Error(\n|$)/), "agent/machines: broken"]);
  expect(said[0]).not.toContain("broken"); // what it says can have the text of a person
  expect(await screen.ask("GET /health")).toEqual({ ok: true });
  stop();
});

test("the words of what a machine does", () => {
  const now = Date.now();
  const texts = (...machines) => machineLines(machines.map((one) => ({ called: one.bot, ...one })), now).map(({ text }) => text);
  const starting = { bot: "claude", called: "Claude the Second", state: "starting", at: now - 12_100 };
  expect(machineText(starting, now)).toBe("Starting the computer of Claude the Second for this channel · 12s");
  expect(machineText({ ...starting, state: "waking", at: now + 9_000 }, now)).toBe("Waking up the computer of Claude the Second · 0s");
  expect(machineText({ ...starting, text: "too many", again: now + 41_500 }, now)).toBe("Starting the computer of Claude the Second for this channel: too many. It tries again in 42s");
  expect(machineText({ ...starting, state: "failed", text: "no key" }, now)).toBe("The computer of Claude the Second did not start: no key");
  expect(machineText({ ...starting, state: "failed", text: "too many", again: now + 3_500_000 }, now)).toBe("The computer of Claude the Second did not start: too many. Write to @Claude again in 59 min");
  expect(machineText({ ...starting, state: "failed", text: "too many", again: now - 1 }, now)).toBe("The computer of Claude the Second did not start: too many. Write to @Claude again now");
  expect(loadingText({ type: "step", machine: starting }, now)).toEndWith(" Starting the computer of Claude the Second for this channel · 12s · Esc stops it");
  expect(loadingText({ type: "step" }, 3_000)).toEndWith(" thinking 3s · Esc stops it");

  expect(texts({ bot: "claude", state: "on" })).toEqual([]);
  expect(texts({ bot: "claude", state: "on", text: "its files are gone" })).toEqual(["The computer of claude is new: its files are gone"]);
  expect(texts({ bot: "claude", state: "on", text: both("its files are gone", `${NOT_HIDDEN}no nono`) })).toEqual(["The computer of claude is new: its files are gone. The keys are not hidden from the agents in it: no nono"]);
  expect(texts({ bot: "claude", state: "asleep" })).toEqual(["The computer of claude is asleep. It wakes up when it has to run something"]);
  expect(machineLines([{ called: "a", state: "asleep" }, { ...starting, called: "b" }, { called: "c", state: "asleep" }], now).map(({ text, moves }) => [text, moves])).toEqual([
    ["Starting the computer of b for this channel · 12s", true], ["The computers of a and c are asleep. Each one wakes up when it has to run something", false]]);
});
