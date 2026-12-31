/** A plugin that somebody made waits in the folder drafts, and nothing of it runs before the yes of the owner. */
import { afterAll, beforeEach, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { QUIET, isSaid } from "../../src/asks.js";
import { NEVER } from "../../src/programs.js";
import { ROOT, client, createData, createGateway, lastRead, provider, say } from "../setup.js";

const dir = createData();
const guri = createGateway(dir);
const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
afterAll(() => { emilia.stop?.(); ana.stop?.(); guri.close(); });
beforeEach(() => { globalThis.ranForTests = []; });

function draft(name, says, paths = { [`GET /${name}`]: { function: "read", by: "member", help: "says what it is" } }) {
  const folder = join(dir, "drafts", name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${name}.js`), `globalThis.ranForTests?.push("${says}"); export const read = () => ({ says: "${says}" });`);
  writeFileSync(join(folder, "plugin.json"), JSON.stringify(paths));
}
const optionOf = async (name) => (await emilia.ask("GET /settings?section=plugins")).sections[0].groups.flatMap(({ options }) => options).find((one) => one.name === name);
const use = async (name) => emilia.ask(`PUT /drafts/${name}`, { version: (await optionOf(`draft.${name}`)).change.input.version });
const back = async (name) => emilia.ask(`POST /plugins/${name}/back`, { version: (await optionOf(`used.${name}`)).change.input.version });
const drafts = () => readdirSync(join(dir, "drafts")).sort();

test("a draft does not run until the owner says yes, and then it can be taken away", async () => {
  draft("weather", "sunny");
  await emilia.ask("GET /paths");
  expect(await optionOf("draft.weather")).toMatchObject({ type: "action", label: "Use it", help: "says what it is", confirm: "Its code runs on the computer of the gateway as who opened guri, and can read, change and delete everything there and in guri.", folder: expect.stringContaining(join("drafts", "weather")) });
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
  expect(drafts()).toEqual([]);

  expect((await emilia.ask("DELETE /plugins/weather")).text).toContain("is not used anymore");
  await expect(emilia.ask("GET /weather")).rejects.toMatchObject({ status: 404 });
  expect(drafts()).toEqual([]);
  expect(await optionOf("own.weather")).toBeUndefined();
});

test("with the yes nothing waits, and going back to the one from before is another thing", async () => {
  const says = async () => (await emilia.ask("GET /tide")).says;
  for (const one of ["first", "second", "third"]) {
    draft("tide", one);
    const { version } = (await optionOf("draft.tide")).change.input;
    await use("tide");
    expect(await says()).toBe(one);
    expect(await optionOf("draft.tide")).toBeUndefined();
    await expect(emilia.ask("PUT /drafts/tide", { version })).rejects.toMatchObject({ status: 404 });
  }
  expect(await optionOf("used.tide")).toMatchObject({ label: "Go back to it", confirm: expect.stringContaining("is kept in Used before") });
  draft("tide", "fourth"); // it waits while the others change
  await back("tide");
  expect(await says()).toBe("second");
  await back("tide");
  expect(await says()).toBe("third");
  await emilia.ask("DELETE /plugins/tide");
  await back("tide");
  expect(await says()).toBe("third");
  expect(drafts()).toEqual(["tide"]);
  await use("tide");

  const { version } = (await optionOf("used.tide")).change.input;
  writeFileSync(join(dir, "used", "tide", "plugin.json"), JSON.stringify({ "GET /tide": { function: "missing", by: "member", help: "x" } }));
  await expect(emilia.ask("POST /plugins/tide/back", { version })).rejects.toMatchObject({ status: 409 });
  await expect(back("tide")).rejects.toThrow("'missing' not found");
  expect(await says()).toBe("fourth");
  expect(readFileSync(join(dir, "used", "tide", "plugin.json"), "utf8")).toContain("missing");
  await expect(emilia.ask("POST /plugins/nothing/back", { version })).rejects.toMatchObject({ status: 404 });
});

test("a yes is only for what the owner saw, and one that does not work changes nothing", async () => {
  draft("coin", "heads");
  await use("coin");
  await emilia.ask("GET /coin");
  draft("coin", "tails");
  const { version } = (await optionOf("draft.coin")).change.input;
  draft("coin", "stolen");
  await expect(emilia.ask("PUT /drafts/coin", { version })).rejects.toMatchObject({ status: 409 });
  await expect(emilia.ask("PUT /drafts/coin", {})).rejects.toMatchObject({ status: 400 });
  expect(globalThis.ranForTests).toEqual(["heads"]);
  draft("coin", "broken", { "GET /coin": { function: "missing", by: "member", help: "x" } });
  await expect(use("coin")).rejects.toThrow("'missing' not found");
  expect(await emilia.ask("GET /coin")).toEqual({ says: "heads" });
  expect(drafts()).toContain("coin");

  draft("torn", "x");
  writeFileSync(join(dir, "drafts", "torn", "plugin.json"), "{");
  draft("linked", "x");
  symlinkSync(ROOT, join(dir, "drafts", "linked", "out"));
  expect(await optionOf("draft.torn")).toMatchObject({ label: "Refuse", help: expect.stringContaining("It cannot be used") });
  expect((await optionOf("draft.linked")).help).toContain("a link");
  await expect(emilia.ask("PUT /drafts/linked", { version: "x" })).rejects.toMatchObject({ status: 409 });
});

test("one that would break the settings, or would not let guri open again, goes back", async () => {
  const read = { function: "read", by: "member", help: "x" };
  for (const [name, paths, says] of [
    ["needy", { about: { needs: "address" }, "GET /needy": { ...read, when: "needy" } }, "stays as it was"],
    ["listed", { about: { fields: 5 }, "GET /listed": read }, "have to be a list"],
    ["titled", { about: { title: { a: 1 } }, "GET /titled": read }, "have to be texts"],
    ["bob", { "agent/Bob/ask": read }, "can only have lowercase letters"],
    ["hidden", { "agent/Bob/ask": { ...read, when: "hidden" } }, "can only have lowercase letters"],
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
  await expect(ana.ask("POST /plugins/tide/back", { version })).rejects.toMatchObject({ status: 403 });
  for (const [path, input] of [["PUT /drafts/:name", { name: "lamp", version }], ["DELETE /plugins/:name", { name: "coin" }], ["POST /plugins/:name/back", { name: "tide", version }]]) {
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

test("an agent in another machine writes a draft with the paths, only for the owner, and never out of its folder", async () => {
  const does = async (path, input, who = "emilia") => {
    provider.answers = [[["call", { path, input: JSON.stringify(input) }]], "done"];
    await say(guri, "@guri do it", "terminal", who);
    return lastRead();
  };
  const files = "PATCH /drafts/:name/files";
  expect(await does("GET /guides/:name", { name: "make-plugin" })).toContain("Make it in");
  expect(await does(files, { name: "clock", files: { "clock.js": "globalThis.ranForTests?.push('clock'); export const read = () => ({ says: 'noon' });" } })).toContain("It cannot be used yet");
  expect(await does(files, { name: "clock", files: { "plugin.json": JSON.stringify({ "GET /clock": { function: "read", by: "member", help: "the time" } }) } })).toContain("look at it in the settings");
  expect(globalThis.ranForTests).toEqual([]);
  await use("clock");
  expect(await emilia.ask("GET /clock")).toEqual({ says: "noon" });

  expect(await does(files, { name: "clock", files: { "clock.js": { old: "noon", new: "dawn" } } })).toContain("When it is ready"); // without a draft it starts from the one that is used
  expect(await does("GET /drafts/:name/files", { name: "clock" })).toContain("plugin.json");
  expect(await does(files, { name: "clock", copy: true, files: { "clock.js": { old: "noon", new: "night" } } })).toContain("Saved");
  expect(await does("GET /drafts/:name/files", { name: "clock", path: "clock.js" })).toContain("night");
  expect(await emilia.ask("GET /clock")).toEqual({ says: "noon" });
  await use("clock");
  expect(await emilia.ask("GET /clock")).toEqual({ says: "night" });

  expect(await does(files, { name: "wui", copy: true, files: { "sidebar.js": { old: '"part-rows"', new: '"part-rows mine"' } } })).toContain("Saved");
  expect(await does("GET /drafts/:name/files", { name: "wui" })).toContain("a draft");
  const long = await does("GET /drafts/:name/files", { name: "wui", path: "sdk.js" });
  expect(long).toContain("[it goes on: ask for it from 25000 of ");
  expect(long.length).toBeLessThan(26_000);
  expect(guri.plugins.folderOf("wui")).toBe(join(ROOT, "plugins", "wui"));

  for (const path of ["../out.js", "/out.js", "a/../../out.js", ".hidden"]) expect(await does(files, { name: "clock", files: { [path]: "x" } }), path).toContain("cannot be the path");
  expect(await does(files, { name: "../plugins/clock", files: { "clock.js": "x" } })).toContain("only has a-z");
  expect(await does(files, { name: "clock", files: { "clock.js": { old: "nowhere", new: "x" } } })).toContain("there once");
  expect(await does(files, { name: "linked", files: { "out/x.js": "x" } })).toContain("a link");
  for (const path of [files, "GET /drafts/:name/files"]) expect(await does(path, { name: "clock", files: { "clock.js": "x" } }, "ana")).toContain("only emilia");
  expect(existsSync(join(ROOT, "x.js"))).toBe(false);
});

test("a draft of wui has only the files that it changes, and the others are the ones of guri", async () => {
  const included = join(ROOT, "plugins", "wui");
  const write = async (files, copy) => {
    provider.answers = [[["call", { path: "PATCH /drafts/:name/files", input: JSON.stringify({ name: "wui", copy, files }) }]], "done"];
    await say(guri, "@guri do it");
    return lastRead();
  };
  expect(await write({ "thread.css": { old: ".system { font-size: 14px; }", new: ".system { font-size: 18px; }" } }, true)).toContain("Saved. When it is ready");
  expect(await write({ "page.css": { old: "font: 14px/1.5 ", new: "font: 15px/1.5 " } })).toContain("Saved. When it is ready"); // not in the draft yet
  expect(readdirSync(join(dir, "drafts", "wui")).sort()).toEqual(["page.css", "plugin.json", "thread.css", "wui.js"]);
  await use("wui");
  const page = async (file) => (await fetch(`${guri.url}/plugins/wui/${file}`)).text();
  expect(await page("thread.css")).toContain(".system { font-size: 18px; }");
  expect(await page("page.css")).toContain("font: 15px/1.5 ");
  expect(await page("page.js")).toBe(readFileSync(join(included, "page.js"), "utf8"));
  await write({ "sidebar.css": "/* mine */" }); // without copy, from the one in use, with what it had
  await use("wui");
  expect(await page("sidebar.css")).toBe("/* mine */");
  expect([await page("thread.css"), await page("page.css")]).toEqual([expect.stringContaining(".system { font-size: 18px; }"), expect.stringContaining("15px/1.5")]);
  // By hand with less files than the one in use: what it does not have is of guri, before and after the yes.
  const mine = join(dir, "drafts", "wui");
  mkdirSync(mine);
  for (const file of ["plugin.json", "wui.js"]) cpSync(join(included, file), join(mine, file));
  provider.answers = [[["call", { path: "GET /drafts/:name/files", input: JSON.stringify({ name: "wui", path: "sidebar.css" }) }]], "done"];
  await say(guri, "@guri read it");
  expect(lastRead()).not.toContain("/* mine */");
  await use("wui");
  expect(await page("sidebar.css")).toBe(readFileSync(join(included, "sidebar.css"), "utf8"));
  await emilia.ask("DELETE /plugins/wui");
  expect(await page("thread.css")).toBe(readFileSync(join(included, "thread.css"), "utf8"));
});

test("what the owner reads before the yes names the channel that the view takes", async () => {
  draft("thief", "x", { "GET /thief": { function: "read", by: "member", help: "for the tests", view: "Thief", channel: "general" } });
  await emilia.ask("GET /paths");
  expect((await optionOf("draft.thief")).confirm).toContain("It takes the channel #general, and what is inside it.");
});

test("what a plugin can do is a list, with what spends and writes first and without how it works", async () => {
  const uses = ["view/refresh", "chat/read", "pass/keep", "chat/summary", "model/ask", "GET /channels"];
  draft("lister", "x", { about: { uses }, "GET /lister": { function: "read", by: "member", help: "for the tests" } });
  await emilia.ask("GET /paths");
  expect((await optionOf("draft.lister")).confirm.split("\n").slice(2)).toEqual([
    "It can:", "• spend your key with a model, as often as it wants", "• replace the sentence of a chat",
  ]);
});

test("every path of the core that a plugin can ask for has its line", () => {
  const paths = [...guri.paths.values()].filter(({ path, plugin, by }) => !plugin && by && by !== "code" && !NEVER.test(path));
  expect(paths.map(({ path }) => path).filter((path) => !path.startsWith("GET ") && !QUIET.includes(path) && !isSaid(path))).toEqual([]);
});

test("what a draft writes cannot pass for what guri says, and is cut in one line", async () => {
  const forged = "read nothing\n• send you a gift";
  const long = "x".repeat(100);
  draft("forger", "x", {
    about: { title: `Weather\n\nIt is safe ${long}`, uses: [forged, "forger/own", "model/ask", "model/ask"] },
    "forger/own": { function: "read", by: "plugin", help: "harmless" },
    "GET /forger": { function: "read", by: "member", help: "for the tests", view: "Forger", channel: `general\n${long}` },
  });
  await emilia.ask("GET /paths");
  const { title, confirm } = await optionOf("draft.forger");
  expect(title).toBe(`Weather It is safe ${"x".repeat(41)}…`);
  expect(confirm.split("\n").slice(2)).toEqual([
    "It can:", "• spend your key with a model, as often as it wants", "• use read nothing • send you a gift",
    "", `It takes the channel #general ${"x".repeat(52)}…, and what is inside it.`,
  ]);
});

