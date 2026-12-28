/** The computer of the gateway as a place, with the nono of tests/nono.js, which closes nothing. What the real one closes is in tests/real. */
import { afterEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pluginsOf } from "../../src/config.js";
import { RELEASE } from "../../src/nono.js";
import { readMachines } from "../../src/rows.js";
import { runs } from "../boat.js";
import { openNono } from "../nono.js";
import { close, createGuri, until } from "../setup.js";

const on = test.skipIf(process.platform !== "darwin"); // where agents can run
const included = { ...RELEASE };
let nono;
let guri;
afterEach(() => {
  Object.assign(RELEASE, included);
  nono?.close();
  close(guri);
});

async function open() {
  nono = openNono();
  Object.assign(RELEASE, nono.release);
  guri = createGuri();
  guri.saveConfig(guri.config = { ...guri.config, plugins: { nono: {} }, defaults: { ...guri.config.defaults, host: "nono" } });
  guri.readPaths();
  await readMachines(guri);
  return guri.plugins.load("nono");
}
const settingsOf = async () => JSON.stringify((await guri.call("GET /settings", { section: "machines" }, { person: "emilia" })).sections);

test("it is on with nothing in config.json, and turned off it is gone", async () => {
  guri = createGuri();
  expect(pluginsOf(guri).find(({ name }) => name === "nono").on).toBe(true);
  await guri.call("PUT /plugins/:name", { name: "nono", on: false }, { person: "emilia" });
  expect(pluginsOf(guri).find(({ name }) => name === "nono").on).toBe(false);
});

on("nono is downloaded once, when the first agent runs something, which is said", async () => {
  const { nameHere } = await open();
  expect(nono.downloads).toHaveLength(0);
  const seen = [];
  const { onChange } = guri;
  guri.onChange = (...all) => { seen.push(...guri.machines.map(({ state, text }) => `${state} ${text}`)); return onChange(...all); };
  expect(await runs(guri, "echo hello")).toBe("hello");
  expect(seen).toContain("starting getting what keeps each agent apart, only this once");
  expect(await runs(guri, "pwd")).toContain(join(guri.dir, "agents-here"));
  expect(nono.downloads).toHaveLength(1);
  await until(() => !guri.machines.length);
  expect(guri.hosts.titleOf("nono")).toBe(nameHere());
  expect(await settingsOf()).toContain(nameHere());
});

on("one that is not the expected runs nothing, and says why", async () => {
  await open();
  for (const file of Object.values(RELEASE.files)) file[1] = "0".repeat(64);
  await expect(runs(guri, "touch ran")).rejects.toThrow("what was downloaded is not the nono that was expected");
  expect(guri.machines).toMatchObject([{ state: "failed", text: "what was downloaded is not the nono that was expected" }]);
  expect(existsSync(join(guri.dir, "agents-here", "ran"))).toBe(false);
});

test("a computer with another system runs nothing, and says it", async () => {
  const { platform } = process;
  Object.defineProperty(process, "platform", { value: "linux" });
  try {
    await open();
    expect(guri.hosts.find("nono").missing).toBe("it cannot run agents yet: for now only a computer with macOS can");
    expect(() => guri.hosts.check("nono", "emilia")).toThrow("cannot be used now: it cannot run agents yet");
    expect(await settingsOf()).toContain("it cannot run agents yet");
  } finally { Object.defineProperty(process, "platform", { value: platform }); }
});
