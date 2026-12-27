/** A plugin that somebody made waits in the folder drafts, and nothing of it runs before the yes of the owner. */
import { afterAll, beforeEach, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, client, createData, createGateway, lastRead, provider, say } from "../setup.js";

const dir = createData();
const guri = createGateway(dir);
const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
afterAll(() => { emilia.stop?.(); ana.stop?.(); guri.close(); });
beforeEach(() => { globalThis.ranForTests = []; });

function draft(name, says, paths = { [`GET /${name}`]: { function: "read", by: "person", help: "says what it is" } }) {
  const folder = join(dir, "drafts", name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${name}.js`), `globalThis.ranForTests.push("${says}"); export const read = () => ({ says: "${says}" });`);
  writeFileSync(join(folder, "plugin.json"), JSON.stringify(paths));
}
const optionOf = async (name) => (await emilia.ask("GET /settings?section=plugins")).sections[0].groups.flatMap(({ options }) => options).find((one) => one.name === name);
const use = async (name) => emilia.ask(`PUT /drafts/${name}`, { version: (await optionOf(`draft.${name}`)).change.input.version });
const drafts = () => readdirSync(join(dir, "drafts")).sort();

test("a draft does not run until the owner says yes, and then it can be taken away", async () => {
  draft("weather", "sunny");
  await emilia.ask("GET /paths");
  expect(await optionOf("draft.weather")).toMatchObject({ type: "action", label: "Use it", help: "says what it is", confirm: expect.stringContaining("It does GET /weather.") });
  const check = Bun.spawn([process.execPath, join(ROOT, "src", "main.js"), "check", "--dir", dir], { stdout: "pipe", stderr: "pipe" });
  await check.exited;
  await expect(emilia.ask("GET /weather")).rejects.toMatchObject({ status: 404 });
  expect(globalThis.ranForTests).toEqual([]);

  expect((await use("weather")).text).toBe("weather is on.");
  expect(await emilia.ask("GET /weather")).toEqual({ says: "sunny" });
  expect(drafts()).toEqual([]);

  draft("weather", "rainy"); // a change is another yes
  await emilia.ask("GET /paths");
  expect(await emilia.ask("GET /weather")).toEqual({ says: "sunny" });
  await use("weather");
  expect(await emilia.ask("GET /weather")).toEqual({ says: "rainy" });
  await use("weather"); // the one of before was waiting
  expect(await emilia.ask("GET /weather")).toEqual({ says: "sunny" });

  expect((await emilia.ask("DELETE /plugins/weather")).text).toContain("is not used anymore");
  await expect(emilia.ask("GET /weather")).rejects.toMatchObject({ status: 404 });
  expect(drafts()).toHaveLength(2);
  expect(await optionOf("own.weather")).toBeUndefined();
});

test("a yes is only for what the owner saw, and one that does not work changes nothing", async () => {
  draft("coin", "heads");
  await use("coin");
  draft("coin", "tails");
  const { version } = (await optionOf("draft.coin")).change.input;
  draft("coin", "stolen");
  await expect(emilia.ask("PUT /drafts/coin", { version })).rejects.toMatchObject({ status: 409 });
  await expect(emilia.ask("PUT /drafts/coin", {})).rejects.toMatchObject({ status: 400 });
  expect(globalThis.ranForTests).toEqual(["heads"]);
  draft("coin", "broken", { "GET /coin": { function: "missing", by: "person", help: "x" } });
  await expect(use("coin")).rejects.toThrow("needs missing");
  expect(await emilia.ask("GET /coin")).toEqual({ says: "heads" });
  expect(drafts()).toContain("coin");

  draft("torn", "x");
  writeFileSync(join(dir, "drafts", "torn", "plugin.json"), "{");
  draft("linked", "x");
  symlinkSync(ROOT, join(dir, "drafts", "linked", "out"));
  expect(await optionOf("draft.torn")).toMatchObject({ type: "text", help: expect.stringContaining("It cannot be used") });
  expect((await optionOf("draft.linked")).help).toContain("a link");
  await expect(emilia.ask("PUT /drafts/linked", { version: "x" })).rejects.toMatchObject({ status: 409 });
});

test("one that would break the settings, or would not let guri open again, goes back", async () => {
  const read = { function: "read", by: "person", help: "x" };
  for (const [name, paths, says] of [
    ["needy", { about: { needs: "address" }, "GET /needy": { ...read, when: "needy" } }, "stays as it was"],
    ["listed", { about: { fields: 5 }, "GET /listed": read }, "have to be a list"],
    ["titled", { about: { title: { a: 1 } }, "GET /titled": read }, "have to be texts"],
    ["bob", { "agent/Bob/ask": read }, "the name of an agent"],
    ["hidden", { "agent/Bob/ask": { ...read, when: "hidden" } }, "the name of an agent"],
  ]) {
    draft(name, "x", paths);
    await expect(use(name), name).rejects.toThrow(says);
    expect(drafts()).toContain(name);
    expect(await optionOf("plugin.tui")).toBeDefined();
  }
  expect(guri.agent("Bob")).toBeUndefined();
});

test("only the owner says yes, and never a bot", async () => {
  draft("lamp", "on");
  const { version } = (await optionOf("draft.lamp")).change.input;
  await expect(ana.ask("PUT /drafts/lamp", { version })).rejects.toMatchObject({ status: 403 });
  await expect(ana.ask("DELETE /plugins/coin")).rejects.toMatchObject({ status: 403 });
  for (const [path, input] of [["PUT /drafts/:name", { name: "lamp", version }], ["DELETE /plugins/:name", { name: "coin" }]]) {
    provider.answers = [[["call", { path, input: JSON.stringify(input) }]], "done"];
    await say(guri, "@guri do it");
    expect(lastRead()).toContain("path can be");
  }
  expect(globalThis.ranForTests).toEqual([]);
  for (const name of ["..", "nothing", ".coin"]) await expect(emilia.ask(`PUT /drafts/${encodeURIComponent(name)}`, { version })).rejects.toMatchObject({ status: 404 });
  await expect(emilia.ask("DELETE /plugins/tui")).rejects.toMatchObject({ status: 409 });
});

test("a copy of a whole screen takes the place of the included one, and it comes back", async () => {
  for (const name of ["tui", "wui", "desktop"]) {
    cpSync(join(ROOT, "plugins", name), join(dir, "drafts", name), { recursive: true });
    const file = join(dir, "drafts", name, `${name}.js`);
    writeFileSync(file, `${readFileSync(file, "utf8")}\nexport const mine = true;\n`);
    expect((await optionOf(`draft.${name}`)).confirm).toContain(`in place of the ${name} that comes with guri`);
    expect((await guri.plugins.load(name)).mine).toBeUndefined();
    await use(name);
    expect((await guri.plugins.load(name)).mine).toBe(true);
    await emilia.ask(`DELETE /plugins/${name}`);
    expect((await guri.plugins.load(name)).mine).toBeUndefined();
    expect(existsSync(join(ROOT, "plugins", name, `${name}.js`))).toBe(true);
  }
});
