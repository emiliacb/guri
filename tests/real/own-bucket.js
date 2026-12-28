/** What own-bucket.sh does once Garage is there. GARAGE and DOCKER are the programs. Each step says how long it took, and the first one that fails ends it. */
import { test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { at } from "../boat.js";
import { turnOn } from "../containers.js";
import { close, newPort, openGuri, until } from "../setup.js";

const { GARAGE: garage, DOCKER: docker } = process.env;
const LONG_MS = 300_000;
const ports = () => Bun.spawnSync(["ss", "-ltnH"]).stdout.toString().split("\n").map((line) => line.trim().split(/\s+/)[3] ?? "");
const inDocker = (...args) => Bun.spawnSync([docker, ...args]).stdout.toString().trim().split("\n").filter(Boolean);
const before = inDocker("ps", "-aq", "--filter", "label=guri");
const made = () => inDocker("ps", "-aq", "--filter", "label=guri").filter((id) => !before.includes(id));
const told = [];
let guri;
let services;

async function step(title, run) {
  const began = Date.now();
  const said = await run();
  console.log(`ok  ${title}${said ? `: ${said}` : ""} (${((Date.now() - began) / 1_000).toFixed(1)} s)`);
}
const check = (is, text) => { if (!is) throw new Error(`${text}${told.length ? `. The person was told: ${told.join(" | ")}` : ""}`); };

const who = () => ({ ...at(guri), host: "containers" });
const runs = (command) => guri.call("bash/run", { command }, who());
const find = () => guri.paths.get("bucket/find").run({}, who());
const stateOf = async () => (await guri.call("GET /own-bucket/settings", {}, { person: "emilia" })).options[0];
async function names(part) {
  const { endpoint, bucket, access_key_id: accessKeyId, key, region } = await find();
  const { contents = [] } = await new Bun.S3Client({ endpoint, bucket, accessKeyId, secretAccessKey: key, region }).list();
  return contents.map((one) => one.key).filter((name) => name.includes(part));
}
async function open() {
  guri.onNotice = (_, text) => told.push(text);
  services = new AbortController();
  guri.call("service/own-bucket/open", {}, { signal: services.signal }).catch(() => {});
  await until(async () => (await stateOf()).value === "On", async () => `Garage is on: ${(await stateOf()).help}`, 60_000);
}
async function stop(port) {
  services.abort();
  close(guri);
  await until(() => fetch(`http://127.0.0.1:${port}/`).then(() => false, () => true), "Garage ends", 30_000);
}
async function shared() {
  const { rows: [{ actions: [{ path, input }] }] } = await guri.call("GET /files", {}, { person: "emilia" });
  return (await guri.call(path, input, { person: "emilia" })).text();
}
const QUIET_MS = 5_000; // for the copy of the last command to end
const copied = () => until(async () => (await names("/records/")).length, "a copy is made", LONG_MS);

test("the bucket of the gateway, for real", async () => {
  let port;
  while (newPort() + 1 !== (port = newPort())); // it takes two together
  port--;
  guri = turnOn({ program: docker });
  const { dir } = guri;
  guri.config.plugins = { ...guri.config.plugins, files: { seconds: 1 }, "own-bucket": { program: garage, port, free_gb: 1 } };
  guri.saveConfig(guri.config);
  guri.readPaths();

  try {
    await step("Garage starts, with its bucket and its keys", open);
    await step("it answers only on 127.0.0.1", () => {
      const open = ports().filter((address) => [port, port + 1].some((one) => address.endsWith(`:${one}`)));
      check(open.length === 2 && open.every((address) => address.startsWith("127.0.0.1:")), `it answers on ${open.join(", ") || "nothing"}`);
      return open.join(", ");
    });
    await step("signed addresses put and get a file, as the computers do with an address", async () => {
    const { endpoint, bucket, access_key_id: accessKeyId, key, region } = await find();
    const s3 = new Bun.S3Client({ endpoint, bucket, accessKeyId, secretAccessKey: key, region });
    const put = await fetch(s3.presign("trial", { method: "PUT", expiresIn: 60 }), { method: "PUT", body: "hello" });
    check(put.ok, `the bucket said ${put.status}`);
    check(await (await fetch(s3.presign("trial", { method: "GET", expiresIn: 60 }))).text() === "hello", "it gives another thing");
    check((await fetch(`${endpoint}/${bucket}/trial`)).status === 403, "it gives a file with no signature");
    await s3.delete("trial"); // files takes no copies in a bucket that has things of others
  });
  let sum;
    await step("an agent writes 40 MB in its computer", async () => {
      sum = await runs("mkdir -p app && echo hello > app/note && head -c 40000000 /dev/urandom > big && cksum < big");
      check(/^\d+ 40000000$/.test(sum), sum);
    });
    await step("it shares a file, which its person downloads", async () => {
      await guri.call("file/share", { path: "app/note" }, who());
      check(await shared() === "hello\n", "the file is another one");
    });
    await step("its computer is copied to the bucket, through the gateway", async () => {
      await copied();
      return `${(await names("")).length} objects`;
    });
    await step("the gateway and Garage stop, and start again with all of it", async () => {
      await Bun.sleep(QUIET_MS);
      const all = await names("/records/");
      await stop(port);
      guri = openGuri(dir);
      await open();
      const now = await names("/records/");
      check(all.every((name) => now.includes(name)), "a copy is missing");
      check(await shared() === "hello\n", "the shared file is missing");
    });
    await step("its computer is deleted, and a new one has its files", async () => {
      inDocker("rm", "-f", ...made());
      const now = await runs("cat app/note; cksum < big");
      check(now === `hello\n${sum}`, `it has: ${now}`);
    });
    await step("Garage is killed, and starts again with all of it", async () => {
      await Bun.sleep(QUIET_MS);
      const all = await names("/records/");
      Bun.spawnSync(["pkill", "-KILL", "-f", `^${garage} server`]);
      await until(async () => (await stateOf()).value === "Off", "it is off", 10_000);
      await until(async () => (await stateOf()).value === "On", "it is on again", 60_000);
      const now = await names("");
      check(all.every((name) => now.includes(name)), "a copy is missing");
    });
    console.log(`All of it works. The person was told: ${told.join(" | ") || "nothing"}`);
  } catch (error) {
    console.error(`FAILED  ${error.message}`);
    const log = join(dir, "own-bucket", "garage.log");
    if (existsSync(log)) console.error(await Bun.file(log).text());
    throw error;
  } finally {
    services?.abort();
    await Bun.sleep(3_000); // for Garage to end by itself
    if (made().length) inDocker("rm", "-f", ...made());
  }
}, 1_800_000);
