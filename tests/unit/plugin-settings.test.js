/** The page that a plugin gets from what it declares, also while it is off. */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setRole } from "../../src/config.js";
import { addPlugin, client, createData, createGateway } from "../setup.js";

const dir = createData();
addPlugin(dir, "pigeon", "export const open = () => {};", {
  about: { title: "Pigeon", needs: ["loft"], options: [{ name: "loft", title: "Loft" }] },
  "bridge/pigeon/open": { function: "open", help: "is for the tests", when: "pigeon", key: { name: "test-pigeon-key", title: "pigeon key", url: "https://example.com", env: "PIGEON_KEY" } },
});
const guri = createGateway(dir);
const kept = new Map();
guri.hasKey = async ({ name }) => kept.has(name);
guri.setKey = async ({ name }, value) => { kept.set(name, value); return true; };
const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
const page = async (who) => (await who.ask("GET /settings?section=plugins/pigeon")).sections[0];
const own = () => JSON.parse(readFileSync(join(dir, "config.json"), "utf8")).plugins?.pigeon;
const theSwitch = async () => (await emilia.ask("GET /settings?section=plugins")).sections[0].groups.flatMap(({ options }) => options).find(({ name }) => name === "plugin.pigeon");

test("an off plugin has its page, writes it without turning on, and never shows the key", async () => {
  expect(await theSwitch()).toMatchObject({ opens: true, to: "plugins/pigeon", note: "It needs loft, pigeon key" });
  expect((await page(emilia)).groups[0].options.map(({ name }) => name)).toEqual(["config.pigeon.loft", "key.pigeon.test-pigeon-key"]);
  expect(await page(ana)).toBeUndefined();

  await emilia.ask("PATCH /plugins/pigeon/config", { field: "loft", value: " north " });
  expect(own()).toEqual({ loft: "north", enabled: false });
  expect(await theSwitch()).toMatchObject({ opens: true, value: false, note: "It needs pigeon key" });

  await emilia.ask("PUT /plugins/pigeon/keys/test-pigeon-key", { secret: "s3cret" });
  const after = await page(emilia);
  expect(after.groups[0].options[1].value).toBe(true);
  expect((await theSwitch()).opens).toBe(false);
  expect(JSON.stringify(after) + readFileSync(join(dir, "config.json"), "utf8")).not.toContain("s3cret");

  await emilia.ask("PUT /plugins/pigeon", { on: true });
  expect(own()).toEqual({ loft: "north" });
});

test("forgetting a key that the environment gives says so", async () => {
  process.env.PIGEON_KEY = "from-outside";
  try {
    expect((await emilia.ask("DELETE /plugins/pigeon/keys/test-pigeon-key")).text).toContain("PIGEON_KEY still gives it");
  } finally { delete process.env.PIGEON_KEY; }
});

test("an admin who is not the owner is told who sets it up", async () => {
  await emilia.ask("PATCH /plugins/pigeon/config", { field: "loft", value: "" });
  await emilia.ask("PUT /plugins/pigeon", { on: false });
  setRole(guri, "ana", "admin");
  const groups = (await ana.ask("GET /settings?section=plugins")).sections[0].groups;
  expect(groups.flatMap(({ options }) => options).find(({ name }) => name === "plugin.pigeon")).toMatchObject({ opens: false, note: expect.stringContaining("Only @emilia can set it up. It needs loft") });
  setRole(guri, "ana", "member");
});

test("the owner writes the address of guri, and only a safe one", async () => {
  await emilia.ask("PUT /url", { url: "https://guri.example.com, http://127.0.0.1:9" });
  expect(JSON.parse(readFileSync(join(dir, "config.json"), "utf8")).server.url).toEqual(["https://guri.example.com", "http://127.0.0.1:9"]);
  await expect(emilia.ask("PUT /url", { url: "http://guri.example.com" })).rejects.toThrow("https");
  for (const url of ["localhost:4821", "ftp://localhost", "guri.example.com"]) await expect(emilia.ask("PUT /url", { url })).rejects.toThrow("not an address of the web");
  await emilia.ask("PUT /url", { url: "https://guri.example.com/team?a=1" });
  expect(JSON.parse(readFileSync(join(dir, "config.json"), "utf8")).server.url).toBe("https://guri.example.com");
  await expect(ana.ask("PUT /url", { url: "https://other.example.com" })).rejects.toThrow();
  await emilia.ask("PUT /url", { url: "" });
  expect(JSON.parse(readFileSync(join(dir, "config.json"), "utf8")).server.url).toBeUndefined();
});

test("only the owner writes it, and only what the plugin declares", async () => {
  await expect(ana.ask("PATCH /plugins/pigeon/config", { field: "loft", value: "x" })).rejects.toThrow();
  await expect(emilia.ask("PATCH /plugins/pigeon/config", { field: "enabled", value: "x" })).rejects.toThrow("no option");
});
