/** What config.json can say: its guide has every field, and the owner is told of the ones that nobody reads. */
import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FIELDS, unknownIn } from "../../src/config.js";
import { ROOT, addPlugin, client, createData, createGateway } from "../setup.js";

const dir = createData();
addPlugin(dir, "lamp", "export const open = () => {};", { "lamp/ui/open": { function: "open", help: "opens it" } });
const guri = createGateway(dir);
const path = join(dir, "config.json");

test("the guide of config.json has every field, and no other one", () => {
  const { plugins } = guri;
  const guide = readFileSync(join(ROOT, "skills", "edit-config", "SKILL.md"), "utf8");
  const rows = guide.split("\n").filter((line) => line.startsWith("| `")).flatMap((line) => [...line.split(" | ")[0].matchAll(/`([^`]+)`/g)].map(([, name]) => name));
  const known = [
    ...Object.entries(FIELDS).flatMap(([section, names]) => names.map((name) => `${section}.${name}`)),
    ...plugins.names().flatMap((name) => (plugins.about(name).fields ?? []).map((field) => `plugins.${name}.${field}`)),
  ];
  expect(rows.sort()).toEqual(known.sort());
  expect(unknownIn(guri.config, guri)).toEqual([]);
  for (const name of plugins.names()) expect(plugins.about(name).fields ?? plugins.about(name).needs).toEqual(expect.arrayContaining(plugins.about(name).needs));
});

test("the names that nobody reads are told to the owner without their values, and stay", async () => {
  guri.create("trip", "emilia");
  const text = JSON.stringify({
    agents: { guri: "SECRET" }, server: { listen: "127.0.0.1:1", port: 1 }, defaults: { effort: "low", host: "here", bash: ["SECRET"] },
    channels: { terminal: { bash: true, effort: "high" }, bash: true, trip: "SECRET", nowhere: {} },
    talks: { ana: { 3: { at: 5 } } }, sidebars: { ana: { favorites: [3] } },
    plugins: { board: { summaries: "off" }, boat: { type: "small", size: "SECRET", enabled: true }, lamp: { any: 1 }, nothing: {}, claude: false },
    shortcuts: { move_key: "m", master_key: "m", people: { ana: { search: "main+f", find: "SECRET" } } },
  });
  writeFileSync(path, text);
  guri.readConfig();
  const unknown = ["agents", "server.port", "defaults.bash", "shortcuts.master_key", "shortcuts.people.ana.find", "channels.terminal.bash", "channels.bash", "channels.trip", "channels.nowhere", "plugins.boat.size", "plugins.nothing"];
  expect(unknownIn(guri.config, guri)).toEqual(unknown);

  const settings = async (name) => (await (await client(guri).login(name)).ask("GET /settings")).sections.flatMap(({ groups }) => groups.flatMap(({ options }) => options)).find(({ name }) => name === "config.unknown");
  expect(await settings("emilia")).toMatchObject({ type: "text", value: unknown.join(", ") });
  expect(await settings("ana")).toBeUndefined();
  expect(readFileSync(path, "utf8")).toBe(text);
});

test("the settings give the private conversations and the shortcuts of who asks, and of nobody else", async () => {
  Object.assign(guri.config, { talks: { emilia: { 1: { at: 1 } }, ana: { 2: { at: 1 } } }, sidebars: { emilia: { favorites: [1] }, ana: { favorites: [2] } }, shortcuts: { people: { emilia: { search: "main+y" }, ana: { search: "main+u" } } } });
  const whose = async (who) => {
    const { talks, sidebars, shortcuts } = JSON.parse((await guri.call("GET /config", {}, who)).split("\nnames there")[0]);
    return [Object.keys(talks ?? {}), Object.keys(sidebars ?? {}), Object.keys(shortcuts.people ?? {})];
  };
  expect(await whose({ person: "emilia" })).toEqual([["emilia"], ["emilia"], ["emilia"]]);
  expect(await whose({ bot: "guri", tool: true, starter: "ana", channel: guri.channelId("terminal") })).toEqual([["ana"], ["ana"], ["ana"]]);
  expect(await whose({ person: "nobody" })).toEqual([[], [], []]);
});
