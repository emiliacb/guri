import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { newFolder } from "../folders.js";
import { runProgram } from "../../src/gateway.js";
import { Fatal } from "../../src/guri.js";

const { askApi, askCode, readAccount } = await import("../../plugins/claude/claude.js"); // it imports "guri", which gateway.js has to register first

const REQUEST = { key: "k", account: "sk-ant-oat01-test", model: "sonnet", system: "You are guri", messages: [{ role: "user", content: "hello" }], tools: [{ name: "bash" }], effort: "medium", maxTokens: 100, seconds: 5 };
const { fetch } = globalThis;
const { PATH } = process.env;
const folder = newFolder();
let sent;
const who = { call: (_, program) => runProgram(program, { folder, secrets: [] }) };

const answer = (status, body) => { globalThis.fetch = async (url, { headers, body: text }) => { sent = { url, headers, body: JSON.parse(text) }; return Response.json(body, { status }); }; };

beforeAll(() => {
  writeFileSync(join(folder, "claude"), `#!/bin/bash
env > "${folder}/env"; cat > "${folder}/input"
grep -q FAIL "${folder}/input" && { echo "not logged in" >&2; exit 1; }
echo '{"type":"result","is_error":false,"structured_output":{"text":"I run it","calls":[{"name":"bash","input":{"command":"ls"}}]}}'`);
  chmodSync(join(folder, "claude"), 0o755);
  process.env.PATH = `${folder}:${PATH}`;
  process.env.ANTHROPIC_API_KEY = "NOT THIS";
});

afterAll(() => {
  globalThis.fetch = fetch;
  process.env.PATH = PATH;
  delete process.env.ANTHROPIC_API_KEY;
});

test("the API gets the conversation and the key", async () => {
  answer(200, { content: [{ type: "text", text: "hi" }], stop_reason: "end_turn" });
  expect(await askApi(REQUEST)).toEqual({ content: [{ type: "text", text: "hi" }], stop: "end_turn" });
  expect(sent.url).toBe("https://api.anthropic.com/v1/messages");
  expect(sent.headers["x-api-key"]).toBe("k");
  expect(sent.body).toMatchObject({ system: "You are guri", messages: REQUEST.messages, max_tokens: 100 });
});

test("only what can pass is tried again", async () => {
  const failure = async (status) => { answer(status, { error: { message: "no" } }); return askApi(REQUEST).catch((error) => error); };
  for (const status of [400, 401]) expect(await failure(status)).toBeInstanceOf(Fatal);
  for (const status of [429, 500, 529]) expect(await failure(status)).not.toBeInstanceOf(Fatal);
});

test("Claude Code answers with the tools of guri, without the key of the API or the login of this computer", async () => {
  const { content, stop } = await askCode(REQUEST, who);
  expect(stop).toBe("tool_use");
  expect(content).toMatchObject([{ type: "text", text: "I run it" }, { type: "tool_use", name: "bash", input: { command: "ls" } }]);
  const env = readFileSync(join(folder, "env"), "utf8");
  expect(env).not.toContain("NOT THIS");
  expect(env).not.toContain(`HOME=${homedir()}\n`); // where the login of this computer is
  expect(env).toContain("CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-test\n");
  expect(env).toMatch(/^CLAUDE_CONFIG_DIR=.*guri-home-/m);
  expect(existsSync(env.match(/^HOME=(.*)$/m)[1])).toBe(false);
  await expect(askCode({ ...REQUEST, messages: [{ role: "user", content: "FAIL" }] }, who)).rejects.toThrow("not logged in");
});

test("only the token of claude setup-token is taken", () => {
  const token = `sk-ant-oat01-${"a".repeat(80)}`;
  expect(readAccount({ text: `${token.slice(0, 40)}\n  ${token.slice(40)} ` })).toBe(token); // as a terminal cuts it
  for (const other of ["", "hello", `sk-ant-api03-${"a".repeat(80)}`]) expect(() => readAccount({ text: other })).toThrow("sk-ant-oat");
});