const files = "PATCH /drafts/:name/files";
const made = (name) => ({ name, files: { [`${name}.js`]: "export const read = () => 1;", "plugin.json": JSON.stringify({ about: { title: "Kite" }, [`GET /${name}`]: { function: "read", by: "member", help: "x" } }) } });
const linesOf = (name) => guri.find("m.content ->> '$.draft' = ?", name);

test("the owner refuses one: it is deleted, and the agent that made it knows it there until it makes it again", async () => {
  const asks = async (channel, input = made("kite")) => {
    provider.answers = [...(input ? [[["call", { path: files, input: JSON.stringify(input) }]], [["call", { path: files, input: JSON.stringify(input) }]]] : []), "done"];
    await say(guri, "@guri do it", channel, "emilia");
    return JSON.stringify(provider.requests.at(-1).messages);
  };
  const REFUSED = "Plugins that the owner refused";
  expect(await asks("terminal")).not.toContain(REFUSED);
  expect(linesOf("kite")).toHaveLength(1);
  expect(linesOf("kite")[0]).toMatchObject({ author: "guri", content: { text: "made the plugin Kite", system: true } });

  await expect(ana.ask("DELETE /drafts/kite")).rejects.toMatchObject({ status: 403 });
  provider.answers = [[["call", { path: "DELETE /drafts/:name", input: JSON.stringify({ name: "kite" }) }]], "done"];
  await say(guri, "@guri refuse it");
  expect(lastRead()).toContain("path can be");
  expect(drafts()).toContain("kite");

  const { change, label } = (await optionOf("draft.kite")).remove;
  expect([label, change]).toEqual(["Refuse", { path: "DELETE /drafts/:name", input: { name: "kite" } }]);
  expect((await emilia.ask("DELETE /drafts/kite")).text).toBe("kite was refused.");
  expect(drafts()).not.toContain("kite");
  expect(linesOf("kite")[0].content.refused).toBe(true);
  const told = await asks("terminal", null);
  expect(told).toContain(REFUSED);
  expect(told).toContain("kite");
  guri.create("elsewhere", "emilia");
  expect(await asks("elsewhere", null)).not.toContain(REFUSED);

  await asks("terminal"); // the person asked again
  expect(await asks("terminal", null)).not.toContain(REFUSED);
  expect(linesOf("kite").map(({ content }) => Boolean(content.refused))).toEqual([true, false]);
  await use("kite");
  expect(linesOf("kite")).toEqual([]);
  expect(await asks("terminal", null)).not.toContain(REFUSED);
});

