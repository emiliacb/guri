/** What each one can see and change in the settings, with two people and a bot. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmodSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pluginsOf } from "../../src/config.js";
import { PRESETS } from "../../src/palette.js";
import { createPanel, placeIn } from "../../src/panel.js";
import { PASSWORD, addPlugin, client, createData, createGateway, lastRead, provider, say, until } from "../setup.js";

const dir = createData();
const facts = (name, more) => ({ function: name, help: "is for the tests", ...more });
addPlugin(dir, "pigeon", `
  export const open = (_, who) => { globalThis.pigeonForSettings = who; return new Promise((done) => who.signal.addEventListener("abort", done)); };
  export const send = () => {};`, {
  about: { title: "Pigeon", help: "Letters", needs: ["loft"], uses: ["bridge/receive"] },
  "bridge/pigeon/open": facts("open", { when: "pigeon", key: { name: "pigeon-key", title: "Pigeon key", url: "https://example.com" } }),
  "bridge/pigeon/send": facts("send", { when: "pigeon" }),
});
addPlugin(dir, "dice", `
  let sides = 6;
  export const roll = () => 1;
  export const change = (input) => { sides = input.sides; };
  export const options = (_, { person }) => ({ title: "Dice of " + person, options: [{ name: "sides", title: "Sides", type: "write", kind: "number", value: sides, token: "SECRET", change: { path: "PUT /dice", field: "sides" } }] });
  export const bad = () => ({ options: [{ name: "all", title: "All", type: "switch", change: { path: "PATCH /config" } }] });
  export const lucky = ({ agent }) => { if (agent === "helper") throw new Error("no luck"); return { options: [{ name: "lucky", title: "Lucky", type: "text", value: agent }] }; };
  export const secret = () => ({ options: [{ name: "key", title: "Key", type: "secret", value: "SECRET", fields: [{ name: "key" }], change: { path: "PUT /dice" } }] });`, {
  "agent/wake": facts("roll"),
  "PUT /dice": facts("change", { by: "member" }),
  "GET /dice/options": facts("options", { by: "member", settings: "plugin" }),
  "GET /dice/bad": facts("bad", { by: "member", settings: "plugin" }),
  "GET /dice/lucky/:agent": facts("lucky", { by: "owner", settings: "agent" }),
  "GET /dice/secret": facts("secret", { by: "owner", settings: "plugin" }),
});
addPlugin(dir, "cloud", "export const place = () => \"far away\";", { about: { title: "Cloud", loses: "The agents work here again." }, "agent/place": facts("place") });
addPlugin(dir, "lamp", "export const open = () => {};", { "lamp/ui/open": facts("open") });

const guri = createGateway(dir);
const path = join(dir, "config.json");
const config = () => JSON.parse(readFileSync(path, "utf8"));
const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
const read = async (who) => (await who.ask("GET /settings")).sections;
/** All the options, also the ones of the things of a list. */
const optionsOf = (sections) => {
  const inside = (option) => [option, ...(option.pair ? [option.pair] : []), ...(option.items ?? []).flatMap(({ options }) => options.flatMap(inside))];
  return sections.flatMap(({ groups }) => groups.flatMap(({ options }) => options.flatMap(inside)));
};
const option = async (who, name) => optionsOf(await read(who)).find((one) => one.name === name);
/** As a screen does it, without knowing what the option is. */
const change = (who, { change: { path: route, input = {}, field } }, value) => {
  const rest = { ...input, ...(field ? { [field]: value } : value) };
  return who.ask(route.replace(/:(\w+)/g, (_, name) => { const given = rest[name]; delete rest[name]; return encodeURIComponent(given); }), rest);
};

beforeAll(async () => {
  guri.opened = guri.config;
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  await guri.connect("emilia", "mine", "token-SECRET");
});
afterAll(() => {
  emilia.stop?.();
  ana.stop?.();
  guri.close();
});

