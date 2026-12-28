/**
 * A gateway as a person opens it, `guri gateway`, with its plugins in their own programs, its Linux machine, the real nono and the real Claude Code. The model
 * of the bots is a server of the test, and the one of the agent another one, inside of its place. All the secrets are made up.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { connect } from "../../src/client.js";
import { SOCKET } from "../../src/server.js";
import { newFolder } from "../folders.js";
import { giveFiles, helpersOf } from "../machine-files.js";
import { ROOT, newPort, until } from "../setup.js";

const on = test.skipIf(process.platform !== "darwin" || process.arch !== "arm64");
const KEY = "sk-ant-made-up-key";
const ACCOUNT = "sk-ant-oat01-made-up-account-of-a-test";
const WORD = "a made up password";
const INSIDE = 8787; // the port of the model in the place of the agent
const LONG = 75; // seconds, more than the minute that the machine waits with nobody in it
let folder;
let dir;
let api;
let gateway;
let screen;
let printed = "";
let said = 0;

/** The events of an answer, as Claude Code reads them. */
const eventsOf = ({ content: [block], stop_reason, ...message }) => [
  { type: "message_start", message: { ...message, content: [], stop_reason: null } },
  { type: "content_block_start", index: 0, content_block: block.type === "text" ? { type: "text", text: "" } : { ...block, input: {} } },
  { type: "content_block_delta", index: 0, delta: block.type === "text" ? { type: "text_delta", text: block.text } : { type: "input_json_delta", partial_json: JSON.stringify(block.input) } },
  { type: "content_block_stop", index: 0 },
  { type: "message_delta", delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 1 } },
  { type: "message_stop" },
].map((one) => `event: ${one.type}\ndata: ${JSON.stringify(one)}\n\n`).join("");
const messageOf = (model, block) => ({ id: "msg_1", type: "message", role: "assistant", model, content: [block], stop_reason: block.type === "text" ? "end_turn" : "tool_use", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });

/** The bot runs what comes after "run:" in the last message, and then says what it printed. */
async function answer(request) {
  const body = await request.json().catch(() => ({}));
  const last = body.messages?.filter(({ role }) => role === "user").at(-1)?.content ?? "";
  const result = Array.isArray(last) && last.find(({ type }) => type === "tool_result");
  const command = /run: ([^\n"]+)/.exec(typeof last === "string" ? last : last.map(({ text }) => text).join("\n"))?.[1];
  const block = result || !command ? { type: "text", text: `it said ${JSON.stringify(result?.content ?? "nothing")}` } : { type: "tool_use", id: `toolu_${++said}`, name: "bash", input: { command } };
  return Response.json(messageOf(body.model, block));
}

/** The one of the agent is node, in its place: it asks for a command, and then says with which key it was asked and what the command printed. */
const MODEL = `
const eventsOf = ${eventsOf}; const messageOf = ${messageOf};
require("node:http").createServer(async (request, response) => {
  let text = ""; for await (const part of request) text += part;
  const body = JSON.parse(text || "{}");
  const results = (body.messages ?? []).flatMap(({ content }) => Array.isArray(content) ? content : []).filter(({ type }) => type === "tool_result");
  const isWhole = body.tools?.some(({ name }) => name === "Bash");
  const block = !isWhole ? { type: "text", text: "ok" } : results.length ? { type: "text", text: "asked with " + request.headers.authorization + ", and it said " + JSON.stringify(results.at(-1).content) } : { type: "tool_use", id: "toolu_inside", name: "Bash", input: { command: "uname; id -u; echo has $CLAUDE_CODE_OAUTH_TOKEN; command -v claude" } };
  const message = messageOf(body.model, block);
  response.writeHead(200, { "content-type": body.stream ? "text/event-stream" : "application/json" }).end(body.stream ? eventsOf(message) : JSON.stringify(message));
}).listen(${INSIDE}, "127.0.0.1");`;

async function open() {
  gateway = Bun.spawn([process.execPath, join(ROOT, "src", "main.js"), "gateway", "--dir", dir], { stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, BUN_OPTIONS: `--preload=${join(folder, "preload.js")}`, ANTHROPIC_API_KEY: KEY, GURI_NAME: "emilia", GURI_PASSWORD: WORD, GURI_LISTEN: `127.0.0.1:${newPort()}` } });
  for (const stream of [gateway.stdout, gateway.stderr]) void (async () => { for await (const part of stream) printed += new TextDecoder().decode(part); })();
  screen = connect({ unix: join(dir, SOCKET) });
  await until(() => screen.call("POST /sessions", { name: "emilia", password: WORD }).catch(() => undefined), () => `the gateway is open: ${printed}`, 20_000);
}
const texts = async (channel) => (await screen.call("GET /messages", { channel })).map(({ content }) => content.text).filter(Boolean);
async function answered(channel, text, ms) {
  let all;
  return until(async () => (all = await texts(channel)).find((one) => one.includes(text)), () => `it says ${text}: ${JSON.stringify(all)} ${printed}`, ms);
}

beforeAll(async () => {
  if (process.platform !== "darwin" || process.arch !== "arm64") return;
  folder = newFolder();
  dir = join(folder, "data");
  api = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 0, fetch: answer });
  mkdirSync(join(dir, "plugins"), { recursive: true });
  cpSync(join(ROOT, "plugins", "claude"), join(dir, "plugins", "claude"), { recursive: true });
  const [code, says] = ["claude.js", "plugin.json"].map((name) => join(dir, "plugins", "claude", name));
  const changed = readFileSync(code, "utf8")
    .replace('upstream: "https://api.anthropic.com"', `upstream: "http://127.0.0.1:${INSIDE}"`).replaceAll("https://api.anthropic.com", api.url.origin)
    .replace(/command: \[\n\s+"claude", (?=[^\]]*bypassPermissions)/, () => `command: ["/bin/sh", "-c", 'node -e "$0" & sleep 1; claude "$@"; code=$?; kill $!; exit $code', ${JSON.stringify(MODEL)}, `);
  expect(changed).toContain("kill $!");
  writeFileSync(code, changed);
  // Without them the requests of the bots leave from the gateway, which is where their model is.
  writeFileSync(says, JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(readFileSync(says, "utf8"))).filter(([path]) => !/^provider\/claude\/(request|response)$/.test(path)))));
  writeFileSync(join(folder, "preload.js"), "Bun.secrets = { get: async () => null, set: async () => {}, delete: async () => false };"); // so the real keychain is never read
  await giveFiles(dir);
  await open();
  await screen.call("POST /channels", { channel: "terminal" });
}, 120_000);
afterAll(async () => {
  if (!gateway) return;
  gateway.kill();
  await gateway.exited;
  await api.stop(true);
});

