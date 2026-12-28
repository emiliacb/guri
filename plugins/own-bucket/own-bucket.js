/**
 * A bucket in the computer of the gateway, for the plugins that ask bucket/find for one. Garage has it: a program apart, that who installs guri
 * installs too. It is on while the gateway is, and answers only on 127.0.0.1. What it keeps and its keys are in the folder `own-bucket` of the data.
 */
import { randomBytes } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, statfsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeWhole } from "guri";

const FOLDER = "own-bucket";
const BUCKET = "guri";
const REGION = "garage";
/** What "plugins.own-bucket" can change in config.json. */
const SETTINGS = { program: "garage", port: 3900, free_gb: 5 };
const START_MS = 30_000;
const FIRST_MS = 10_000; // what who asks for the bucket waits while it starts
const FREE_MS = 25_000; // what the one of a gateway that has just closed can take to leave its ports: more than STOP_S
const STOP_S = 15;
const STEADY_MS = 60_000;
const LONGEST_WAIT_MS = 60_000;
const POLL_MS = 100;

/** It ends the server when the gateway does, however that ends: its input is then closed. The gateway could not, if it was killed. */
const GUARD = `exec 3<&0
"$@" 3<&- < /dev/null & server=$!
exec 2> /dev/null
{ read _ <&3; kill -TERM $server; sleep ${STOP_S}; kill -KILL $server; } & guard=$!
wait $server; code=$?
kill $guard; exit $code`; // without that kill it would end, later, whatever has the number of the server then

/**
 * What this process knows of each server, by the folder of the data. `first` ends when the start that is going on went well or wrong, the first one or the one after a fall, `why` is why it is off,
 * `port` the one that it opened with, `stop` ends it, `since` when it answers, `opened` that service/own-bucket/open has it, and `over` that it does not start again.
 * @type {Map<string, { first: Promise<void>, tried: () => void, on?: boolean, port?: number, why?: string, told?: string, since?: number, opened?: boolean, over?: boolean, stop?: () => Promise<any> }>}
 */
const servers = new Map();
function start() {
  const { promise: first, resolve: tried } = Promise.withResolvers();
  return { first, tried };
}
function serverOf(dir) {
  if (!servers.has(dir)) {
    servers.set(dir, start());
  }
  return servers.get(dir);
}

const settingsOf = ({ settings }) => ({ ...SETTINGS, ...settings });
const folderOf = (dir) => join(dir, FOLDER);

/** The keys of the server, made the first time. */
function keysOf(dir) {
  const file = join(folderOf(dir), "keys.json");
  if (!existsSync(file)) {
    mkdirSync(folderOf(dir), { recursive: true, mode: 0o700 });
    const hex = (bytes) => randomBytes(bytes).toString("hex");
    writeWhole(file, JSON.stringify({ id: `GK${hex(16)}`, secret: hex(32), rpc: hex(32) }), 0o600);
  }
  return JSON.parse(readFileSync(file, "utf8"));
}

/** Without an address of the outside, only the gateway reaches it. Shared files are not encrypted, so it has to be https. */
const urlOf = ({ url }) => /^https:\/\/./.test(url ?? "") ? url.replace(/\/+$/, "") : undefined;
const endpointOf = (who) => `http://127.0.0.1:${serverOf(who.dir).port ?? settingsOf(who).port}`;

/** `Bucket` in src/guri.js. It answers also while the server is off: who asks has to see that it fails, and not that there is none. */
export async function find(_, who) {
  const server = serverOf(who.dir);
  await Promise.race([server.first, Bun.sleep(FIRST_MS)]);
  server.tried();
  const { id, secret } = keysOf(who.dir);
  const { bavail, bsize } = statfsSync(folderOf(who.dir));
  return { endpoint: endpointOf(who), bucket: BUCKET, access_key_id: id, key: secret, region: REGION, url: urlOf(settingsOf(who)), full: bavail * bsize < settingsOf(who).free_gb * 2 ** 30 };
}

function writeConfig(dir, port) {
  const text = JSON.stringify; // a string of TOML is written the same
  const file = join(folderOf(dir), "garage.toml");
  writeFileSync(file, `metadata_dir = ${text(join(folderOf(dir), "meta"))}
data_dir = ${text(join(folderOf(dir), "data"))}
db_engine = "sqlite"
metadata_fsync = true
data_fsync = true
replication_factor = 1
rpc_bind_addr = "127.0.0.1:${port + 1}"
rpc_public_addr = "127.0.0.1:${port + 1}"

[s3_api]
s3_region = "${REGION}"
api_bind_addr = "127.0.0.1:${port}"
`, { mode: 0o600 });
  return file;
}

function isFree(port) {
  try {
    Bun.listen({ hostname: "127.0.0.1", port, socket: { data() {} } }).stop(true);
    return true;
  } catch { return false; }
}

/** Waits until something is true, and says whether it was before the time ended. */
async function wait(ms, isDone) {
  for (const end = Date.now() + ms; !await isDone(); await Bun.sleep(POLL_MS)) if (Date.now() > end) return false;
  return true;
}

