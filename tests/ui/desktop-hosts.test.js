/** Choosing where what a person asks for runs, in the window. What runs is in tests/unit/hosts.test.js. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createDesktop } from "../desktop.js";
import { addPlugin, createData, createGateway, until } from "../setup.js";

const dir = createData();
addPlugin(dir, "far", 'export const run = () => ({ output: "from far", errors: "", code: 0 }); export const place = () => ({ text: "far", commands: "far away" });', {
  "host/far/run": { function: "run", title: "Far server", help: "run it far", when: "far" }, "host/far/place": { function: "place", help: "how far is", when: "far" },
});
const guri = createGateway(dir);
const desktop = createDesktop(guri);
const { key, press, sees, shown, write, nodes } = desktop;
const runsIn = (place) => until(() => nodes().some(({ label }) => label === `Runs in ${place}`), `it runs in ${place}`);

beforeAll(async () => {
  await desktop.open();
  await desktop.login();
  await press("#terminal");
});
afterAll(() => desktop.stop());

test("where it runs is next to where they write, only when there is more than one place", async () => {
  expect(shown()).not.toContain("Gateway computer");
  guri.saveConfig(guri.config = { ...guri.config, plugins: { ...guri.config.plugins, far: {} } });
  guri.readPaths();
  guri.onChange();
  await runsIn("Far server");
  await press("host");
  expect(shown()).not.toContain("Run it in");
  await press("Gateway computer");
  await until(() => !shown().includes("Far server"), "the menu is closed");
  await runsIn("Gateway computer");
  await write("hello");
  await key("enter");
  await until(() => guri.find("m.author = 'emilia'").at(-1)?.content.host === "here", "it was sent there");
  await key("ctrl+o");
  await sees("Run it in");
  await press("Run it in");
  await press("Far server");
  await until(() => !shown().includes("Gateway computer"), "the other one");
});
