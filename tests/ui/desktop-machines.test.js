/** What the desktop shows of the machines of the agents. The words are in tests/unit/machines.test.js. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createDesktop } from "../desktop.js";
import { addPlugin, createData, createGateway, provider } from "../setup.js";

const dir = createData();
let list = [];
globalThis.machinesForDesktop = () => list;
addPlugin(dir, "machines", "export const machines = () => globalThis.machinesForDesktop();", { "agent/machines": "machines" });
const guri = createGateway(dir);
const desktop = createDesktop(guri);
const { key, press, sees, shown, write } = desktop;

function does(state, more) {
  list = [{ bot: "guri", channel: guri.channelId("terminal"), person: "emilia", state, at: Date.now(), ...more }];
  return guri.call("agent/machines/refresh");
}

beforeAll(async () => {
  guri.create("sales", "emilia");
  await desktop.open();
  await desktop.login();
  await press("#terminal");
});
afterAll(() => desktop.stop());

test("the computer of an agent is a quiet line, and the work while it starts", async () => {
  await does("asleep");
  await sees("The computer of guri is asleep. It wakes up when it has to run something");
  const answer = Promise.withResolvers();
  provider.answers = [answer.promise];
  await does("starting");
  await sees("Starting the computer of guri for this channel · 1s"); // nobody works, and it counts
  await write("@guri hello");
  await key("enter");
  await sees("Stop");
  expect(shown().match(/Starting the computer/g)).toHaveLength(1);
  await does("on");
  await sees("Thinking");
  answer.resolve("the answer");
  await sees("the answer");
  expect(shown()).not.toContain("computer");
});

test("the settings draw the computers that hang from the gateway, and a click opens one", async () => {
  await does("asleep", { host: "here" });
  await write("/settings machines");
  await key("enter");
  await sees("Gateway computer");
  await sees("@guri in #terminal");
  await press("Gateway computer, free");
  await sees("Commands run as who opened guri");
});
