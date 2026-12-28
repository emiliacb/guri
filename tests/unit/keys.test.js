import { afterEach, beforeEach, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { newFolder } from "../folders.js";
import { findKey } from "../../src/gateway.js";
import { ROOT, newPort, until } from "../setup.js";

const WANTED = { name: "far-key", title: "Far", url: "https://example.com", env: "FAR_KEY_FOR_TESTS" };
const { secrets } = Bun;
const { isTTY } = process.stdin;
let saved;
let asked;

const ask = (answer) => async () => { asked++; return answer; };

beforeEach(() => {
  saved = undefined;
  asked = 0;
  Bun.secrets = { get: async () => saved, set: async ({ value }) => { saved = value; } };
  process.stdin.isTTY = true;
});
afterEach(() => {
  Bun.secrets = secrets;
  process.stdin.isTTY = isTTY;
  delete process.env.FAR_KEY_FOR_TESTS;
});

test("a key is asked once and saved in the keychain", async () => {
  expect(await findKey(WANTED, ask(" KEY "), false)).toBe("KEY");
  expect(await findKey(WANTED, ask("OTHER"), false)).toBe("KEY");
  expect([asked, saved]).toEqual([1, "KEY"]);
  expect(await findKey(WANTED, ask("OTHER"), true)).toBe("OTHER");
  expect(saved).toBe("OTHER");
});

test("without a keychain the key comes from the environment, or lasts until the gateway closes", async () => {
  const fail = async () => { throw new Error("no keychain"); };
  Bun.secrets = { get: fail, set: fail };
  expect(await findKey(WANTED, ask("KEY"), false)).toBe("KEY");
  process.env.FAR_KEY_FOR_TESTS = "FROM-ENV";
  expect(await findKey(WANTED, ask("KEY"), false)).toBe("FROM-ENV");
  process.stdin.isTTY = false;
  expect(await findKey(WANTED, ask("KEY"), false)).toBe("FROM-ENV");
  delete process.env.FAR_KEY_FOR_TESTS;
  expect(await findKey(WANTED, ask("KEY"), false)).toBe("");
  expect(asked).toBe(1);
});

test("the first person can be created where there is no keychain", async () => {
  const dir = newFolder();
  const preload = join(dir, "preload.js");
  writeFileSync(preload, "const fail = async () => { throw new Error('no keychain'); }; Bun.secrets = { get: fail, set: fail };");
  let output = "";
  const gateway = Bun.spawn([process.execPath, "--preload", preload, join(ROOT, "src", "main.js"), "run-gateway", "--dir", dir], { terminal: { cols: 130, rows: 24, data: (_, data) => { output += new TextDecoder().decode(data); } }, env: { ...process.env, ANTHROPIC_API_KEY: "FROM-ENV", GURI_LISTEN: `127.0.0.1:${newPort()}` } });
  for (const [label, line] of [["Username:", "emilia"], ["Password:", "a secret"], ["Again:", "a secret"]]) {
    await until(() => output.includes(label), label);
    gateway.terminal.write(`${line}\r`);
  }
  await until(() => output.includes("The gateway is running"), () => output, 10_000);
  expect(output).not.toMatch(/Paste your|FROM-ENV/);
  gateway.kill();
  await gateway.exited;
}, 20_000);
