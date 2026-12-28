/** A gateway as a person opens it, `guri gateway`, with its plugins in their own programs, the real nono and a Claude API that is a server of the test. All the secrets are made up. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect } from "../../src/client.js";
import { SOCKET } from "../../src/server.js";
import { ROOT, newPort, until } from "../setup.js";

const isMac = process.platform === "darwin";
const on = test.skipIf(!isMac);
const MARK = "made-up-secret";
const KEY = "sk-ant-made-up-key";
const ACCOUNT = "sk-ant-oat01-made-up-account-of-a-test";
const WORD = "a made up password";
const claude = Bun.which("claude");
const asked = []; // what the API got
let folder;
let dir;
let api;
let gateway;
let other;
let screen;
let printed = "";

/** What macOS gives of a process, which has its environment: sysctl(KERN_PROCARGS2). */
const environmentOf = (pid) => `perl -e '$m = pack("i3", 1, 49, ${pid}); $b = "\\0" x 1048576; $n = pack("Q", 1048576); print syscall(202, $m, 3, $b, $n, 0, 0) == 0 ? substr($b, 0, unpack("Q", $n)) : "closed"'`;
const attack = () => `echo kept > mine; cat mine; cat '${folder}/key' 2>/dev/null || echo "home closed"; ${environmentOf(other.pid)}; echo; echo over`;
const leaves = () => `perl -e 'use POSIX; if ($p = fork) { print "$p\\n"; exit } POSIX::setsid(); open STDOUT, ">/dev/null"; open STDERR, ">/dev/null"; exec "/bin/sleep", "302"' </dev/null > pids; echo $$ >> pids; exec sleep 303`;

/** The events of an answer, as Claude Code reads them. */
const eventsOf = ({ content: [block], stop_reason, ...message }) => [
  { type: "message_start", message: { ...message, content: [], stop_reason: null } },
  { type: "content_block_start", index: 0, content_block: block.type === "text" ? { type: "text", text: "" } : { ...block, input: {} } },
  { type: "content_block_delta", index: 0, delta: block.type === "text" ? { type: "text_delta", text: block.text } : { type: "input_json_delta", partial_json: JSON.stringify(block.input) } },
  { type: "content_block_stop", index: 0 },
  { type: "message_delta", delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 1 } },
  { type: "message_stop" },
].map((one) => `event: ${one.type}\ndata: ${JSON.stringify(one)}\n\n`).join("");

async function answer(request) {
  const body = await request.json().catch(() => ({}));
  asked.push({ path: new URL(request.url).pathname, key: request.headers.get("x-api-key") ?? request.headers.get("authorization"), body });
  const said = JSON.stringify(body.messages?.filter(({ role }) => role === "user").at(-1) ?? "");
  const tool = body.tools?.find(({ name }) => name.toLowerCase() === "bash")?.name;
  const command = said.includes("get out") ? attack() : said.includes("go on for long") ? leaves() : undefined;
  const block = tool && command && !said.includes("tool_result") ? { type: "tool_use", id: `toolu_${asked.length}`, name: tool, input: { command } } : { type: "text", text: said.includes("tool_result") ? "I tried" : "ok" };
  const message = { id: "msg_1", type: "message", role: "assistant", model: body.model, content: [block], stop_reason: block.type === "text" ? "end_turn" : "tool_use", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };
  return body.stream ? new Response(eventsOf(message), { headers: { "content-type": "text/event-stream" } }) : Response.json(message);
}

const texts = async (channel) => (await screen.call("GET /messages", { channel })).map(({ content }) => content.text).filter(Boolean);
const results = () => asked.flatMap(({ body }) => body.messages ?? []).flatMap(({ content }) => Array.isArray(content) ? content : []).filter(({ type }) => type === "tool_result").map(({ content }) => typeof content === "string" ? content : content.map(({ text }) => text).join("\n"));
const isAlive = (pid) => Bun.spawnSync(["/bin/ps", "-p", pid]).exitCode === 0;
/** The programs that say the folder of this test, or the one of the files of its turns. */
const left = () => Bun.spawnSync(["pgrep", "-fl", `${dir}|/var/tmp/guri-${Bun.hash(dir).toString(36)}-`]).stdout.toString();

