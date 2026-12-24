import { Database } from "bun:sqlite";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect } from "../../src/ui.js";
import { PASSWORD, ROOT, addPlugin, close, createData, createGuri, until } from "../setup.js";

// A copy of guri, because these tests change its code.
const code = mkdtempSync(join(tmpdir(), "guri-test-"));
const dir = createData();
const main = join(code, "src", "main.js");
const views = [];
let gateway;
let screen;
let printed = "";

/** Changes the first command of /help, to see which version answers. */
const change = (from, to) => writeFileSync(join(code, "src", "paths.js"), readFileSync(join(code, "src", "paths.js"), "utf8").replace(from, () => to));
const texts = () => views.at(-1)?.messages.map(({ content }) => content.text) ?? [];

async function enter() {
  screen = await until(() => connect(`ws+unix://${join(dir, "guri.sock")}`, (event, data) => { if (event === "view/changed") views.push(data); }).catch(() => undefined), "the gateway is open", 10_000);
  await screen.call("session/open", { name: "emilia", password: PASSWORD });
  await screen.call("view/open", { channel: "terminal" });
}

/** What /help says, after connecting again. */
async function help() {
  await enter();
  const before = texts().length;
  await screen.call("message/send", { channel: "terminal", text: "/help" });
  await until(() => texts().length >= before + 2);
  return texts().at(-1);
}

beforeAll(async () => {
  for (const folder of ["src", "plugins", "skills"]) cpSync(join(ROOT, folder), join(code, folder), { recursive: true });
  // It changes the code of guri from a tool, and goes on after that.
  addPlugin(dir, "claude", `export const answer = async ({ messages }) => {
    const last = JSON.stringify(messages.at(-1));
    if (last.includes("tool_result")) return { content: [{ type: "text", text: last.includes("EDITED") ? "changed it" : "something else" }], stop: "end_turn" };
    return { content: [{ type: "tool_use", id: "call_1", name: "bash", input: { command: "sed -i.bak 's/this list/the list of a bot/' ${join(code, "src", "paths.js")}; sleep 2; echo EDITED" } }], stop: "tool_use" };
  };`, { "provider/claude/ask": { function: "answer", help: "answers", models: ["sonnet"] } });
  close(createGuri(dir));
  gateway = Bun.spawn([process.execPath, main, "gateway", "--dir", dir], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  for (const stream of [gateway.stdout, gateway.stderr]) (async () => { for await (const part of stream) printed += new TextDecoder().decode(part); })();
  await enter();
});
afterAll(() => gateway.kill());

test("a bot that changes the code of guri finishes its step, and goes on with the new one", async () => {
  await screen.call("message/send", { channel: "terminal", text: "@guri change your help" });
  await until(() => enter().then(() => texts().at(-1) === "changed it", () => false), "the answer", 15_000);
  expect(await help()).toContain("the list of a bot");
}, 30_000);

test("code that does not work is not used, and the screens are told", async () => {
  const notices = [];
  const other = await connect(`ws+unix://${join(dir, "guri.sock")}`, (event, data) => { if (event === "notice/show") notices.push(data.text); });
  await other.call("session/open", { name: "ana", password: PASSWORD });
  change("export function createPaths(guri) {", "export function createPaths(guri) { broken();");
  await until(() => notices.some((text) => text.includes("broken")), "a notice", 10_000);
  expect(await help()).toContain("the list of a bot");

  change("{ broken();", "{");
  change("the list of a bot", "the fixed list");
  await until(() => help().then((text) => text.includes("the fixed list"), () => false), "the fixed code", 15_000);
}, 40_000);

test("closing it closes both processes", async () => {
  gateway.kill();
  expect(await gateway.exited).toBe(0);
  expect(connect(`ws+unix://${join(dir, "guri.sock")}`)).rejects.toThrow("not running");
  expect(Bun.spawnSync(["pgrep", "-f", main]).stdout.toString()).toBe("");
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
