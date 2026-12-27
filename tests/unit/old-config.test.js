/** A config.json with the names of before: every value stays, and the same plugins are on. */
import { expect, test } from "bun:test";
import { chmodSync, lstatSync, readFileSync, readdirSync, renameSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isOff, ownOf, talksOf } from "../../src/config.js";
import { tryOut } from "../../src/gateway.js";
import { renamed } from "../../src/old-config.js";
import { ROOT, addPlugin, close, createData, createGateway, createGuri } from "../setup.js";

const FIRST = { bots: ["guri"], effort: "medium", max_tokens: 16_000, max_steps: 25, api_seconds: 600, history_chars: 80_000, private: false, bash_seconds: 110, bash_chars: 25_000 };
const channels = { "/": FIRST };
/** Each shape that a guri of before wrote or asked to write by hand. */
const SHAPES = {
  "the first one": [{ channels }, { defaults: FIRST, channels: {} }],
  "with a channel, after another name for one, which wrote the key too": [
    { master_key: "m", channels: { "/": FIRST, trip: { private: true }, "trip/hotels": { effort: "low" } } },
    { defaults: FIRST, channels: { trip: { private: true }, "trip/hotels": { effort: "low" } }, shortcuts: { move_key: "m" } },
  ],
  "when the space moved the rows": [{ master_key: "space", channels }, { defaults: FIRST, shortcuts: { move_key: "space" } }],
  "a server": [
    { channels, listen: "0.0.0.0:4821", url: ["https://a.example.com", "https://b.example.com"], proxies: ["10.0.0.1"], web: false },
    { defaults: FIRST, server: { listen: "0.0.0.0:4821", url: ["https://a.example.com", "https://b.example.com"], proxies: ["10.0.0.1"], web: false } },
  ],
  "only the web apart": [{ wui: { listen: "0.0.0.0:80", proxies: ["10.0.0.1"] } }, { plugins: { wui: { listen: "0.0.0.0:80", proxies: ["10.0.0.1"] } } }],
  "every plugin, some of them off": [
    { channels, off: ["telegram", "board"], boat: { type: "small", idle_seconds: 900 }, telegram: {}, email: { address: "guri@example.com" }, whatsapp: { phone_id: "1" }, google: { client_id: "a" }, "oauth-google": { client_id: "b", domain: ["example.com"] } },
    { defaults: FIRST, plugins: { boat: { type: "small", idle_seconds: 900 }, telegram: { enabled: false }, board: { enabled: false }, email: { address: "guri@example.com" }, whatsapp: { phone_id: "1" }, google: { client_id: "a" }, "oauth-google": { client_id: "b", domain: ["example.com"] } } },
  ],
  "off with one name, and a plugin that has false": [{ channels, off: "routines", boat: false }, { defaults: FIRST, plugins: { boat: false, routines: { enabled: false } } }],
  "shortcuts": [{ channels, keys: { ana: { main: "option", search: "main+f" } } }, { defaults: FIRST, shortcuts: { people: { ana: { main: "option", search: "main+f" } } } }],
  "where it runs, the summaries and the private conversations that are pinned": [
    { channels: { "/": { ...FIRST, host: "boat" } }, boat: {}, board: { summaries: "off" }, talks: { ana: { 3: { pinned: true, at: 5 } } } },
    { defaults: { ...FIRST, host: "boat" }, plugins: { boat: {}, board: { summaries: "off" } }, talks: { ana: { 3: { pinned: true, at: 5 } } } },
  ],
  "what nobody reads": [
    { channels: { "/": { ...FIRST, bash: ["ana"] }, terminal: { bash: true } }, agents: { guri: { model: "x" } } },
    { defaults: { ...FIRST, bash: ["ana"] }, channels: { terminal: { bash: true } }, plugins: { agents: { guri: { model: "x" } } } },
  ],
};

const read = (dir, name = "config.json") => JSON.parse(readFileSync(join(dir, name), "utf8"));
const copies = (dir) => readdirSync(dir).filter((name) => name.startsWith("config.old")).sort();

