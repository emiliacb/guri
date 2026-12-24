/** What the screens show of the machines of the agents. The words are in tests/unit/machines.test.js. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { addPlugin, createData, createGateway, provider, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const dir = createData();
let list = [];
globalThis.machinesForScreens = () => list;
addPlugin(dir, "machines", "export const machines = () => globalThis.machinesForScreens();", { "agent/machines": "machines" });
const guri = createGateway(dir);
const terminal = createTerminal(guri);

/** What the machine of guri does for emilia in #terminal. */
function does(state, more) {
  list = [{ bot: "guri", channel: guri.channelId("terminal"), person: "emilia", state, at: Date.now(), ...more }];
  return guri.call("agent/machines/refresh");
}

beforeAll(async () => {
  guri.create("sales", "emilia");
  await terminal.open();
  await terminal.press("#terminal\r");
}, 30_000);

afterAll(() => {
  terminal.screen.kill();
  guri.close();
});

test("the terminal says what a machine does in the place of the work, and in a quiet line without it", async () => {
  const { press, sees, shown } = terminal;
  await until(() => !shown().includes("No channel is open"));
  expect(shown()).not.toContain("computer");
  const answer = Promise.withResolvers();
  provider.answers = [answer.promise];
  await does("starting");
  await sees("Starting the computer of guri for this channel · 1s"); // nobody works, and it counts
  expect(shown()).not.toContain("Esc stops it");
  await press("@guri hello\r");
  await until(() => /Starting the computer of guri for this channel · \ds · Esc stops it/.test(shown()));
  expect(shown().match(/Starting the computer/g)).toHaveLength(1);
  await does("on");
  await sees("thinking");
  answer.resolve("the answer");
  await sees("the answer");
  expect(shown()).not.toContain("computer");
  await does("asleep");
  await sees("The computer of guri is asleep. It wakes up when you write to @guri");
  await does("waking");
  await sees("Waking up the computer of guri · ");
  await does("failed", { text: "there is no\x1b[2J money" });
  await sees("The computer of guri did not start: there is no money");
  await press("#sales\r");
  await until(() => !shown().includes("computer"));
  await press("#terminal\r");
}, 30_000);
