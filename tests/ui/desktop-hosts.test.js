/** Choosing where what a person asks for runs, in the window. What runs is in tests/unit/hosts.test.js. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createDesktop } from "../desktop.js";
import { addPlugin, createData, createGateway, until } from "../setup.js";

const dir = createData();
addPlugin(dir, "far", 'export const run = () => ({ output: "from far", errors: "", code: 0 }); export const place = () => ({ text: "far", commands: "far away" });', {
  "host/far/run": { function: "run", title: "Far server", help: "run it far", when: "far" }, "host/far/place": { function: "place", help: "how far is", when: "far" },
});
addPlugin(dir, "shut", 'export const run = () => ({ output: "", errors: "", code: 0 }); export const place = () => ({ text: "shut", commands: "none" });', {
  "host/shut/run": { function: "run", title: "Shut server", help: "run it shut", when: "shut", key: { name: "shut-key", title: "key of shut", url: "https://example.com", env: "SHUT_KEY" } }, "host/shut/place": { function: "place", help: "how shut is", when: "shut" },
});
const guri = createGateway(dir);
const desktop = createDesktop(guri);
const { key, press, sees, shown, write, nodes } = desktop;
const runsIn = (place) => until(() => nodes().some(({ label }) => label?.replace("Auto. ", "") === `Runs in ${place}`), `it runs in ${place}`);

beforeAll(async () => {
  guri.create("sales", "emilia");
  await desktop.open();
  await desktop.login();
  await press("#terminal");
  for (const path of ["terminal", "sales"]) guri.attention.setLevel("guri", guri.channelId(path), "all"); // the computer is seen with nobody named
  guri.onChange();
});
afterAll(() => desktop.stop());

test("where it runs is next to where they write, only when there is more than one place", async () => {
  expect(shown()).not.toContain("Near computer");
  guri.saveConfig(guri.config = { ...guri.config, plugins: { ...guri.config.plugins, far: {} } });
  guri.readPaths();
  guri.onChange();
  await runsIn("Far server");
  expect(nodes().find(({ key }) => key === "value of host").s).toBe("Auto");
  await press("host");
  await sees("Auto runs in Far server now");
  expect(shown()).not.toContain("Run it in");
  await press("Near computer");
  await until(() => !shown().includes("Far server"), "the menu is closed");
  await runsIn("Near computer");
  await write("hello");
  await key("enter");
  await until(() => guri.find("m.author = 'emilia'").at(-1)?.content.host === "near", "it was sent there");
  await key("ctrl+o");
  await sees("Run it in");
  await press("Run it in");
  await press("Far server");
  await until(() => !shown().includes("Near computer"), "the other one");
});

test("each one is written over its own name in the bar", async () => {
  for (const [which, name] of [["place", "terminal"], ["host", "Far server"]]) {
    await press(which);
    const find = (key) => nodes().find((node) => node.key === key);
    expect([find(which).expanded, find(`value of ${which}`).s.replaceAll("\xa0", " "), find("find").value, find("writing").over.key]).toEqual([true, name, name, `value of ${which}`]);
    await key("escape");
    expect(find(which).expanded).toBe(false);
  }
});

test("on the home it is seen once an agent is going to work, and what is chosen there goes with the message", async () => {
  guri.create("plans", "emilia");
  await press("home");
  await desktop.isHome();
  expect(nodes().some(({ key }) => key === "host")).toBe(false);
  await press("place");
  await write("plans");
  await key("enter");
  await desktop.isHome();
  await write("@guri from the home");
  await runsIn("Far server");
  await press("host");
  await press("Near computer");
  await runsIn("Near computer");
  await key("enter");
  await until(() => guri.find("m.author = 'emilia' AND m.content ->> '$.text' = '@guri from the home'").at(-1)?.content.host === "near", "it was sent there");
  await press("#terminal");
});

test("one that cannot be used says so, and its computer is red", async () => {
  guri.saveConfig(guri.config = { ...guri.config, plugins: { ...guri.config.plugins, shut: {} }, defaults: { ...guri.config.defaults, host: "shut" } });
  guri.readPaths();
  guri.onChange();
  await press("#sales");
  await runsIn("Far server"); // the one of the settings cannot be used, so another one that a plugin adds
  await press("host");
  await sees("Auto: Far server, as Shut server cannot be used now");
  await key("escape");
  const { far: _, ...only } = guri.config.plugins;
  guri.saveConfig(guri.config = { ...guri.config, plugins: only });
  guri.readPaths();
  guri.paths.delete("host/near/run");
  guri.onChange();
  const button = await until(() => nodes().find(({ label }) => label === "No place to run · Open Computers. Shut server cannot be used now"), "it says so");
  expect(button.in[0]).toMatchObject({ color: "bad" });
  expect(nodes().find(({ label }) => label === "Add").in[0]).toMatchObject({ color: "quiet" });
});

test("with no place where an agent can run it says so before they write, only when one is going to work, and opens Computers", async () => {
  const { shut: _, ...only } = guri.config.plugins;
  guri.saveConfig(guri.config = { ...guri.config, plugins: only, defaults: { ...guri.config.defaults, host: undefined } });
  guri.readPaths();
  guri.paths.delete("host/near/run");
  guri.attention.setLevel("guri", guri.channelId("plans"), "mentions");
  guri.onChange();
  const isSaid = () => shown().includes("No place to run · Open Computers");
  await press("#plans");
  await until(() => !isSaid(), "nothing is said where no agent hears");
  await write("@guri run it");
  await until(isSaid, "it says so");
  await key("enter");
  await press("#sales");
  await until(isSaid, "it says so with nothing written");
  await press("host");
  await until(() => nodes().some(({ s }) => s === "Where the agents run, and how loaded their computers are"), "Computers is open");
});