for (const [title, [old, now]] of Object.entries(SHAPES)) {
  test(`the names of now: ${title}`, () => {
    const { channels: inside = {}, ...rest } = now;
    expect(renamed(structuredClone(old))).toEqual({ ...rest, ...(Object.keys(inside).length && { channels: inside }) });
    expect(renamed(now)).toBe(now);

    const dir = createData();
    const text = `${JSON.stringify(old, null, 4)}\n`;
    writeFileSync(join(dir, "config.json"), text);
    const guri = createGuri(dir);
    expect(readFileSync(join(dir, "config.old.json"), "utf8")).toBe(text);
    expect(guri.config).toEqual({ channels: {}, ...now });
    for (const [path, own] of Object.entries(old.channels ?? {})) for (const [name, value] of Object.entries(own)) expect(guri.setting(name, path)).toEqual(value);
    const { master_key = "m", off = [] } = old;
    expect(guri.master()).toBe(master_key);
    expect(talksOf(guri.config, "ana")).toEqual(old.talks?.ana ?? {});
    for (const name of guri.plugins.names()) {
      expect([name, isOff(name, guri.config)]).toEqual([name, [off].flat().includes(name)]);
      expect([name, Boolean(ownOf(name, guri.config))]).toEqual([name, Boolean(old[name]) || [off].flat().includes(name)]);
    }
    close(guri);

    const written = readFileSync(join(dir, "config.json"), "utf8");
    close(createGuri(dir));
    expect([readFileSync(join(dir, "config.json"), "utf8"), copies(dir)]).toEqual([written, ["config.old.json"]]);
  });
}

test("the file keeps its place, its indentation and who can read it, and a copy never goes over another", () => {
  const dir = createData();
  const path = join(dir, "config.json");
  writeFileSync(join(dir, "real.json"), `{\n    "listen": "127.0.0.1:1"\n}\n`);
  chmodSync(join(dir, "real.json"), 0o600);
  symlinkSync(join(dir, "real.json"), path);
  writeFileSync(join(dir, "config.old.json"), "mine");
  close(createGuri(dir));
  expect(lstatSync(path).isSymbolicLink()).toBe(true);
  expect(readFileSync(path, "utf8")).toStartWith('{\n    "server": {\n        "listen"');
  expect(copies(dir)).toEqual(["config.old-2.json", "config.old.json"]);
  expect(readFileSync(join(dir, "config.old.json"), "utf8")).toBe("mine");
  for (const name of ["real.json", "config.old-2.json"]) expect(statSync(join(dir, name)).mode & 0o777).toBe(0o600);
});

test("checking the code does not write the real file, also through a link", async () => {
  const dir = createData();
  const text = '{"listen": "127.0.0.1:1"}';
  writeFileSync(join(dir, "real.json"), text);
  symlinkSync(join(dir, "real.json"), join(dir, "config.json"));
  await tryOut(dir);
  expect([readFileSync(join(dir, "real.json"), "utf8"), copies(dir)]).toEqual([text, []]);
});

test("a file that cannot be read stays as it is, and one of now too", () => {
  const dir = createData();
  const path = join(dir, "config.json");
  writeFileSync(path, "{ oops");
  expect(() => createGuri(dir)).toThrow("could not read config.json");
  expect([readFileSync(path, "utf8"), copies(dir)]).toEqual(["{ oops", []]);

  const other = createData();
  const text = '{"telegram": {}, "plugins": {}, "note": 1}';
  writeFileSync(join(other, "config.json"), text);
  close(createGuri(other));
  expect([readFileSync(join(other, "config.json"), "utf8"), copies(other)]).toEqual([text, []]);
});

test("a screen reads the names of before, and only the gateway writes the ones of now", async () => {
  const dir = createData();
  addPlugin(dir, "board", "export function start({ settings }) { console.log(JSON.stringify(settings)); process.exit(0); }", { "board/ui/open": { function: "start", help: "opens it" } });
  const guri = createGateway(dir);
  renameSync(join(dir, "config.json"), join(dir, "now.json"));
  const old = '{"board": {"wide": true}}';
  writeFileSync(join(dir, "config.json"), old);
  const screen = Bun.spawn([process.execPath, join(ROOT, "src", "main.js"), "board", "--dir", dir], { stdout: "pipe" });
  expect(JSON.parse(await new Response(screen.stdout).text())).toEqual({ wide: true });
  expect([readFileSync(join(dir, "config.json"), "utf8"), copies(dir)]).toEqual([old, []]);
  renameSync(join(dir, "now.json"), join(dir, "config.json"));
  guri.close();
});