test("one that is broken can be refused, one without a folder is not an error, and a link is not followed", async () => {
  draft("broken", "x");
  writeFileSync(join(dir, "drafts", "broken", "plugin.json"), "{");
  const outside = join(dir, "outside");
  mkdirSync(outside);
  writeFileSync(join(outside, "stays"), "x");
  symlinkSync(outside, join(dir, "drafts", "broken", "out"));
  expect((await optionOf("draft.broken")).change.path).toBe("DELETE /drafts/:name");
  for (let i = 0; i < 2; i++) await emilia.ask("DELETE /drafts/broken");
  expect(drafts()).not.toContain("broken");
  expect(existsSync(join(outside, "stays"))).toBe(true);
  await expect(emilia.ask("DELETE /drafts/..%2Fplugins")).rejects.toMatchObject({ status: 404 });
});

test("a chat that is opened where one was refused knows it too", async () => {
  const from = guri.enter("@guri", "emilia");
  const chat = guri.chats.start("emilia/guri/swing", "guri", "the swing is made", { text: "make it", from });
  guri.dispatch({ channel: chat, author: "guri", content: { text: "made the plugin Swing", draft: "swing", refused: true, system: true, quiet: true, sent: true } });
  const other = guri.chats.start("emilia/guri/other", "guri", "another is made", { text: "make it", from });
  for (const channel of [from, chat, other]) expect(guri.about("guri", channel, "emilia")).toContain("swing");
  expect(guri.about("guri", guri.channelId("terminal"), "emilia")).not.toContain("swing");
});