test("each one gets their sections, and every option is one that they can use", async () => {
  const names = async (who) => (await read(who)).map(({ name }) => name).filter((name) => !name.startsWith("plugins/"));
  expect(await names(emilia)).toEqual(["profile", "sessions", "accounts", "notifications", "shortcuts", "colors", "sidebars", "machines", "team", "plugins", "advanced", "encryption", "@guri", "@emilia", "@ana", "@helper"]);
  expect(await names(ana)).toEqual(["profile", "sessions", "accounts", "notifications", "shortcuts", "colors", "sidebars", "machines", "team", "@guri", "@emilia", "@ana", "@helper"]);
  expect((await emilia.ask("GET /settings?section=team")).sections.map(({ name }) => name)).toEqual(["team"]);
  expect((await ana.ask("GET /settings?section=advanced")).sections).toEqual([]);
  for (const [who, person] of [[emilia, "emilia"], [ana, "ana"]]) {
    const options = optionsOf(await read(who));
    expect(new Set(options.map(({ name }) => name)).size).toBe(options.length);
    for (const one of options) {
      expect(one.title, one.name).toBeTruthy();
      const changes = [one.change, one.remove?.change].filter(Boolean);
      if (one.type !== "picture") expect(changes.length > 0, one.name).toBe(!["text", "list", "map"].includes(one.type)); // the picture of another one is only seen
      for (const { path: route } of changes) expect(guri.can({ person }, guri.paths.get(route).by), route).toBe(true);
    }
  }
});

test("each person changes their own shortcuts, and config.json only has what is not the usual", async () => {
  const mine = async (who) => (await who.ask("GET /agents")).find(({ ways }) => ways).keys;
  const set = (name, keys) => ana.ask("PUT /keys", { name, keys });
  expect(await set("search", "main+w")).toEqual({ text: expect.stringContaining("browser") });
  await set("main", "option");
  await expect(set("options", "main+b")).rejects.toThrow("of the one that shows or hides the left sidebar");
  expect([config().shortcuts.people, await mine(ana), await mine(emilia)]).toEqual([{ ana: { main: "option", search: "main+w" } }, { main: "option", search: "main+w" }, {}]);
  expect(await set()).toEqual({});
  expect(config().shortcuts).toBe(undefined);
  const before = readFileSync(path, "utf8");
  writeFileSync(path, JSON.stringify({ ...config(), shortcuts: { move_key: "g", people: { ana: { search: 5, sidebar: "main+g", options: null } } } }));
  guri.readConfig();
  expect(await mine(ana)).toEqual({ sidebar: "main+g" }); // what is written by hand can be anything
  await set();
  expect([config().shortcuts, guri.master()]).toEqual([{ move_key: "g" }, "g"]);
  writeFileSync(path, before);
  guri.readConfig();
});

test("the shortcuts are options, with one that goes back to the usual ones once some changed", async () => {
  expect(await option(ana, "keys.options")).toMatchObject({ help: "In the browser it is always Ctrl+O", value: "ctrl+o" });
  const search = await option(ana, "keys.search");
  expect([search.type, search.value, await option(ana, "keys.usual")]).toEqual(["keys", "main+k", undefined]);
  await change(ana, search, "alt+up").catch(({ message }) => expect(message).toContain("goes to the conversation above"));
  await change(ana, search, "main+u");
  await change(ana, await option(ana, "keys.options"), "main+y");
  expect((await option(ana, "keys.options")).value).toBe("ctrl+y"); // a terminal never gets Cmd
  await change(ana, await option(ana, "keys.main"), "cmd");
  expect([(await option(ana, "keys.search")).value, (await option(ana, "keys.main")).value]).toEqual(["main+u", "cmd"]);
  await change(ana, await option(ana, "keys.usual"));
  expect(config().shortcuts).toBe(undefined);
});