/** Has the server on until it ends. @returns {Promise<string>} why it ended */
async function serve(server, who) {
  const { dir, signal } = who;
  const { program, port } = settingsOf(who);
  server.port = port;
  const isOver = () => signal.aborted || server.over;
  if (!Number.isInteger(port) || port < 1 || port > 65_534) return "its port has to be a number under 65535";
  const path = Bun.which(program);
  if (!path) return `${program} is not installed where the gateway runs. The README of the plugin says how to do it`;
  const { id, secret, rpc } = keysOf(dir);
  if (!await wait(FREE_MS, () => isOver() || (isFree(port) && isFree(port + 1)))) return `another program has the port ${port} or ${port + 1}. Write another one in "port"`;
  if (isOver()) return "";

  const log = join(folderOf(dir), "garage.log");
  const { PATH, HOME, TMPDIR } = process.env; // and nothing else: the keys of the gateway can be there
  const output = openSync(log, "w");
  const child = Bun.spawn(["/bin/sh", "-c", GUARD, "sh", path, "server", "--single-node", "--default-bucket"], {
    stdin: "pipe", stdout: output, stderr: output, detached: true,
    env: {
      PATH, HOME, TMPDIR, RUST_LOG: "garage=warn", GARAGE_CONFIG_FILE: writeConfig(dir, port), GARAGE_RPC_SECRET: rpc,
      GARAGE_DEFAULT_ACCESS_KEY: id, GARAGE_DEFAULT_SECRET_KEY: secret, GARAGE_DEFAULT_BUCKET: BUCKET,
    },
  });
  closeSync(output);
  server.stop = async () => {
    child.stdin.end();
    await child.exited;
  };
  signal.addEventListener("abort", server.stop, { once: true });
  if (isOver()) await server.stop();
  const s3 = new Bun.S3Client({ endpoint: endpointOf(who), bucket: BUCKET, accessKeyId: id, secretAccessKey: secret, region: REGION });
  const answers = () => Promise.race([s3.list({ maxKeys: 1 }).then(() => true, () => false), Bun.sleep(1_000).then(() => false)]);
  let ready = false;
  if (!await wait(START_MS, async () => child.exitCode !== null || (ready = await answers()))) await server.stop();
  if (ready) {
    Object.assign(server, { on: true, why: undefined, since: Date.now() });
    server.tried();
  }
  await child.exited;
  signal.removeEventListener("abort", server.stop);
  Object.assign(server, { on: false, stop: undefined });
  const said = readFileSync(log, "utf8").trim().split("\n").at(-1).replace(/\x1b\[[0-9;]*m/g, "").replace(/^\d{4}-\S+\s+/, "").slice(0, 200); // without its time, or the same reason would be told again
  return `${ready ? "it stopped" : "it did not start"}${said ? `: ${said}` : ""}`;
}

/** service/own-bucket/open. A server that ends starts again, later each time, and the owner is told why once, until it has been on for a while. */
export async function open(_, who) {
  const { dir, signal, call } = who;
  if (servers.get(dir)?.opened) servers.delete(dir);
  const server = serverOf(dir);
  server.opened = true;
  for (let tries = 0; !signal.aborted && !server.over; tries++) {
    server.since = undefined;
    const why = await serve(server, who).catch((error) => error.message);
    if (signal.aborted || server.over) return {};
    server.why = why;
    if (server.since) Object.assign(server, start()); // who asks now waits for the next start, or a new computer would begin without its files
    else server.tried();
    if (Date.now() - server.since > STEADY_MS) {
      server.told = undefined;
      tries = 0;
    }
    if (server.told !== why) await call("plugin/notice", { text: `The bucket of your own is off, and it is tried again: ${why}` }).catch(() => {});
    server.told = why;
    const next = Date.now() + Math.min(1_000 * 2 ** tries, LONGEST_WAIT_MS);
    await wait(LONGEST_WAIT_MS, () => signal.aborted || server.over || Date.now() >= next);
  }
  return {};
}

/** GET /own-bucket/settings */
export function settings(_, who) {
  const { on, why } = serverOf(who.dir);
  const { url: written } = settingsOf(who);
  const url = urlOf(settingsOf(who));
  return { title: "Bucket of your own", options: [
    { name: "state", type: "text", title: "Garage", value: on ? "On" : "Off", help: on ? `It answers on ${endpointOf(who)}, only in the computer of the gateway` : why ?? "It is starting" },
    { name: "folder", type: "text", title: "Where it is", value: folderOf(who.dir), help: "It is on the same disk as the gateway: if that disk is lost, so is all that is in the bucket" },
    {
      name: "url", type: "text", title: "Address for the computers of the agents", value: url ?? "None",
      help: url ? "They send and get their files there by themselves"
        : written ? `${written} is not used, because it has to begin with https://`
          : "All goes through the gateway, which is slower and only for small copies. With an https address that leads to the bucket, in url of config.json, they do it by themselves",
    },
  ] };
}

/** own-bucket/reset */
export async function reset({ copy }, { dir }) {
  const server = serverOf(dir);
  server.over = true;
  await server.stop?.();
  if (existsSync(folderOf(dir))) renameSync(folderOf(dir), join(copy, FOLDER));
  return {};
}
