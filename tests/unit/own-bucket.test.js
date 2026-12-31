/** The bucket in the computer of the gateway, with the program of tests/garage-program.js, and the copies of the computers that go to it through the gateway. */
import { afterAll, afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { at, openBoat, turnOn } from "../boat.js";
import { newFolder } from "../folders.js";
import { ROOT, close, newPort, openGuri, until } from "../setup.js";

const { waiting } = await import("../../plugins/files/files.js"); // only after guri, which says where its own package is

const usual = { ...waiting };
waiting.after = 100;
afterAll(() => Object.assign(waiting, usual));
setDefaultTimeout(20_000); // each one starts computers and programs
let boat;
let guri;
let port;
let program;
let services;
beforeEach(() => {
  boat = openBoat();
  boat.program("node", `#!/bin/sh\nBUN_RUNTIME_TRANSPILER_CACHE_PATH=0 exec ${process.execPath} "$@"\n`);
  while (newPort() + 1 !== (port = newPort())); // it takes two together
  port--;
  program = join(newFolder(), "garage");
  writeFileSync(program, `#!/bin/sh\nexec "${process.execPath}" "${join(import.meta.dir, "..", "garage-program.js")}" "$@"\n`);
  chmodSync(program, 0o755);
});
afterEach(async () => {
  services.abort();
  const pid = existsSync(join(guri.dir, "own-bucket", "pid")) ? pidOf() : undefined;
  close(guri);
  boat.close();
  if (pid) await until(() => !isAlive(pid), "the server ends", 10_000);
});

const kept = (...path) => join(guri.dir, "own-bucket", ...path);
const pidOf = () => Number(readFileSync(kept("pid"), "utf8").split(" ")[0]);
const isAlive = (pid) => { try { return process.kill(pid, 0); } catch { return false; } };
const who = () => ({ ...at(guri), host: "boat" });
const runs = (command) => guri.call("bash/run", { command }, who());
const find = () => guri.paths.get("bucket/find").run({}, who());
const stateOf = async () => (await guri.call("GET /own-bucket/settings", {}, { person: "emilia" })).options.map(({ value }) => value);
async function listed(prefix = "") {
  const { endpoint, bucket, access_key_id: accessKeyId, key, region } = await find();
  return (await new Bun.S3Client({ endpoint, bucket, accessKeyId, secretAccessKey: key, region }).list({ prefix })).contents?.map((one) => one.key) ?? [];
}
const records = async () => (await listed()).filter((name) => name.includes("/records/")).length;

/** As the gateway does it, and `services` ends it as closing the gateway. */
function openServer() {
  services = new AbortController();
  guri.call("service/own-bucket/open", {}, { signal: services.signal }).catch(() => {});
}

/** With its settings, and what the owner is told in `told`. */
function start(settings = {}) {
  guri = turnOn(boat);
  guri.config.plugins = { ...guri.config.plugins, files: { pause: false }, "own-bucket": { program, port, free_gb: 0, ...settings } };
  guri.saveConfig(guri.config);
  guri.readPaths();
  const told = [];
  guri.onNotice = (_, text) => told.push(text);
  openServer();
  return told;
}

/** Boat gives another disk. */
function loseDisk() {
  const { home } = boat.boxes[0];
  rmSync(home, { recursive: true });
  mkdirSync(join(home, "workspace"), { recursive: true });
}

test("the computer of an agent is copied and brought back through the gateway, also after the server stops and starts", async () => {
  start();
  expect(guri.paths.get("program/run").key).toBeUndefined(); // the key of another bucket is not asked for
  await runs("mkdir -p app && head -c 7000000 /dev/urandom > big && echo hello > app/note && echo S=1 > .env");
  const sum = await runs("cksum < big");
  await until(async () => await records() > 0);
  await until(() => !existsSync(join(boat.boxes[0].home, ".guri-files", "tmp")));
  const dir = guri.dir;
  const pid = pidOf();
  services.abort();
  close(guri);
  await until(() => !isAlive(pid), "the server ends", 10_000);

  guri = openGuri(dir);
  guri.keys["boat-api-key"] = "boat_test";
  const told = [];
  guri.onNotice = (_, text) => told.push(text);
  loseDisk();
  openServer();
  expect(await runs("cat app/note .env; cksum < big")).toBe(`hello\nS=1\n${sum}`);
  expect(boat.commands.map(({ stdin = "" }) => stdin.length).every((length) => length < 5_000_000)).toBe(true);
  expect(told).toEqual([]);
});

test("its folder, its keys and its settings are only for the user of the computer, and only an https address is offered", async () => {
  start({ url: "http://example.com" });
  await until(async () => (await stateOf())[0] === "On", "it starts", 15_000);
  expect(await stateOf()).toEqual(["On", kept(), "None"]);
  expect([statSync(kept()).mode & 0o777, ...["keys.json", "garage.toml"].map((name) => statSync(kept(name)).mode & 0o777)]).toEqual([0o700, 0o600, 0o600]);
  expect((await find()).url).toBeUndefined();
  guri.config.plugins["own-bucket"].url = "https://bucket.example.com/";
  expect((await find()).url).toBe("https://bucket.example.com");
});

test("while people cannot reach the bucket, what is shared is downloaded from the gateway", async () => {
  start();
  await runs("echo hi > page.txt");
  await guri.call("file/share", { path: "page.txt" }, who());
  const { rows: [row] } = await guri.call("GET /files/tree", {}, { person: "emilia" });
  expect(row.actions[0].path).toBe("GET /files/:id/file");
  expect(await listed("shared/")).toEqual([]);
});

test("nothing is copied to a disk that is almost full, and its person reads why", async () => {
  const told = start({ free_gb: 1e9 });
  await runs("echo hi > note");
  await until(() => told.length);
  expect(told[0]).toContain("the disk of the bucket is almost full");
  expect(await records()).toBe(0);
});

test("a server that falls starts again with what it had, and why one does not start is said once", async () => {
  const told = start();
  await until(async () => (await stateOf())[0] === "On", "it starts", 15_000);
  const first = pidOf();
  writeFileSync(kept("fail"), "the disk is broken");
  process.kill(first, "SIGTERM");
  await until(() => told.length > 1, "why it does not start", 10_000);
  expect(told[1]).toContain("it did not start: the disk is broken");
  renameSync(kept("fail"), kept("before"));
  await until(async () => (await stateOf())[0] === "On", "it starts", 15_000);
  expect(pidOf()).not.toBe(first);
  expect(told).toHaveLength(2);
  expect(readFileSync(kept("garage.log"), "utf8")).toBe("");
});

test("a new computer gets its files before its first command, also while a server that fell starts again", async () => {
  const told = start();
  await runs("echo hello > note");
  await until(async () => await records() > 0);
  await until(() => !existsSync(join(boat.boxes[0].home, ".guri-files", "tmp")));
  loseDisk();
  process.kill(pidOf(), "SIGTERM");
  await until(async () => (await stateOf())[0] === "Off", "it falls", 10_000);
  expect(await runs("cat note")).toBe("hello");
  expect(told).toEqual([expect.stringContaining("The bucket of your own is off")]);
});

test("a server that answers and dies again and again is told once", async () => {
  const told = start();
  mkdirSync(kept(), { recursive: true });
  writeFileSync(kept("fall"), "");
  const seen = new Set();
  await until(() => existsSync(kept("pid")) && seen.add(pidOf()).size > 2, "it starts three times", 15_000);
  expect(told).toEqual([expect.stringContaining("it stopped: ERROR garage: it broke")]);
});

test("keys that could not be written whole are not left there, and it starts once they can", async () => {
  const told = start();
  mkdirSync(kept("keys.json.new"), { recursive: true }); // nothing can be written there
  await until(() => told.length, "it is told", 10_000);
  expect(existsSync(kept("keys.json"))).toBe(false);
  renameSync(kept("keys.json.new"), kept("before"));
  await until(async () => (await stateOf())[0] === "On", "it starts", 15_000);
  expect(statSync(kept("keys.json")).mode & 0o777).toBe(0o600);
});

test("the commands run when the bucket cannot be asked for, and the person reads it", async () => {
  const told = start();
  await until(async () => (await stateOf())[0] === "On", "it starts", 15_000);
  writeFileSync(kept("keys.json"), "not json");
  expect(await runs("echo hi")).toBe("hi");
  expect(told.join()).toContain("were not brought back");
});

test("without the program the owner is told how to go on, and the commands run all the same", async () => {
  const told = start({ program: "no-such-garage" });
  expect(await runs("echo hi")).toBe("hi");
  expect(told.join()).toContain("no-such-garage is not installed where the gateway runs");
  expect((await stateOf())[0]).toBe("Off");
});

test("the server ends when the gateway is killed, and gets nothing of its environment", async () => {
  start();
  services.abort();
  close(guri);
  const gateway = Bun.spawn([process.execPath, join(ROOT, "src", "main.js"), "run-gateway", "--dir", guri.dir], { stdin: "ignore", stdout: "ignore", stderr: "ignore", env: { ...process.env, GURI_LISTEN: `127.0.0.1:${newPort()}`, KEY_FOR_TESTS: "x" } });
  try {
    await until(() => existsSync(kept("pid")) && isAlive(pidOf()), "the server is on", 10_000);
    expect(readFileSync(kept("pid"), "utf8")).not.toContain("KEY_FOR_TESTS");
  } finally { gateway.kill("SIGKILL"); }
  await until(() => !isAlive(pidOf()), "the server ends", 10_000);
});

test("starting from zero leaves in the copy what the bucket had, and it does not start again", async () => {
  start();
  await runs("echo hi > note");
  await until(async () => await records() > 0);
  const pid = pidOf();
  const copy = newFolder();
  await guri.call("own-bucket/reset", { copy }, { person: "emilia" });
  expect(isAlive(pid)).toBe(false);
  expect([existsSync(kept()), existsSync(join(copy, "own-bucket", "keys.json"))]).toEqual([false, true]);
});
