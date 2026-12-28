/** The page that a plugin gets from what it declares, also while it is off. */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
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
const page = async (who) => (await who.ask("GET /settings", { section: "plugins/pigeon" })).sections[0];
const own = () => JSON.parse(readFileSync(join(dir, "config.json"), "utf8")).plugins?.pigeon;
const theSwitch = async () => (await emilia.ask("GET /settings", { section: "plugins" })).sections[0].groups.flatMap(({ options }) => options).find(({ name }) => name === "plugin.pigeon");

test("an off plugin has its page, writes it without turning on, and never shows the key", async () => {
  expect(await theSwitch()).toMatchObject({ opens: true, to: "plugins/pigeon", note: "It needs loft" });
  expect((await page(emilia)).groups[0].options.map(({ name }) => name)).toEqual(["config.pigeon.loft", "key.pigeon.test-pigeon-key"]);
  expect(await page(ana)).toBeUndefined();

  await emilia.ask("PATCH /plugins/:name/config", { name: "pigeon", field: "loft", value: " north " });
  expect(own()).toEqual({ loft: "north", enabled: false });
  expect(await theSwitch()).toMatchObject({ opens: false, value: false });

  await emilia.ask("PUT /plugins/:name/keys/:key", { name: "pigeon", key: "test-pigeon-key", secret: "s3cret" });
  const after = await page(emilia);
  expect(after.groups[0].options[1].value).toBe(true);
  expect(JSON.stringify(after) + readFileSync(join(dir, "config.json"), "utf8")).not.toContain("s3cret");

  await emilia.ask("PUT /plugins/:name", { name: "pigeon", on: true });
  expect(own()).toEqual({ loft: "north" });
});

test("only the owner writes it, and only what the plugin declares", async () => {
  await expect(ana.ask("PATCH /plugins/:name/config", { name: "pigeon", field: "loft", value: "x" })).rejects.toThrow();
  await expect(emilia.ask("PATCH /plugins/:name/config", { name: "pigeon", field: "enabled", value: "x" })).rejects.toThrow("no option");
});