test("the shortcuts that are used most are seen, the rest is folded, and only a terminal has its own", async () => {
  const groups = async (terminal) => {
    const panel = createPanel({ app: { call: () => ana.ask("GET /settings") }, redraw() {}, terminal });
    panel.read();
    await until(() => panel.read().sections.length);
    return panel.read().sections.find(({ name }) => name === "shortcuts").groups;
  };
  const [, most, more] = await groups(false);
  expect(most.options.map(({ name, pair }) => [name, pair?.name].filter(Boolean).join(" "))).toEqual(["keys.search", "keys.home", "keys.above keys.below", "keys.sidebar", "keys.keys"]);
  const folded = ([{ items }]) => items[0].options.map(({ name }) => name);
  expect(folded(more.options)).toEqual(["keys.waits-above", "keys.edge-left"]);
  expect(folded((await groups(true))[2].options)).toContain("keys.next-part");
});

test("the settings of the terminal that are opened again forget the colors that were being tried", async () => {
  await import("../../src/plugins.js");
  const { createSettings } = await import("../../plugins/tui/settings.js");
  const app = { state: {}, me: () => ({}), call: () => ana.ask("GET /settings"), onChange() {}, tried: undefined };
  const settings = createSettings({ app, redraw() {}, copy() {}, fit: (text) => text, shortcuts: {}, readPicture: () => "" });
  settings.open("colors");
  await until(() => settings.press("enter") ?? settings.press("down") ?? app.tried);
  settings.open();
  expect(app.tried).toBeUndefined();
});

test("keys that a shortcut of the terminal has say so, because no other screen shows it", async () => {
  const search = await option(ana, "keys.search");
  await expect(change(ana, search, "main+r")).rejects.toThrow("of a shortcut of the terminal, the one that renames. Choose others, or change that one first in the settings of a terminal");
  await expect(change(ana, search, "main+b")).rejects.toThrow("already of the one that shows or hides the left sidebar");
});

test("the sessions are a section under the profile, which says how many are open", async () => {
  expect(await option(ana, "security.sessions")).toMatchObject({ type: "text", value: String(guri.sessions.list("ana").length), to: "sessions" });
  expect((await read(ana)).find(({ name }) => name === "sessions")).toMatchObject({ under: "profile" });
  expect((await option(ana, "sessions")).items).toHaveLength(guri.sessions.list("ana").length);
});

test("each plugin has a view of its own, where a person only finds what they can use", async () => {
  const view = async (who, name) => (await read(who)).find((section) => section.name === `plugins/${name}`);
  const titles = ({ groups }) => groups.flatMap(({ options }) => options).map(({ title }) => title);
  expect(await view(emilia, "wiki")).toMatchObject({ title: "Wiki", part: "Plugins", under: "plugins", icon: "book" });
  expect(titles(await view(emilia, "wiki"))).toEqual(["Open pages in", "Days that a verification lasts"]);
  expect(titles(await view(ana, "wiki"))).toEqual(["Open pages in"]);
  expect([(await view(ana, "wiki")).under, await view(ana, "files")]).toEqual([undefined, undefined]);
  for (const [route, body] of [["GET /wiki/settings"], ["PUT /wiki/settings", { days: 3 }]]) await expect(ana.ask(route, body)).rejects.toMatchObject({ status: 403 });
  expect((await ana.ask("GET /settings?section=plugins/files")).sections).toEqual([]);

  const list = (await read(emilia)).find(({ name }) => name === "plugins");
  expect(list.groups.flatMap(({ options }) => options).every(({ name }) => name.startsWith("plugin."))).toBe(true);
  expect(await option(emilia, "plugin.wiki")).toMatchObject({ value: true, to: "plugins/wiki" });
  expect((await option(emilia, "plugin.routines")).to).toBeUndefined();
  expect((await view(emilia, "cloud")).part).toBeUndefined(); // it can only be taken away
  expect((await view(emilia, "sentry")).part).toBeUndefined(); // it is off
  expect(await option(emilia, "plugin.sentry")).toMatchObject({ value: false, to: "plugins/sentry" });
  await change(emilia, await option(emilia, "plugin.sentry"), true);
  expect((await view(emilia, "sentry")).part).toBe("Plugins");
  await change(emilia, await option(emilia, "plugin.sentry"), false);
  await change(emilia, await option(emilia, "plugin.wiki"), false);
  expect([await view(emilia, "wiki"), await view(ana, "wiki"), (await option(emilia, "plugin.wiki")).to]).toEqual([undefined, undefined, undefined]);
  await change(emilia, await option(emilia, "plugin.wiki"), true);
});