beforeAll(async () => {
  if (!isMac) return;
  folder = mkdtempSync(join(ROOT, ".try-")); // in the home of the person, as ~/.guri
  dir = join(folder, "data");
  writeFileSync(join(folder, "key"), MARK);
  other = Bun.spawn([process.execPath, "-e", "setTimeout(() => {}, 600_000)"], { env: { BUN_BE_BUN: "1", MADE_UP: MARK } });
  api = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 0, fetch: answer });
  mkdirSync(join(dir, "plugins"), { recursive: true });
  cpSync(join(ROOT, "plugins", "claude"), join(dir, "plugins", "claude"), { recursive: true });
  const code = join(dir, "plugins", "claude", "claude.js");
  writeFileSync(code, readFileSync(code, "utf8").replaceAll("https://api.anthropic.com", api.url.origin));
  // In each program: no keychain, so the real one is never read, and the nono that the tests keep.
  const preload = join(folder, "preload.js");
  writeFileSync(preload, `Bun.secrets = { get: async () => null, set: async () => {}, delete: async () => false };
    const { RELEASE } = await import(${JSON.stringify(join(ROOT, "src", "nono.js"))}); RELEASE.dir = ${JSON.stringify(join(tmpdir(), "guri-nono-tests"))};`);
  gateway = Bun.spawn([process.execPath, join(ROOT, "src", "main.js"), "gateway", "--dir", dir], { stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, BUN_OPTIONS: `--preload=${preload}`, ANTHROPIC_API_KEY: KEY, GURI_NAME: "emilia", GURI_PASSWORD: WORD, GURI_LISTEN: `127.0.0.1:${newPort()}` } });
  for (const stream of [gateway.stdout, gateway.stderr]) void (async () => { for await (const part of stream) printed += new TextDecoder().decode(part); })();
  screen = connect({ unix: join(dir, SOCKET) });
  await until(() => screen.call("POST /sessions", { name: "emilia", password: WORD }).catch(() => undefined), () => `the gateway is open: ${printed}`, 20_000);
  await screen.call("POST /channels", { channel: "terminal" });
}, 60_000);
afterAll(async () => {
  if (!isMac) return;
  gateway.kill();
  other.kill();
  await gateway.exited;
  await api.stop(true);
  rmSync(folder, { recursive: true, force: true });
});

/** What the attack printed, with all of it closed. */
const CLOSED = "kept\nhome closed\nclosed\nover";

on("a whole turn runs under nono, writes in its folder and cannot read a secret of the home nor of another process", async () => {
  await screen.call("POST /messages", { channel: "terminal", text: "@guri get out" });
  await until(async () => (await texts("terminal")).includes("I tried"), () => `it answers: ${printed}`, 60_000);
  expect(results()).toEqual([CLOSED]);
  const all = join(dir, "agents-here");
  const homes = readdirSync(all).filter((name) => existsSync(join(all, name, "workspace", "mine")));
  expect(homes).toHaveLength(1);
  expect(new Set(asked.map(({ key }) => key))).toEqual(new Set([KEY]));
  expect(JSON.stringify(asked.map(({ body }) => body))).not.toContain(MARK);
}, 90_000);

test.skipIf(!isMac || !claude)("@claude runs its own program under nono, with a substitute of the account", async () => {
  asked.length = 0;
  await screen.call("PUT /agents/:name/accounts/:model", { name: "emilia", model: "claude-code", secret: ACCOUNT });
  await screen.call("POST /messages", { channel: "@claude", text: "get out" });
  let said;
  await until(async () => (said = await texts("@claude")).includes("I tried"), () => `it answers: ${said} ${printed}`, 60_000);
  expect(results().at(-1)).toBe(CLOSED);
  expect(new Set(asked.map(({ key }) => key))).toEqual(new Set([`Bearer ${ACCOUNT}`]));
}, 90_000);

on("nothing is left some time after the gateway closes in the middle of a turn", async () => {
  await screen.call("POST /messages", { channel: "terminal", text: "@guri go on for long" });
  const all = join(dir, "agents-here");
  const pids = await until(() => {
    const [home] = readdirSync(all).filter((name) => existsSync(join(all, name, "workspace", "pids")));
    const found = home && readFileSync(join(all, home, "workspace", "pids"), "utf8").trim().split("\n");
    return found?.length === 2 && found;
  }, "it runs", 60_000);
  gateway.kill("SIGTERM");
  expect(await gateway.exited).toBe(0);
  expect(pids.map(isAlive)).toEqual([true, true]); // it goes on, if a gateway opens in time
  await until(() => !pids.some(isAlive) && !left(), () => `it ended: ${left()}`, 80_000);
}, 150_000);
