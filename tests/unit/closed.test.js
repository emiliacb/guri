/** The key of the messages on a server, which has no keychain: from the environment to a guri that is encrypted, and what is said when it does not open. */
import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { openUi } from "../../src/gateway.js";
import { newKey } from "../../src/sealed.js";
import { PASSWORD, ROOT, client, close, createData, createGuri, newPort, turnOffMachine, until } from "../setup.js";

setDefaultTimeout(60_000);
const dir = createData();
close(createGuri(dir));
turnOffMachine(dir);
const port = newPort();
const far = `http://127.0.0.1:${port}`;
const emilia = client(far);
const NO_KEYCHAIN = join(ROOT, "tests", "no-keychain.js");
let gateway;
let printed;
const end = async () => { gateway?.kill(); await gateway?.exited; };
afterAll(end);

/** Closes the gateway and opens it with another environment, as a platform does. @returns what /health says */
async function open(env = {}) {
  await end();
  printed = "";
  gateway = Bun.spawn([process.execPath, "--preload", join(ROOT, "tests", "orphan.js"), "--preload", NO_KEYCHAIN, join(ROOT, "src", "main.js"), "run-gateway", "--dir", dir], { stdin: "ignore", stdout: "ignore", stderr: "pipe", ipc() {}, env: { ...process.env, GURI_LISTEN: `127.0.0.1:${port}`, ...env } });
  void (async () => { for await (const part of gateway.stderr) printed += new TextDecoder().decode(part); })();
  return until(() => fetch(`${far}/health`).then((response) => response.json(), () => undefined), "it answers", 30_000);
}
const login = async () => Object.assign(emilia, { token: (await client(far).login("emilia")).token });

test("two steps, and from then on it opens with the key, or with the recovery code", async () => {
  expect(await open({ GURI_CODE: "0000" })).toMatchObject({ ok: true }); // a guri that was never encrypted
  await login();
  const { copy: key } = await emilia.ask("POST /encryption", { password: PASSWORD });
  expect(await open({ GURI_KEY: key })).toMatchObject({ ok: true });
  const { copy: code } = await emilia.ask("POST /encryption", { password: PASSWORD });
  await login();
  await emilia.ask("PUT /encryption", { code });

  for (const env of [{ GURI_KEY: key }, { GURI_KEY: key, GURI_CODE: "" }, { GURI_KEY: key, GURI_CODE: "0000" }, { GURI_CODE: code }, { GURI_CODE: code, GURI_KEY: newKey().toString("base64") }]) expect(await open(env)).toMatchObject({ ok: true });
  // With a GURI_KEY that is not its own, encrypting again would close it.
  await login();
  await emilia.ask("DELETE /encryption", { password: PASSWORD });
  expect((await emilia.ask("POST /encryption", { password: PASSWORD })).copy).toBe(key);

  expect(await open({ GURI_CODE: code })).toMatchObject({ ok: true }); // in clear, with the code still there
  expect(await open({ GURI_KEY: "short" })).toMatchObject({ ok: true });
  await expect(emilia.ask("POST /encryption", { password: PASSWORD })).rejects.toThrow("not a whole key");
  expect(await open({ GURI_KEY: key })).toMatchObject({ ok: true });
  const { copy: other } = await emilia.ask("POST /encryption", { password: PASSWORD });
  await login();
  rmSync(join(dir, "chat.before.db"));
  await emilia.ask("PUT /encryption", { code: other });
});

test.each([["no key", {}], ["another key", { GURI_KEY: newKey().toString("base64") }], ["a code that opens nothing", { GURI_CODE: "0000" }]])("closed with %s, it says why and nothing of guri", async (_, env) => {
  const { ok, closed } = await open(env);
  expect([ok, closed]).toEqual([false, expect.stringContaining("Put the key in GURI_KEY")]);
  const page = await fetch(far);
  expect([page.status, page.headers.get("cache-control")]).toEqual([200, "no-store"]);
  expect(await page.text()).toContain(closed);
  expect(closed).not.toContain(dir);
  expect(printed).toStartWith("guri: ");
  await expect(client(far).ask("POST /sessions", { name: "emilia", password: PASSWORD })).rejects.toMatchObject({ status: 503, message: closed });
  await expect(openUi("tui", createData(), far)).rejects.toThrow(closed);
});

test("without a port it ends, as in a terminal", async () => {
  await end();
  const { exitCode, stderr } = Bun.spawnSync([process.execPath, "--preload", NO_KEYCHAIN, join(ROOT, "src", "main.js"), "run-gateway", "--dir", dir], { stdin: "ignore", env: { ...process.env, GURI_LISTEN: "" } });
  expect([exitCode, stderr.toString().includes("GURI_CODE")]).toEqual([1, true]);
});