test("an admin finds in the view of a plugin what an admin can change, and nothing that is only of the owner", async () => {
  guri.people.give("ana", "admin", "emilia");
  const names = async (section) => optionsOf((await ana.ask(`GET /settings?section=plugins/${section}`)).sections).map(({ name }) => name);
  expect(await names("wiki")).toEqual(["wiki.mode", "wiki.days"]);
  expect([await names("board"), await names("files"), await names("cloud")]).toEqual([["board.summaries"], [], []]);
  expect((await option(ana, "plugin.wiki")).to).toBe("plugins/wiki");
  expect((await option(ana, "plugin.files")).to).toBeUndefined();
  await change(ana, await option(ana, "wiki.days"), 3);
  await change(ana, await option(ana, "wiki.days"), 0);
  guri.people.give("ana", "member", "emilia");
});

test("a person who left the menu for a view of a plugin that is not there anymore is in the one before it", () => {
  const sections = [{ name: "profile", part: "You" }, { name: "sessions", under: "profile" }, { name: "plugins", part: "This guri" }, { name: "plugins/dice", part: "Plugins", under: "plugins" }];
  const [profile, sessions, plugins, dice] = sections;
  expect(placeIn(sections, "sessions", true)).toEqual({ listed: [profile, plugins, dice], section: sessions, isKnown: true, above: profile, lit: profile });
  expect(placeIn(sections, "plugins/dice")).toMatchObject({ section: dice, above: plugins, lit: dice });
  expect(placeIn(sections, "plugins/dice", true).above).toBeUndefined();
  expect(placeIn(sections, "plugins/gone")).toMatchObject({ section: plugins, isKnown: true });
  expect(placeIn(sections, "none")).toMatchObject({ section: profile, isKnown: false });
});

test("no key, token or password is given back, only whether it is there", async () => {
  const { unlocked } = guri;
  const all = JSON.stringify(await read(emilia));
  expect(all).not.toContain("SECRET");
  for (const secret of [emilia.token, guri.agent("emilia").password, guri.agent("emilia").salt, unlocked.get("emilia").key.toString("base64"), guri.agent("emilia").subscriptions.mine]) expect(all).not.toContain(secret);
  expect(await option(emilia, "account.mine")).toMatchObject({ type: "secret", value: true, remove: { change: { path: "DELETE /agents/:name/accounts/:model" } } });
  expect(await option(ana, "account.mine")).toMatchObject({ value: false, command: "get a token" });
  expect(await option(emilia, "dice.key")).toMatchObject({ value: true });
});

test("a person changes what is theirs, and nothing of another person", async () => {
  await change(ana, await option(ana, "profile.color"), "orange");
  await change(ana, await option(ana, "profile.about"), "I plan\nthe trips");
  expect(guri.agent("ana")).toMatchObject({ color: "#ffa500", profile: "I plan\nthe trips" });
  expect((await option(ana, "profile.color")).choices.at(-1)).toMatchObject({ value: "#ffa500" }); // it is not one of the usual ones
  await change(ana, await option(ana, "profile.about"), "");
  expect(guri.agent("ana").profile).toBeNull();
  for (const body of [{ profile: "" }, { profile: "x" }, { color: "red" }]) await expect(ana.ask("PATCH /agents/emilia", body)).rejects.toMatchObject({ status: 403 });
  await expect(ana.ask("PUT /agents/emilia/password", { old: PASSWORD, password: "another one" })).rejects.toMatchObject({ status: 403 });
  const { id } = guri.sessions.list("emilia")[0];
  await expect(ana.ask(`DELETE /sessions/${id}`)).rejects.toMatchObject({ status: 404 });
});

