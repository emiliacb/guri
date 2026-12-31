/** A plugin of the folder of the data that is wrong never stops guri: it opens without it, and /safe has the page that comes with guri. */
import { afterAll, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openUi, tellLeft } from "../../src/gateway.js";
import { serve } from "../../src/server.js";
import { PASSWORD, ROOT, addPlugin, addWorst, client, close, createData, createGateway, createGuri, newPort, turnOffMachine, until } from "../setup.js";

const closing = [];
afterAll(() => closing.forEach((end) => end()));
const read = { function: "read", by: "member", help: "says it" };
const READ = "export const read = () => ({ says: 'mine' });";
const plugins = async (person) => (await person.ask("GET /settings?section=plugins")).sections[0].groups;
const optionOf = async (person, name) => (await plugins(person)).flatMap(({ options }) => options).find((one) => one.name === name);

test("guri opens without the plugins that are wrong and with the rest, and the owner is told and can take them away", async () => {
  const dir = createData();
  addPlugin(dir, "good", READ, { "GET /good": read });
  addPlugin(dir, "signs", READ, { "agent/system/ask": { ...read, secrets: ["SIGNS_SECRET"] } });
  addPlugin(dir, "listed", READ, { about: { needs: "address" }, "GET /listed": read });
  addPlugin(dir, "torn", READ, {});
  writeFileSync(join(dir, "plugins", "torn", "plugin.json"), "{");
  addPlugin(dir, "board", READ, { "GET /tasks": { view: "x" }, "GET /broken": "read" }); // it has the name of an included one
  const guri = createGateway(dir);
  closing.push(() => guri.close());
  expect(Object.keys(guri.plugins.without).sort()).toEqual(["board", "listed", "signs", "torn"]);
  expect(guri.plugins.without.signs).toContain("system is how guri signs");
  expect(guri.secrets(({ plugin }) => plugin === "signs")).toEqual(["SIGNS_SECRET"]); // nobody else reads it
  expect(guri.plugins.folderOf("board")).toBe(join(ROOT, "plugins", "board"));
  expect([...guri.paths.values()].some(({ plugin }) => plugin === "board")).toBe(true);

  const emilia = await client(guri).login("emilia");
  expect(await emilia.ask("GET /good")).toEqual({ says: "mine" });
  tellLeft(guri);
  const [{ text }] = guri.sql("SELECT content ->> '$.text' AS text FROM messages ORDER BY id DESC LIMIT 1");
  expect(text).toMatch(/^guri opened without these plugins.*signs \(system is how/);

  expect((await plugins(emilia))[0].title).toBe("guri opened without these");
  const { change, help } = await optionOf(emilia, "left.torn");
  expect(help).toContain("plugin.json of torn");
  await emilia.ask("DELETE /plugins/torn", change.input);
  expect([await optionOf(emilia, "left.torn"), existsSync(join(dir, "plugins", "torn"))]).toEqual([undefined, false]);

  addPlugin(dir, "signs", READ, { "GET /signs": read }); // and one that is right again is used
  guri.readPaths();
  expect(await emilia.ask("GET /signs")).toEqual({ says: "mine" });
});

test("two plugins that ask for the same key are both left out, so none gets the one of the other", () => {
  const dir = createData();
  for (const name of ["first", "second"]) addPlugin(dir, name, READ, { [`GET /${name}`]: { ...read, key: { name: "shared", title: "key", url: "x" } } });
  const guri = createGuri(dir);
  expect(Object.keys(guri.plugins.without).sort()).toEqual(["first", "second"]);
});

test("the yes to a plugin that would be left out changes nothing, and neither one that leaves another out", async () => {
  const dir = createData();
  const key = { name: "shared", title: "key", url: "x" };
  addPlugin(dir, "zed", READ, { "GET /zed": { ...read, key } });
  const guri = createGateway(dir);
  closing.push(() => guri.close());
  const emilia = await client(guri).login("emilia");
  for (const [name, paths, says] of [["signs", { "agent/system/ask": read }, "system is how"], ["abc", { "GET /abc": { ...read, key } }, "asks for its key too"]]) {
    addPlugin(dir, name, READ, paths);
    renameSync(join(dir, "plugins", name), join(dir, "drafts", name));
    const { change } = await optionOf(emilia, `draft.${name}`);
    await expect(emilia.ask(`PUT /drafts/${name}`, change.input)).rejects.toThrow(says);
    expect([existsSync(join(dir, "plugins", name)), guri.plugins.without]).toEqual([false, {}]);
  }
});

test("a copy of an included plugin that is turned off gives its place back, and can come back", async () => {
  const dir = createData();
  const guri = createGateway(dir);
  closing.push(() => guri.close());
  const emilia = await client(guri).login("emilia");
  cpSync(join(ROOT, "plugins", "wui"), join(dir, "plugins", "wui"), { recursive: true });
  writeFileSync(join(dir, "plugins", "wui", "page.html"), "mine");
  writeFileSync(join(dir, "plugins", "wui", "page.js"), "my code");
  guri.readPaths();
  const page = async () => (await fetch(guri.url)).text();
  expect(await page()).toStartWith("mine");
  expect((await optionOf(emilia, "plugin.wui")).confirm).toContain("comes with guri is used again");
  await emilia.ask("PUT /plugins/wui", { on: false });
  expect(await page()).toContain("/plugins/wui/page.js");
  expect(await optionOf(emilia, "plugin.wui")).toMatchObject({ value: true });
  await emilia.ask("POST /plugins/wui/back", (await optionOf(emilia, "used.wui")).change.input);
  expect(await page()).toStartWith("mine");
});

test("/safe has the page that comes with guri, and changes no path for anybody", async () => {
  const dir = createData();
  const guri = createGateway(dir);
  closing.push(() => guri.close());
  const get = (path, headers) => fetch(guri.url + path, { headers, redirect: "manual" });
  renameSync(join(dir, "plugins"), join(dir, "other"));
  expect(await (await get("/")).text()).not.toContain("rescue.js"); // it would lead to the same page
  renameSync(join(dir, "other"), join(dir, "plugins"));

  const no = { function: "no", help: "says no" };
  addPlugin(dir, "wall", `${READ} export const no = () => { throw new Error('no'); };`, { "GET /stickers": { ...no, by: "owner" }, "GET /statuses": no, "GET /wall": { ...no, by: "member" } });
  addPlugin(dir, "wui", READ, { "wui/ui/open": { function: "read", browser: "page.html", help: "opens" }, "GET /copied": { ...read, by: "guest" } });
  writeFileSync(join(dir, "plugins", "wui", "page.html"), "mine");
  guri.readPaths();
  expect(guri.plugins.without).toEqual({});
  const opened = await get("/safe");
  const [cookie] = opened.headers.get("set-cookie").split(";");
  expect([opened.status, opened.headers.get("location")]).toEqual([302, "/#/settings/plugins"]);
  expect((await get("/safe?off", { cookie })).headers.get("set-cookie")).toContain("max-age=0");
  for (const [path, dest] of [["/safe", "image"], ["/safe", "empty"], ["/", "document"], ["/ui.js", "script"]]) expect((await get(path, { "sec-fetch-dest": dest })).headers.get("set-cookie")).toBeNull();

  expect(await (await get("/")).text()).toBe('mine<script src="/rescue.js"></script>');
  const page = await (await get("/", { cookie })).text();
  expect(page).toContain("/plugins/wui/page.js");
  expect(page).toContain('<script src="/rescue.js" data-safe>');
  expect(await (await get("/plugins/wui/page.js")).text()).toBe("my code");
  expect(await (await get("/plugins/wui/page.js", { cookie })).text()).toBe(readFileSync(join(ROOT, "plugins", "wui", "page.js"), "utf8"));

  const emilia = await client(guri.url).login("emilia");
  const { code } = await emilia.ask("POST /invites", { name: "ana", role: "guest" });
  const ana = client(guri.url);
  ana.token = (await ana.ask("POST /sessions", { name: "ana", password: PASSWORD, invite: code, device: "a test" })).token;
  for (const [who, expected] of [[ana, [403, 400, 403, 200]], [client(guri.url), [401, 401, 401, 401]]]) {
    for (const headers of [{}, { cookie }]) {
      const answers = [];
      for (const path of ["GET /stickers", "GET /statuses", "GET /wall", "GET /copied"]) answers.push((await who.raw(path, undefined, headers)).status);
      expect(answers).toEqual(expected);
    }
  }
});

test("with the worst plugin, the owner logs in at /safe and takes it away", async () => {
  const guri = createGateway();
  closing.push(() => guri.close());
  const replaced = addWorst(guri);
  expect([guri.plugins.without, replaced.filter((path) => guri.paths.get(path).plugin !== "worst")]).toEqual([{}, []]);
  const cookie = (await fetch(`${guri.url}/safe`, { redirect: "manual" })).headers.get("set-cookie").split(";")[0];
  expect(await (await fetch(guri.url, { headers: { cookie } })).text()).toContain("/plugins/wui/page.js");
  const emilia = client(guri.url);
  const safe = async (route, body) => {
    const response = await emilia.raw(route, body, { cookie });
    return { status: response.status, ...await response.json() };
  };
  emilia.token = (await safe("POST /sessions", { name: "emilia", password: PASSWORD, device: "a test" })).token;
  const channel = guri.channelId("terminal");
  expect(replaced).toContain("GET /statuses");
  expect(await safe("GET /statuses")).toMatchObject({ status: 400, error: "the worst" });
  expect((await safe(`GET /messages?channel=${channel}`)).status).toBe(200);
  const { change } = (await emilia.ask("GET /settings?section=plugins/worst")).sections[0].groups.at(-1).options[0];
  expect(change.path).toBe("DELETE /plugins/:name");
  expect((await safe("DELETE /plugins/worst", change.input)).status).toBe(200);
  expect((await safe("GET /statuses")).status).toBe(200);
});

test("/safe is there with the page off, and not without a web", async () => {
  const guriWith = (config) => {
    const guri = createGuri();
    guri.saveConfig(guri.config = { ...guri.config, ...config, server: { listen: `127.0.0.1:${newPort()}`, ...config.server } });
    guri.readPaths();
    closing.push(serve(guri));
    return guri.url;
  };
  const off = guriWith({ plugins: { wui: { enabled: false } } });
  const page = await fetch(off);
  expect([page.status, (await page.json()).error]).toEqual([404, expect.stringContaining("Open /safe")]);
  const { headers } = await fetch(`${off}/safe`, { redirect: "manual" });
  expect((await fetch(off, { headers: { cookie: headers.get("set-cookie").split(";")[0] } })).status).toBe(200);
  expect((await fetch(`${guriWith({ server: { web: false } })}/safe`)).status).toBe(404);
});

test("a screen of the folder of the data that does not load leaves its place to the included one", async () => {
  const dir = createData();
  const guri = createGateway(dir);
  closing.push(() => guri.close());
  addPlugin(dir, "wui", "export const open = (", { "wui/ui/open": { function: "open", browser: "page.html", help: "opens" } });
  process.env.GURI_LISTEN = `127.0.0.1:${newPort()}`;
  try {
    await openUi("wui", dir);
    expect(await (await fetch(`http://${process.env.GURI_LISTEN}`)).text()).toContain("/plugins/wui/page.js");
  } finally { delete process.env.GURI_LISTEN; }
});

/** The whole command, whose gateway a plugin can end. */
function openGateway(dir) {
  turnOffMachine(dir);
  let printed = "";
  const program = Bun.spawn([process.execPath, "--preload", join(ROOT, "tests", "orphan.js"), join(ROOT, "src", "main.js"), "gateway", "--dir", dir], { stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, GURI_LISTEN: `127.0.0.1:${newPort()}` } });
  closing.push(() => program.kill());
  for (const stream of [program.stdout, program.stderr]) void (async () => { for await (const part of stream) printed += new TextDecoder().decode(part); })();
  return { program, printed: () => printed };
}

