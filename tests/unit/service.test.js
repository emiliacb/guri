/** `guri join` in Linux leaves a service in its place. The real program, with the systemd of tests/systemd.js, so nothing of this touches the one of who runs them. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { dirname, join } from "node:path";
import { newFolder } from "../folders.js";
import { close, createGateway, until } from "../setup.js";
import { openSystemd } from "../systemd.js";

const ROOT = join(import.meta.dir, "..", "..");
const systemds = [];
let guri;
let bun;
beforeAll(() => {
  guri = createGateway();
  bun = join(newFolder(), "a b%c$d", "bun"); // what a unit would read in another way
  mkdirSync(dirname(bun));
  copyFileSync(process.execPath, bun);
});
afterAll(() => {
  for (const one of systemds) one.kill();
  guri.close();
  close(guri);
});

function systemd(fails) {
  const one = openSystemd(fails);
  systemds.push(one);
  return one;
}

const places = async () => (await guri.call("host/computer/status")).places.map(({ id, away }) => ({ id, away }));
const disconnectAll = async () => { for (const { id } of await places()) await guri.call("DELETE /computers/:computer", { computer: id }, { person: "emilia" }); };

/** Runs `guri join` as a terminal does. `said` is all that it wrote. */
function run({ folder }, data, { code = "", env = {} } = {}) {
  const program = Bun.spawn([bun, join(ROOT, "src", "main.js"), "join", guri.url, "--dir", data], {
    env: { ...process.env, PATH: folder, BUN_OPTIONS: `--preload ${join(ROOT, "tests", "can-join.js")}`, ...env }, stdin: new Blob([`${code}\n`]), stdout: "pipe", stderr: "pipe",
  });
  const one = { program, said: "" };
  one.ended = Promise.all([program.stdout, program.stderr].map(async (from) => { for await (const text of from.pipeThrough(new TextDecoderStream())) one.said += text; })).then(() => program.exited);
  return one;
}
const code = async () => (await guri.call("POST /computers/codes", {}, { person: "emilia" })).code;
const unitsIn = (data) => readdirSync(join(data, "computer"), { recursive: true }).filter((name) => name.endsWith(".service"));

const on = test.skipIf(process.platform !== "linux"); // the others have no systemd

on("the terminal ends and the service goes on, until the computer is disconnected", async () => {
  const system = systemd();
  const data = join(newFolder(), "x \"y%z$w");
  const first = run(system, data, { code: await code() });
  expect(await first.ended).toBe(0);
  expect(first.said).toContain("You can close this: it goes on by itself, also after a restart.");
  expect(first.said).not.toContain("while this is open");
  expect(system.asked()).toContain(`loginctl --no-ask-password enable-linger ${userInfo().username}\n`);
  expect(system.isOn()).toBe(true);
  expect(await places()).toEqual([{ id: expect.any(String), away: false }]);

  const path = system.unit();
  expect(first.said).toContain(`systemctl --user disable --now ${path.split("/").at(-1)}`);
  const unit = readFileSync(path, "utf8");
  const { token } = JSON.parse(readFileSync(join(dirname(path), "token.json"), "utf8"));
  expect(unit).not.toContain(token);
  const verify = Bun.which("systemd-analyze");
  if (verify) {
    const { exitCode, stderr } = Bun.spawnSync([verify, "verify", path]);
    expect([exitCode, stderr.toString().split("\n").filter((line) => line.includes(path.split("/").at(-1)))]).toEqual([0, []]);
  }

  const again = run(system, data); // with no code: it is the same computer
  expect(await again.ended).toBe(0);
  expect(await places()).toHaveLength(1);

  await disconnectAll();
  await until(() => !system.isOn(), "the service ended");
  expect([system.unit(), unitsIn(data), existsSync(join(dirname(path), "token.json"))]).toEqual(["", [], false]);
}, 60_000);