on("the first message has its answer without waiting for the machine, which is made meanwhile, and a turn runs there", async () => {
  await screen.call("POST /messages", { channel: "terminal", text: "@guri hello" });
  await answered("terminal", "nothing", 15_000);
  expect(readdirSync(join(dir, "machine")).filter((name) => name.startsWith("system-"))).toEqual([]);
  await screen.call("POST /messages", { channel: "terminal", text: "@guri run: uname; pwd; touch /var/tmp/x || echo closed" });
  expect(await answered("terminal", "Linux", 150_000)).toMatch(/Linux.*\/home\/agent\/workspace.*closed/s);
}, 180_000);

on("@claude works there with Claude Code, and its commands do not get the account", async () => {
  await screen.call("PUT /agents/:name/accounts/:model", { name: "emilia", model: "claude-code", secret: ACCOUNT });
  await screen.call("POST /messages", { channel: "@claude", text: "try it" });
  const text = await answered("@claude", "asked with", 90_000);
  expect(text).toMatch(/and it said .*Linux.*2\d{4}.*has\\n\/usr\/local\/bin\/claude/s);
  expect(text).toContain("Bearer [a secret]"); // what puts the account in the requests is outside of nono
  expect(text.split("and it said")[1]).not.toMatch(/a secret|made-up-account/);
}, 120_000);

for (const signal of ["SIGTERM", "SIGKILL"]) on(`a gateway that ends with ${signal} in the middle of a turn leaves it going on, and the next one gets its answer`, async () => {
  const mark = `over-${signal}`;
  const machine = helpersOf(dir);
  await screen.call("POST /messages", { channel: "terminal", text: `@guri run: echo began > ${mark}; sleep ${LONG}; echo ${mark} $(uptime -s)` });
  await until(() => said, "it is asked", 20_000);
  await Bun.sleep(6_000);
  gateway.kill(signal);
  await gateway.exited;
  await Bun.sleep((LONG + 5) * 1_000);
  expect(helpersOf(dir)).toBe(machine);
  expect(machine).not.toBe("");
  await open();
  expect(await answered("terminal", `${mark} 20`, 60_000)).toContain(mark);
  expect((await texts("terminal")).filter((one) => one.includes(`${mark} 20`) && one.includes("it said"))).toHaveLength(1);
}, 240_000);

on("no machine is left on after the gateway closes", async () => {
  await Bun.sleep(5_000); // the program of the last turn hears that it is over after its answer is there. Without that it waits for a gateway
  gateway.kill();
  await gateway.exited;
  await until(() => !helpersOf(dir), "it turns off", 90_000);
}, 120_000);
