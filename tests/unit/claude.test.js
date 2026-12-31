import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { newFolder } from "../folders.js";
import { runProgram } from "../programs.js";
import { Fatal } from "../../src/guri.js";

const { askApi, askCode, readAccount, readCode, resetsAt } = await import("../../plugins/claude/claude.js"); // it imports "guri", which gateway.js has to register first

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

test("without a key that works it says also how to give one to a server, which has no terminal", async () => {
  answer(401, {});
  for (const key of [undefined, "k"]) await expect(askApi({ ...REQUEST, key })).rejects.toThrow("in ANTHROPIC_API_KEY");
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

test("a limit of the account is said in plain words, with the moment when it is over", () => {
  const now = Date.UTC(2026, 11, 27, 23, 46);
  expect(resetsAt("resets 1am (UTC)", now)).toBe(Date.UTC(2026, 11, 28, 1));
  expect(resetsAt("resets 10:30pm (Europe/Madrid)", Date.UTC(2026, 11, 27, 12))).toBe(Date.UTC(2026, 11, 27, 21, 30));
  expect(resetsAt("resets Jan 3, 12pm (UTC)", now)).toBe(Date.UTC(2027, 0, 3, 12));
  expect(resetsAt("resets 1am (Mars/Olympus)", now)).toBeUndefined();
  let thrown;
  try { readCode({ line: { type: "result", is_error: true, result: "You've hit your 5-hour limit · resets 1am (UTC)" } }); } catch (error) { thrown = error; }
  expect(thrown).toMatchObject({ reached: "its 5-hour limit", resets: resetsAt("resets 1am (UTC)") });
  let unread;
  try { readCode({ line: { type: "result", is_error: true, result: "You've hit your weekly limit · resets soon" } }); } catch (error) { unread = error; }
  expect(unread.message).toBe("Claude Code: You've hit your weekly limit · resets soon");
  expect(unread.reached).toBeUndefined();
  expect(() => readCode({ line: { type: "result", is_error: true, result: "You've hit your limit · resets 1am (UTC)" } })).toThrow(expect.objectContaining({ reached: "its limit" }));
});

test("only the token of claude setup-token is taken", () => {
  const token = `sk-ant-oat01-${"a".repeat(80)}`;
  expect(readAccount({ text: `${token.slice(0, 40)}\n  ${token.slice(40)} ` })).toBe(token); // as a terminal cuts it
  for (const other of ["", "hello", `sk-ant-api03-${"a".repeat(80)}`]) expect(() => readAccount({ text: other })).toThrow("sk-ant-oat");
});