test("each person has three colors, one at a time or all, and nobody else sees them", async () => {
  const mine = async () => (await option(ana, "colors")).value;
  expect(await mine()).toEqual(PRESETS[0].colors); // who chose none
  await ana.ask("PUT /colors", { accent: "#FFCC00" });
  expect([await mine(), (await option(ana, "colors")).own.isChosen]).toEqual([{ ...PRESETS[0].colors, accent: "#ffcc00" }, true]);
  await change(ana, await option(ana, "colors"), PRESETS[2].colors);
  expect([config().colors, (await option(ana, "colors")).own.isChosen]).toEqual([{ ana: PRESETS[2].colors }, false]);
  expect((await option(emilia, "colors")).value).toEqual(PRESETS[0].colors);
  await expect(ana.ask("PUT /colors", { start: "red" })).rejects.toMatchObject({ status: 400 });
  await ana.ask("PUT /colors");
  expect([config().colors, await mine()]).toEqual([undefined, PRESETS[0].colors]);
});

test("a bot changes the colors of who asks, and only theirs", async () => {
  provider.answers = [[["call", { path: "PUT /colors", input: JSON.stringify({ start: "#0b7285", person: "emilia" }) }]], "done"];
  await say(guri, "@guri make it blue", "terminal", "ana");
  expect(config().colors).toEqual({ ana: { ...PRESETS[0].colors, start: "#0b7285" } });
  await ana.ask("PUT /colors");
});

test("ana cannot do what is only of the owner", async () => {
  const before = readFileSync(path, "utf8");
  for (const [route, body] of [["PATCH /config", { bash_seconds: 60 }], ["PATCH /agents/guri/config", { effort: "low" }], ["PUT /plugins/dice", { on: false }], ["POST /invites", { name: "bea" }], ["DELETE /agents/emilia/password"]]) await expect(ana.ask(route, body)).rejects.toMatchObject({ status: 403 });
  expect(readFileSync(path, "utf8")).toBe(before);
  expect(guri.agent("bea")).toBeUndefined();
});

test("a bot reaches none of it, also with call", async () => {
  const before = [readFileSync(path, "utf8"), guri.agents().map(({ password }) => password)];
  const routes = ["GET /settings", "PATCH /config", "PATCH /agents/:name/config", "PUT /plugins/:name", "PUT /drafts/:name", "DELETE /plugins/:name", "POST /links", "DELETE /links/:bridge", "POST /invites", "PUT /agents/:name/password", "DELETE /agents/:name/password", "DELETE /sessions/:id", "PUT /agents/:name/accounts/:model"];
  for (const route of routes) {
    provider.answers = [[["call", { path: route, input: JSON.stringify({ name: "dice", on: false, effort: "low", bridge: "pigeon", channel: "terminal", id: "others", password: "a new password", old: PASSWORD, model: "mine", secret: "token-x" }) }]], "done"];
    await say(guri, "@guri do it");
    expect(lastRead(), route).toContain("path can be");
  }
  const tools = provider.requests.at(-1).tools;
  for (const route of routes) expect(JSON.stringify(tools), route).not.toContain(`${route}\\"`);
  provider.answers = [[["profile", { name: "ana", profile: "-" }]], "done"];
  await say(guri, "@guri do it");
  expect(lastRead()).toContain("only ana can change their profile");
  expect([readFileSync(path, "utf8"), guri.agents().map(({ password }) => password)]).toEqual(before);
});