on("a computer that was disconnected meanwhile says it, and leaves no service", async () => {
  const system = systemd();
  const data = newFolder();
  expect(await run(system, data, { code: await code() }).ended).toBe(0);
  system.kill();
  await disconnectAll();
  const [path, service] = [system.unit(), readFileSync(system.unit(), "utf8")];
  const again = run(system, data);
  expect(await again.ended).toBe(1);
  expect(again.said).toContain("run this with a new code");
  expect(again.said).not.toContain("goes on by itself");
  expect(system.asked().match(/systemctl --user restart/g)).toHaveLength(1); // only the one of before

  expect([system.unit(), existsSync(path)]).toEqual(["", false]);

  writeFileSync(path, service);
  Bun.spawnSync([join(system.folder, "systemctl"), "--user", "enable", path]);
  expect(await run(system, data, { env: { GURI_STAYS: "1" } }).ended).toBe(0); // a service that opens with no token does the same
  expect([system.unit(), existsSync(path)]).toEqual(["", false]);
}, 60_000);

on("a service that does not connect is not said to go on", async () => {
  const system = systemd();
  writeFileSync(join(system.folder, "no.js"), `if (process.env.GURI_STAYS) { const { LINUX } = await import(${JSON.stringify(join(ROOT, "plugins/machine/linux.js"))}); LINUX.lacks = () => "it has no permission"; }`);
  const preload = ["tests/can-join.js"].map((path) => join(ROOT, path)).concat(join(system.folder, "no.js")).map((path) => `--preload ${path}`).join(" ");
  const first = run(system, newFolder(), { code: await code(), env: { BUN_OPTIONS: preload } });
  expect(await first.ended).toBe(1);
  expect(first.said).toContain("This computer is not connected: this computer cannot be used: it has no permission. It tries again every 30 s");
  expect(first.said).not.toContain("goes on by itself");
  await disconnectAll();
}, 60_000);

on("where nobody may stay without being signed in, it says what an administrator runs", async () => {
  const system = systemd(["loginctl"]);
  const first = run(system, newFolder(), { code: await code() });
  expect(await first.ended).toBe(0);
  expect(first.said).toContain(`it goes on by itself while ${userInfo().username} is signed in. To go on without that, an administrator runs once: sudo loginctl enable-linger ${userInfo().username}.`);
  await disconnectAll();
  await until(() => !system.isOn(), "the service ended");
}, 60_000);

on("without the systemd of the person it stays in the terminal, and says so", async () => {
  const system = systemd(["systemctl"]);
  const data = newFolder();
  const first = run(system, data, { code: await code() });
  await until(() => first.said.includes("It ends when you close this"), "it says it", 30_000);
  expect(first.said).toContain("Connected. Agents can run commands in this computer while this is open.");
  expect([unitsIn(data), (await places()).map(({ away }) => away)]).toEqual([[], [false]]);

  const [saved] = readdirSync(join(data, "computer"), { recursive: true }).filter((name) => name.endsWith("token.json"));
  const { token } = JSON.parse(readFileSync(join(data, "computer", saved), "utf8"));
  const other = await fetch(`${guri.url}/computers/stream`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, open: "other", jobs: [], machines: [] }) }); // the gateway cuts the one of before
  await until(() => /trying again in 1 s[^]*\nConnected\. /.test(first.said), "it says that it came back");
  await other.body.cancel();
  first.program.kill();
  await first.ended;
  await until(async () => (await places())[0].away);
  await disconnectAll();
}, 60_000);

on("root leaves no service of what somebody else can change", async () => {
  const system = systemd();
  writeFileSync(join(system.folder, "root.js"), "process.getuid = () => 0;");
  const preload = [join(ROOT, "tests", "can-join.js"), join(system.folder, "root.js")].map((path) => `--preload ${path}`).join(" ");
  const data = newFolder();
  const first = run(system, data, { code: await code(), env: { BUN_OPTIONS: preload } });
  await until(() => first.said.includes("Run this again without sudo."), "it says it", 30_000);
  expect([unitsIn(data), system.unit(), system.asked()]).toEqual([[], "", ""]);
  first.program.kill();
  await first.ended;
  await until(async () => (await places())[0].away);
  await disconnectAll();
}, 60_000);