test("a gateway that ends while it opens opens again without the plugins of the folder, and with them the next time", async () => {
  const dir = createData();
  close(createGuri(dir));
  // Nothing checks the color of an agent
  addPlugin(dir, "odd", READ, { "agent/odd/ask": { ...read, color: { toString: 1 } } });
  writeFileSync(join(dir, "plugins", ".DS_Store"), "");
  const { program, printed } = openGateway(dir);
  await until(() => printed().includes("The gateway is running"), printed, 20_000);
  expect(printed()).toContain("guri opened without these plugins");
  const emilia = await client({ dir }).login("emilia");
  expect((await plugins(emilia))[0].options.map(({ name }) => name).join()).not.toContain("DS_Store");
  expect((await optionOf(emilia, "left.odd")).help.length).toBeGreaterThan(5);
  addPlugin(dir, "odd", READ, { "GET /odd": read });
  await emilia.ask("POST /restart", {});
  await until(() => client({ dir }).login("emilia").then((again) => again.ask("GET /odd")).then(({ says }) => says === "mine", () => false), printed, 20_000);
  program.kill();
}, 60_000);

test("without plugins of its own, a gateway that cannot open ends", async () => {
  const dir = createData();
  renameSync(join(dir, "plugins"), join(dir, "other"));
  mkdirSync(join(dir, "plugins"));
  writeFileSync(join(dir, "config.json"), "{");
  writeFileSync(join(dir, "plugins", ".DS_Store"), "");
  const program = Bun.spawn([process.execPath, join(ROOT, "src", "main.js"), "gateway", "--dir", dir], { stdin: "ignore", stdout: "ignore", stderr: "pipe" });
  expect((await new Response(program.stderr).text()).match(/^guri: /gm)).toHaveLength(1); // it tried once
  expect(await program.exited).toBe(1);
}, 20_000);