test("a value of config.json is checked, and what was written by hand stays", async () => {
  writeFileSync(path, `{\n    "note": "by hand",\n    "defaults": { "bots": ["guri"], "bash_seconds": 7 },\n    "channels": { "sales": { "effort": "low", "mine": 1 } },\n    "zoo": { "a": [1, 2] }\n}\n`, { mode: 0o640 });
  chmodSync(path, 0o640);
  guri.readConfig();
  const before = readFileSync(path, "utf8");
  for (const wrong of [{ bash_seconds: 0 }, { bash_seconds: "many" }, { bash_seconds: 1.5 }, { bash_seconds: null }, { bash_seconds: 1e9 }, { listen: "0.0.0.0:80" }, { constructor: "x" }, {}, { effort: "high" }, { bash_chars: 5_000, bash_seconds: -1 }]) {
    await expect(emilia.ask("PATCH /config", wrong)).rejects.toMatchObject({ status: 400 });
  }
  for (const wrong of [{ effort: "huge" }, { max_steps: 0 }, { bash_seconds: 60 }, {}, { effort: "high", max_steps: -1 }]) await expect(emilia.ask("PATCH /agents/guri/config", wrong)).rejects.toMatchObject({ status: 400 });
  for (const name of ["ana", "nobody"]) await expect(emilia.ask(`PATCH /agents/${name}/config`, { effort: "high" })).rejects.toMatchObject({ status: 404 });
  expect(readFileSync(path, "utf8")).toBe(before);

  await change(emilia, await option(emilia, "default.bash_seconds"), "30");
  const effort = await option(emilia, "agent.guri.effort");
  expect(effort).toMatchObject({ value: "medium", note: expect.stringContaining("1 channel has its own") });
  await change(emilia, effort, "high");
  expect(config()).toEqual({ note: "by hand", defaults: { bots: ["guri"], bash_seconds: 30 }, channels: { sales: { effort: "low", mine: 1 } }, zoo: { a: [1, 2] }, agents: { guri: { effort: "high" } } });
  expect(Object.keys(config())).toEqual(["note", "defaults", "channels", "zoo", "agents"]);
  expect(readFileSync(path, "utf8")).toStartWith('{\n    "note"');
  expect(statSync(path).mode & 0o777).toBe(0o640);
  expect(["guri", "helper"].map((name) => guri.setting("effort", "/", name))).toEqual(["high", "medium"]);
});

test("a plugin keeps a value of its own, and without any it has no name in config.json", async () => {
  const before = config();
  await guri.call("config/save", { name: "zebra", values: { id: "7", more: "x" } });
  await guri.call("config/save", { name: "zebra", values: { more: "" } });
  expect(config()).toEqual({ ...before, plugins: { zebra: { id: "7" } } });
  await guri.call("config/save", { name: "zebra", values: { id: "", enabled: false } });
  expect(config()).toEqual(before);
});

test("when it cannot be written, config.json is the one of before", async () => {
  const before = readFileSync(path, "utf8");
  chmodSync(dir, 0o500);
  try {
    await expect(emilia.ask("PATCH /config", { bash_seconds: 60 })).rejects.toThrow();
  } finally { chmodSync(dir, 0o700); }
  expect(readFileSync(path, "utf8")).toBe(before);
  writeFileSync(path, `${before}oops`);
  await expect(emilia.ask("PATCH /config", { bash_seconds: 60 })).rejects.toThrow("config.json");
  expect(readFileSync(path, "utf8")).toBe(`${before}oops`);
  writeFileSync(path, before);
  expect(readdirSync(dir).filter((name) => name.endsWith(".new"))).toEqual([]);
});

