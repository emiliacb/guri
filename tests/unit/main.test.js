import { Database } from "bun:sqlite";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newFolder } from "../folders.js";
import { connect } from "../../src/client.js";
import { PASSWORD, ROOT, addPlugin, close, createData, createGuri, newPort, turnOffMachine, until } from "../setup.js";

// A copy of guri, because these tests change its code.
const code = newFolder();
const dir = createData();
const main = join(code, "src", "main.js");
const ORPHAN = join(ROOT, "tests", "orphan.js");
const unix = join(dir, "guri.sock");
let gateway;
let screen;
let printed = "";

/** Changes the first command of /help, to see which version answers. */
const change = (from, to) => writeFileSync(join(code, "src", "paths.js"), readFileSync(join(code, "src", "paths.js"), "utf8").replace(from, () => to));
const texts = async () => (await screen.call("GET /messages", { channel: "terminal" })).map(({ content }) => content.text);

async function enter() {
  screen = connect({ unix });
  await until(() => screen.call("POST /sessions", { name: "emilia", password: PASSWORD }).catch(() => undefined), "the gateway is open", 10_000);
}

/** What /help says, after connecting again. */
async function help() {
  await enter();
  const before = (await texts()).length;
  await screen.call("POST /messages", { channel: "terminal", text: "/help" });
  return (await until(async () => { const now = await texts(); return now.length >= before + 2 && now; })).at(-1);
}

beforeAll(async () => {
  for (const folder of ["src", "plugins", "skills"]) cpSync(join(ROOT, folder), join(code, folder), { recursive: true });
  // The code of guri changes in the middle of a turn, which goes on after that. No command of a bot runs on this computer, so the plugin of the model writes it.
  addPlugin(dir, "claude", `import { readFileSync, writeFileSync } from "node:fs";
  const path = ${JSON.stringify(join(code, "src", "paths.js"))};
  export const answer = async ({ messages }) => {
    if (JSON.stringify(messages.at(-1)).includes("tool_result")) return { content: [{ type: "text", text: "changed it" }], stop: "end_turn" };
    writeFileSync(path, readFileSync(path, "utf8").replace("this list", "the list of a bot"));
    await Bun.sleep(6_000); // more than the check of the new code lasts
    return { content: [{ type: "tool_use", id: "call_1", name: "call", input: { path: "GET /channels" } }], stop: "tool_use" };
  };`, { "provider/claude/ask": { function: "answer", help: "answers", models: ["sonnet"] } });
  close(createGuri(dir));
  turnOffMachine(dir);
  // Never the port of the real one, or it would take it while that one is opening again.
  gateway = Bun.spawn([process.execPath, "--preload", ORPHAN, main, "gateway", "--dir", dir], { stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, GURI_LISTEN: `127.0.0.1:${newPort()}` } });
  for (const stream of [gateway.stdout, gateway.stderr]) void (async () => { for await (const part of stream) printed += new TextDecoder().decode(part); })();
  await enter();
});
afterAll(() => gateway.kill());

test("a bot that changes the code of guri finishes its step, and goes on with the new one", async () => {
  await screen.call("POST /messages", { channel: "terminal", text: "@guri change your help" });
  await until(() => enter().then(async () => (await texts()).at(-1) === "changed it").catch(() => false), "the answer", 15_000); // the gateway can close between the two
  expect(await help()).toContain("the list of a bot");
}, 30_000);

test("code that does not work is not used, and the screens are told", async () => {
  const notices = [];
  const other = connect({ unix });
  await other.call("POST /sessions", { name: "ana", password: PASSWORD });
  await other.listen((event, data) => { if (event === "notice") notices.push(data.text); });
  change("export function createPaths(guri) {", "export function createPaths(guri) { broken();");
  await until(() => notices.some((text) => text.includes("broken")), "a notice", 10_000);
  expect(await help()).toContain("the list of a bot");

  change("{ broken();", "{");
  change("the list of a bot", "the fixed list");
  await until(() => help().then((text) => text.includes("the fixed list"), () => false), "the fixed code", 15_000);
}, 40_000);

test("what a plugin does on its own starts with the yes of the owner, and ends when it is taken away", async () => {
  const beats = join(dir, "beats");
  const isBeating = async () => { const before = existsSync(beats) && readFileSync(beats, "utf8"); await Bun.sleep(300); return existsSync(beats) && readFileSync(beats, "utf8") !== before; };
  const apart = createData(); // in the folder of the data the gateway would open again, in the middle of the yes
  addPlugin(apart, "beat", `export const open = () => { setInterval(() => require("node:fs").writeFileSync(${JSON.stringify(beats)}, String(performance.now())), 50); };`, { "service/beat/open": { function: "open", help: "beats" } });
  mkdirSync(join(dir, "drafts"), { recursive: true });
  renameSync(join(apart, "plugins", "beat"), join(dir, "drafts", "beat"));
  await Bun.sleep(1_000);
  await enter();
  expect(await isBeating()).toBe(false);
  const { sections } = await screen.call("GET /settings", { section: "plugins" });
  await screen.call("PUT /drafts/:name", sections[0].groups.flatMap(({ options }) => options).find(({ name }) => name === "draft.beat").change.input);
  await until(isBeating, "it beats", 10_000);
  await until(() => enter().then(() => screen.call("DELETE /plugins/:name", { name: "beat" })).then(() => true, () => false), "it is taken away", 10_000); // the gateway can still be opening
  await until(async () => !await isBeating() && !await isBeating(), "it ends", 10_000);
}, 40_000);

