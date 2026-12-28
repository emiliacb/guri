/** What the desktop shows of the machines of the agents. The words are in tests/unit/machines.test.js. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createDesktop } from "../desktop.js";
import { addPlugin, createData, createGateway, provider, until } from "../setup.js";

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
  guri.attention.setLevel("guri", guri.channelId("terminal"), "all"); // its computer is seen with nobody named
  guri.onChange();
});
afterAll(() => desktop.stop());

test("the computer of an agent is in its button, and in the work while it starts", async () => {
  await does("asleep");
  const says = () => desktop.nodes().find((node) => node.key === "host")?.label;
  await until(() => says() === "The computer of guri is asleep. It wakes up when it has to run something", () => `asleep, and not ${says()}`);
  expect(shown()).not.toContain("computer");
  await press("host");
  await sees("The computer of guri is asleep");
  await key("escape");
  const answer = Promise.withResolvers();
  provider.answers = [answer.promise];
  await does("starting");
  await until(() => says() === "Starting the computer of guri for this channel · 1s", () => `it counts, and not ${says()}`); // nobody works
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

test("with nobody named, one that failed or is starting is seen, and one that sleeps is not", async () => {
  const channel = guri.channelId("sales");
  const says = () => desktop.nodes().find((node) => node.key === "host")?.label;
  await does("failed", { channel });
  await press("#sales");
  await until(() => says()?.includes("did not start"), () => `it failed, and not ${says()}`);
  await does("asleep", { channel });
  await until(() => !says(), () => `nothing, and not ${says()}`);
  await does("starting", { channel });
  await until(() => says()?.startsWith("Starting the computer"), () => `it starts, and not ${says()}`);
});