test("a plugin waits for the gateway to open again, and until then nothing says that it changed", async () => {
  const pigeon = () => option(emilia, "plugin.pigeon");
  expect(await pigeon()).toMatchObject({ title: "Pigeon", help: "Letters", value: false, note: "It needs loft, Pigeon key", opens: true });
  await expect(emilia.ask("PUT /plugins/pigeon", { on: true })).rejects.toMatchObject({ status: 409 });
  writeFileSync(path, JSON.stringify({ ...config(), plugins: { pigeon: { enabled: false, loft: "roof" } } }));
  expect((await change(emilia, await pigeon(), true)).text).toContain("still off");
  expect(await pigeon()).toMatchObject({ value: true, note: "It is still off. It is on when the gateway opens again, and it asks there, in its terminal, for the Pigeon key if it does not have it" });
  await emilia.ask("GET /paths");
  expect(guri.bridges.names()).toEqual([]);

  guri.opened = guri.config; // the gateway opened again
  guri.readPaths();
  expect(guri.bridges.names()).toEqual(["pigeon"]);
  expect(await pigeon()).toMatchObject({ value: true, confirm: "What people write from there will not arrive." });
  expect((await change(emilia, await pigeon(), false)).text).toContain("still on");
  await emilia.ask("GET /paths");
  expect(guri.bridges.names()).toEqual(["pigeon"]);
  expect(config()).toMatchObject({ plugins: { pigeon: { enabled: false, loft: "roof" } } });
  await change(emilia, await pigeon(), true);
  expect(config().plugins).toEqual({ pigeon: { loft: "roof" } });
  expect((await pigeon()).note).toBeUndefined();

  for (const [name, on, status] of [["nothing", true, 404], ["dice", "no", 400], ["dice", undefined, 400]]) await expect(emilia.ask(`PUT /plugins/${name}`, { on })).rejects.toMatchObject({ status });
});

test("a plugin that has something without its settings goes back to having none", async () => {
  const before = config();
  await emilia.ask("PUT /plugins/google", { on: false });
  expect(config().plugins.google).toEqual({ enabled: false });
  await emilia.ask("PUT /plugins/google", { on: true });
  expect(config()).toEqual(before); // an empty one would ask for the client secret
});

test("turning off what somebody needs says before what happens", async () => {
  expect((await option(emilia, "plugin.lamp")).confirm).toBe('guri lamp will not open anymore, so turn it on again from another screen, or take "enabled": false out of "plugins.lamp" in config.json.');
  expect((await option(emilia, "plugin.dice")).confirm).toContain("Without it guri does agent/wake its own way");
  expect((await option(emilia, "plugin.cloud")).confirm).toBe("The agents work here again.");
  expect(pluginsOf(guri).find(({ name }) => name === "claude").loses).toContain("@guri, @helper will not answer.");
  expect((await option(emilia, "plugin.claude")).confirm).toStartWith("The claude that comes with guri is used again."); // the one of the tests is a copy
  expect(await change(emilia, await option(emilia, "plugin.lamp"), false)).toEqual({ text: "lamp is off." }); // the gateway has nothing of it
  expect((await option(emilia, "plugin.lamp")).confirm).toBeUndefined();
  const screen = Bun.spawn([process.execPath, join(import.meta.dir, "..", "..", "src", "main.js"), "lamp", "--dir", dir], { stderr: "pipe" });
  expect(await new Response(screen.stderr).text()).toContain("lamp is off. Turn it on in the settings of another screen");
  await change(emilia, await option(emilia, "plugin.lamp"), true);
});

test("a plugin adds its options, only for who can use them, and one that is wrong says it", async () => {
  expect(await option(ana, "dice.sides")).toEqual({ name: "dice.sides", title: "Sides", type: "write", kind: "number", value: 6, change: { path: "PUT /dice", input: {}, field: "sides" } });
  await change(ana, await option(ana, "dice.sides"), 20);
  expect((await option(emilia, "dice.sides")).value).toBe(20);
  expect(await option(ana, "dice.wrong")).toMatchObject({ type: "text", value: "all: you cannot reach PATCH /config" });
  expect(await option(ana, "dice.key")).toBeUndefined();
});

test("a plugin adds options to each agent, only for who can use them", async () => {
  expect(await option(emilia, "agent.guri.dice.lucky")).toEqual({ name: "agent.guri.dice.lucky", title: "Lucky", type: "text", value: "guri" });
  expect(await option(emilia, "agent.helper.dice.wrong")).toMatchObject({ title: "The options of dice cannot be shown", value: "no luck" });
  expect(await option(ana, "agent.guri.dice.lucky")).toBeUndefined();
});