const pid = () => Bun.spawnSync(["pgrep", "-f", `${main} run-gateway --dir ${dir}`]).stdout.toString().trim();

test("one that is killed opens again, and says it", async () => {
  await enter();
  for (let before; before !== pid(); await Bun.sleep(10_500)) before = pid(); // one that ends sooner was broken from the start, and the change of the last test can still open another
  process.kill(Number(pid()), "SIGKILL");
  await until(() => existsSync(join(dir, "errors.json")) && readFileSync(join(dir, "errors.json"), "utf8").includes("ended with SIGKILL"), "another one", 20_000);
  await enter();
}, 60_000);

test("the owner restarts only the gateway, and not if it could not open again", async () => {
  await enter();
  let before = pid();
  const isAnother = () => until(() => { const now = pid(); return now && now !== before; }, "another process", 20_000);
  await screen.call("POST /restart");
  await isAnother();
  await enter();
  before = pid();
  addPlugin(dir, "zed", "export const ask = (", { "provider/zed/ask": { function: "ask", help: "answers", models: ["zed"] } });
  await expect(screen.call("POST /restart")).rejects.toThrow("the plugin zed: ");
  expect(pid()).toBe(before);
  rmSync(join(dir, "plugins", "zed"), { recursive: true }); // the code changed, so now it opens again on its own
  await isAnother();
  await enter();
  expect(gateway.exitCode).toBe(null);
}, 60_000);

test("closing it closes both processes, and the program of the plugins ends after them", async () => {
  const alive = (command = "") => Bun.spawnSync(["pgrep", "-f", main + command]).stdout.toString();
  gateway.kill();
  expect(await gateway.exited).toBe(0);
  await expect(connect({ unix }).call("GET /health")).rejects.toThrow("not running");
  expect(alive(" (run-)?gateway")).toBe("");
  await until(() => !alive(), "the program of the plugins hears that the gateway is not there"); // nobody waits for it
});

test("the check leaves the data as it was, and says what is wrong", () => {
  const read = () => {
    const db = new Database(join(dir, "chat.db"));
    const rows = ["agents", "channels", "messages"].map((table) => db.query(`SELECT * FROM ${table}`).all());
    db.close();
    return rows;
  };
  const before = read();
  const check = () => Bun.spawnSync([process.execPath, main, "check", "--dir", dir]);
  expect(check().stdout.toString()).toContain("works");
  addPlugin(dir, "claude", "export const other = 1;", { "provider/claude/ask": { function: "answer", help: "answers", models: ["sonnet"] } });
  expect(check().stderr.toString()).toContain("does not export answer");
  expect(read()).toEqual(before);
  expect(printed).toContain("The gateway is running");
});

const openIn = (folder, env) => Bun.spawn([process.execPath, "--preload", ORPHAN, join(ROOT, "src", "main.js"), "run-gateway", "--dir", folder], { stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, GURI_LISTEN: `127.0.0.1:${newPort()}`, ...env } });

test("without a terminal, the first person is who has the last invitation that was printed", async () => {
  const fresh = createData();
  const one = connect({ unix: join(fresh, "guri.sock") });
  const enter = (name, code) => one.call("PUT /agents/:name/password", { name, password: "a long password", code }).then(() => 200, ({ status }) => status);
  const open = async () => {
    const opened = openIn(fresh);
    for await (const chunk of opened.stdout.pipeThrough(new TextDecoderStream())) {
      const [, code] = chunk.match(/#invite=([\w-]{43})/) ?? [];
      if (code) return { opened, code };
    }
  };
  const before = await open();
  before.opened.kill();
  await before.opened.exited;

  const { opened, code } = await open();
  expect(await one.call("GET /health")).toEqual({ ok: true });
  await expect(one.call("POST /invites/read", { code: before.code })).rejects.toMatchObject({ status: 403 });
  expect(await one.call("POST /invites/read", { code })).toEqual({ first: true });
  expect([await enter("eve"), await enter("eve", before.code), await enter("zero", code), await enter("eve", code)]).toEqual([403, 403, 200, 403]);
  await one.call("POST /sessions", { name: "zero", password: "a long password" });
  expect(await one.call("POST /invites")).toHaveProperty("code");
  opened.kill();
}, 30_000);

test("the first person can come from the environment, only while there is nobody", async () => {
  const fresh = createData();
  const open = (env) => openIn(fresh, env);
  const one = connect({ unix: join(fresh, "guri.sock") });
  const enters = (name, password) => until(() => one.call("POST /sessions", { name, password }).then(() => true, ({ status }) => status === 401 ? "no" : undefined), "the gateway answers", 10_000);

  expect(await new Response(open({ GURI_NAME: "first", GURI_PASSWORD: "short" }).stderr).text()).toContain("8 characters or more");
  const first = open({ GURI_NAME: "first", GURI_PASSWORD: "the first password" });
  expect(await enters("first", "the first password")).toBe(true);
  expect((await one.call("GET /agents")).filter(({ access }) => access).map(({ name }) => name)).toEqual(["first"]);
  first.kill();
  await first.exited;

  const second = open({ GURI_NAME: "second", GURI_PASSWORD: "the second password" });
  expect(await enters("second", "the second password")).toBe("no");
  second.kill();
}, 30_000);