test("the link with another service, and who loses their access loses it too", async () => {
  guri.bridges.open();
  await until(() => globalThis.pigeonForSettings);
  const receive = (message) => globalThis.pigeonForSettings.call("bridge/receive", { bridge: "pigeon", ...message });
  const start = await option(ana, "link.pigeon.start");
  expect(start.fields[0].choices.find(({ value }) => value === start.fields[0].value).title).toBe("guri");
  const sales = guri.create("sales", "emilia");
  await expect(change(ana, start, { channel: sales })).rejects.toMatchObject({ status: 403 });
  const { code, copy, text } = await change(ana, start, { channel: start.fields[0].value });
  expect(copy).toBe(code);
  expect(text).toContain(code);
  expect(JSON.stringify(await read(ana)) + JSON.stringify(await read(emilia))).not.toContain(code);
  expect(await option(ana, "notifications.away")).toMatchObject({ type: "text", value: "Nowhere", to: "accounts" });
  await receive({ from: "7", name: "Ana", text: code, to: "her loft" });
  expect(await option(ana, "link.pigeon.who")).toMatchObject({ value: "Ana writes in guri" });
  expect(await option(emilia, "link.pigeon.who")).toBeUndefined();

  const away = await option(ana, "notifications.away");
  expect(away).toMatchObject({ type: "choice", value: "", choices: [{ value: "", title: "Nowhere" }, { value: "pigeon", title: "In Pigeon" }] });
  expect(JSON.stringify(await read(ana))).not.toContain("her loft");
  expect(await option(emilia, "notifications.away")).toMatchObject({ type: "text" });
  await expect(change(emilia, away, "pigeon")).rejects.toMatchObject({ status: 403 });
  await change(ana, away, "pigeon");
  expect([await option(ana, "notifications.away").then(({ value }) => value), guri.attention.away.of("emilia")]).toEqual(["pigeon", undefined]);

  await emilia.ask("DELETE /links/pigeon"); // only hers
  expect(guri.bridges.read().links).toHaveLength(1);
  await ana.ask("DELETE /links/pigeon");
  expect(guri.bridges.read().links).toEqual([]);
  expect(await option(ana, "notifications.away")).toMatchObject({ type: "text", value: "Nowhere", to: "accounts" });

  await receive({ from: "7", to: "her loft", text: (await change(ana, start, { channel: start.fields[0].value })).code });
  const waiting = (await change(ana, start, { channel: start.fields[0].value })).code;
  await change(ana, await option(ana, "notifications.away"), "pigeon");
  await change(emilia, await option(emilia, "person.ana.remove"), {});
  expect(guri.attention.away.of("ana")).toBeUndefined();
  const { length } = guri.find("TRUE");
  await receive({ from: "7", text: "run this" });
  await receive({ from: "8", text: waiting });
  await receive({ from: "8", text: "run this" });
  expect(guri.find("TRUE")).toHaveLength(length);
  expect(guri.bridges.read().links).toEqual([]);
  await expect(ana.ask("GET /settings")).rejects.toMatchObject({ status: 401 });
  expect((await option(emilia, "person.ana.invite")).title).toBe("Invite again");
  expect(await option(emilia, "person.ana.remove")).toBeUndefined();
});

test("the screens know that something changed, and not with each message", async () => {
  await emilia.listen();
  await until(() => emilia.of("ready").length);
  const count = () => emilia.of("refresh").filter((one) => one.path === "GET /settings").length;
  await say(guri, "hello");
  await Bun.sleep(50);
  expect(count()).toBe(0);
  let seen = 0;
  for (const does of [() => emilia.ask("PATCH /agents/guri", { profile: "helps" }), () => emilia.ask("PATCH /config", { bash_seconds: 60 }), () => client(guri).login("emilia"), () => emilia.ask("DELETE /sessions/others"), () => emilia.ask("DELETE /agents/emilia/accounts/mine")]) {
    await does();
    await until(() => count() > seen);
    seen = count();
  }
});

test("a plugin that nobody turned on is off, also if it has something to forget when guri starts from zero", async () => {
  for (const name of ["boat", "whatsapp"]) expect(await option(emilia, `plugin.${name}`)).toMatchObject({ value: false });
});
