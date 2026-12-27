/**
 * Keeps a copy of the home of each computer of an agent in a bucket, one for each agent, channel and person, and brings it back to a new one.
 * The computer sends and gets the files by itself, with addresses for one object each and keys of that copy only: the key that opens the
 * records stays here. A copy is there when its record is, which is written last.
 */
import { createHmac, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PART = 16 * 2 ** 20;
const LIMIT = 5 * 2 ** 30;
const SECONDS = 590;
const REQUEST_MS = 15_000; // Bun's client has no limit of time
const ADDRESS_S = 3_600;
const MACHINE = await Bun.file(new URL("machine.js", import.meta.url)).text();
const newKey = () => randomBytes(32).toString("base64");
const KEPT = 3; // the last copies of each computer
const DAYS = 7; // and the last one of each of the last days that have copies
const COPY_AFTER_S = 60;
const COPY_AFTER_MOST_S = 600; // the pass of pass/keep ends after 15 minutes
const NEW = "guri-files: this computer is new";
const GUARD = ["/bin/bash", "-c", `[ -e "$HOME/.guri-files/ready" ] || { echo "${NEW}"; exit 97; }; exec "$@"`, "files"];
/** Of each computer: its copies and returns go one after another, `waits` if a copy will be made, and `said` is the last thing that its person was told. */
const computers = new Map();

const keyFile = (dir) => join(dir, "files.key");
/** The key that opens the copies, made the first time. */
export function masterOf(dir) {
  if (!existsSync(keyFile(dir))) writeFileSync(keyFile(dir), `${newKey()}\n`, { mode: 0o600, flag: "wx" });
  return Buffer.from(readFileSync(keyFile(dir), "utf8").trim(), "base64");
}

/** Whether config.json says one. Without it nothing of the computers is copied. */
export const hasBucket = ({ settings }) => Boolean(settings?.endpoint && settings.bucket && settings.access_key_id);

/** The bucket as the settings say it, with the key that opens the records, and `soon`, which gives up on a request: Bun's client has no limit of time. */
export function bucketOf({ settings, key, dir, wait = REQUEST_MS }) {
  const { endpoint, bucket, access_key_id: accessKeyId, region } = settings;
  const s3 = new Bun.S3Client({ endpoint, bucket, accessKeyId, secretAccessKey: key, region });
  const soon = (promise) => Promise.race([promise, new Promise((_, fail) => setTimeout(() => fail(new Error("the bucket does not answer")), wait).unref())]);
  return { s3, soon, master: masterOf(dir) };
}

/** What is under a folder of the bucket, in the order of the names. */
export async function listed({ s3, soon }, prefix) {
  const found = [];
  for (let startAfter; ;) {
    const { contents = [], isTruncated } = await soon(s3.list({ prefix, startAfter }));
    found.push(...contents);
    if (!isTruncated) return found;
    startAfter = found.at(-1).key;
  }
}

/** Runs machine.js in the computer and reads its answer. */
export async function inMachine(run, what, values) {
  const { code, output, errors = "" } = await run({ command: ["node", "-e", MACHINE], input: JSON.stringify({ what, ...values }), seconds: SECONDS });
  let answer;
  try { answer = JSON.parse(output); } catch { throw new Error(`the program of the copy ended with code ${code}: ${errors.slice(-200)}`); }
  if (answer.error) throw new Error(answer.error);
  return answer;
}

/**
 * @param {{ settings: { endpoint: string, bucket: string, access_key_id: string, region?: string, pause?: boolean }, key: string, dir: string,
 *   part?: number, limit?: number, wait?: number, skel?: string, run: (program: { command: string[], input: string, seconds: number }) => Promise<{ code?: number, output: string, errors?: string }> }} options `run` runs a program in the computer
 */
export function filesOf({ settings, key, dir, run, part = PART, limit = LIMIT, wait = REQUEST_MS, skel = "/etc/skel" }) {
  const { pause = true } = settings;
  const { s3, soon, master } = bucketOf({ settings, key, dir, wait });
  const folderOf = ({ bot, channel, starter, person }) => createHmac("sha256", master).update(`${bot}/${channel}/${starter ?? person}`).digest("hex").slice(0, 32);

  const cipher = () => crypto.subtle.importKey("raw", master, "AES-GCM", false, ["encrypt", "decrypt"]);
  async function write(name, value) {
    const iv = randomBytes(12);
    const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: Buffer.from(name) }, await cipher(), Buffer.from(JSON.stringify(value)));
    await soon(s3.write(name, Buffer.concat([iv, Buffer.from(sealed)])));
  }
  async function read(name) {
    const bytes = await soon(s3.file(name).bytes());
    try {
      return JSON.parse(Buffer.from(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: Buffer.from(name) }, await cipher(), bytes.slice(12))));
    } catch { throw new Error(`the copy does not open: ${keyFile(dir)} is another key, or somebody changed the copy`); }
  }

  /** With another key there would be no copies to see, and a computer would start empty as if there were none. */
  async function check() {
    const there = await soon(s3.file("key").exists());
    if (there) return void await read("key");
    if ((await soon(s3.list({ maxKeys: 1 }))).contents?.length) throw new Error("the bucket has things, but not the one that says which key opens them");
    await write("key", { guri: 1 });
  }

  const recordsOf = async (who) => (await listed({ s3, soon }, `${folderOf(who)}/records/`)).map(({ key }) => key);

  /** Deletes the copies that are neither of the last ones nor the last of a day. A record goes before what it names, so none is left without its files. */
  async function forget(who, made) {
    const records = await recordsOf(who);
    const idOf = (name) => name.split("/").at(-1);
    const ofDay = [...new Map(records.map((name) => [idOf(name).slice(0, 10), name])).values()].slice(-DAYS);
    const kept = new Set([...records.slice(-KEPT), ...ofDay, made]);
    const old = records.filter((name) => !kept.has(name));
    if (!old.length) return;
    const needed = new Set();
    for (const name of kept) {
      const { index, packs } = await read(name);
      for (const one of [index, ...Object.values(packs)]) needed.add(one.name);
    }
    for (const name of old) await soon(s3.delete(name));
    const folder = folderOf(who);
    const recent = idAt(Date.now() - 3_600_000); // what is newer can be of a copy that another gateway is still sending
    for (const kind of ["index", "packs"]) {
      for (const { key } of await listed({ s3, soon }, `${folder}/${kind}/`)) {
        const id = key.split("/")[2];
        if (id < recent && !needed.has(`${folder}/${kind}/${id}`)) await soon(s3.delete(key));
      }
    }
  }

  const machine = (what, values) => inMachine(run, what, values);

  const partsOf = (pack, count, method) => Array.from({ length: count }, (_, n) => s3.presign(`${pack.name}/${n}`, { method, expiresIn: ADDRESS_S }));

  /** @returns {Promise<object | undefined>} the record of the copy, or nothing if nothing changed */
  async function copy(who) {
    await check();
    const last = (await recordsOf(who)).at(-1);
    const before = last ? await read(last) : undefined;
    // It sorts after the last one even if the clock that made that one was ahead of this one.
    const then = last ? Date.parse(last.split("/").at(-1).slice(0, 24).replace(/-(\d\d)-(\d\d)-(\d+)Z/, ":$1:$2.$3Z")) : 0;
    const id = `${idAt(Math.max(Date.now(), then + 1))}-${randomBytes(4).toString("hex")}`;
    const pack = { name: `${folderOf(who)}/packs/${id}`, key: newKey() };
    const index = `${folderOf(who)}/index/${id}`;
    const done = await machine("copy", {
      id, last: before?.id ?? "", key: pack.key, part, limit, pause, put: partsOf(pack, 2 * Math.ceil(limit / part), "PUT"), indexPut: s3.presign(index, { method: "PUT", expiresIn: ADDRESS_S }),
    });
    if (done.same) return;

    for (const [name, { size, md5 }] of [...done.parts.map((one, n) => [`${pack.name}/${n}`, one]), [index, done.index]]) {
      const there = await soon(s3.stat(name));
      if (there.size !== size || there.etag.replaceAll('"', "") !== md5) throw new Error("a part of the copy did not arrive whole");
    }
    const packs = Object.fromEntries(done.packs.map((one) => [one, one === id ? { ...pack, parts: done.parts.length } : before?.packs[one]]));
    if (Object.values(packs).includes(undefined)) throw new Error("the computer names a copy that is not there");
    const record = { id, part, index: { name: index, key: pack.key }, packs };
    await write(`${folderOf(who)}/records/${id}`, record);
    await forget(who, `${folderOf(who)}/records/${id}`).catch(() => {}); // the copy is made; the next one tries again
    return record;
  }

  /** Brings the last copy to a computer that does not have it yet. */
  async function back(who) {
    await check();
    const last = (await recordsOf(who)).at(-1);
    if (!last) return machine("back", {});
    const { id, part, index, packs } = await read(last);
    return machine("back", {
      skel, record: {
        id, part, index: { key: index.key, url: s3.presign(index.name, { method: "GET", expiresIn: ADDRESS_S }) },
        packs: Object.fromEntries(Object.entries(packs).map(([one, pack]) => [one, { key: pack.key, urls: partsOf(pack, pack.parts, "GET") }])),
      },
    });
  }

  return { check, copy, back };
}

const idAt = (time) => new Date(time).toISOString().replace(/[:.]/g, "-");

function computerOf({ dir, bot, channel, starter, person }) {
  const name = `${dir} ${bot}/${channel}/${starter ?? person}`;
  if (!computers.has(name)) computers.set(name, { last: Promise.resolve(), waits: false });
  return computers.get(name);
}

/** Copies or brings back the files of a computer, and says in one line to its person if it cannot, once while it is the same. */
function work(computer, who, what, pass, failed = `the files of the computer of ${who.bot} were not ${what === "copy" ? "copied" : "brought back"}`) {
  const job = async () => {
    const run = (program) => who.call("program/run", program, pass);
    await filesOf({ settings: who.settings, key: who.key, dir: who.dir, run })[what](who);
    if (what === "copy") computer.said = undefined;
    return true;
  };
  computer.last = computer.last.then(job).catch(async (error) => {
    const text = `Files: ${failed}: ${error.message.replace(/https?:\/\/\S+/g, "…").slice(0, 150)}`;
    if (text !== computer.said) await who.call("plugin/notice", { text, mine: true }, pass).catch(() => {});
    computer.said = text;
    return false;
  });
  return computer.last;
}

/** One copy, a while after the first command since the one before. */
async function copyLater(computer, who) {
  if (computer.waits) return;
  computer.waits = true;
  try {
    const { text: pass } = await who.call("pass/keep");
    setTimeout(() => {
      computer.waits = false;
      work(computer, who, "copy", pass);
    }, Math.min(who.settings.seconds ?? COPY_AFTER_S, COPY_AFTER_MOST_S) * 1_000).unref();
  } catch {
    computer.waits = false; // the next command tries again
  }
}

/** agent/closing: a last copy before a computer stops, of what was written since the one before. */
export async function closing({ last }, who) {
  if (!hasBucket(who) || !who.host || who.host === "here") return {};
  const computer = computerOf(who);
  const failed = last ? `the computer of ${who.bot} stops without a copy of its last files` : `the computer of ${who.bot} stays on to try again, because its files could not be copied`;
  const copied = await work(computer, who, "back", undefined, failed) && await work(computer, who, "copy", undefined, failed);
  return copied ? { done: true } : { failed: true };
}

/** program/turn: the whole turn of an agent in its computer, which has its files first, and is copied after. */
export async function turn(program, who) {
  const through = () => who.call("program/turn", program);
  if (!hasBucket(who) || !who.host || who.host === "here") return through();
  // A command of nothing brings the files back to a new computer. If the computer fails, the turn says it.
  await who.call("program/run", { command: ["true"], seconds: 60 }).catch(() => {});
  try {
    return await through();
  } finally {
    await copyLater(computerOf(who), who); // what the turn ran never went through program/run
  }
}

/** program/run: the programs of an agent run as always, after its computer has its files. */
export async function run(program, who) {
  const through = (one) => who.call("program/run", one);
  // The computer of the gateway is the one of its owner, and is never copied nor written. A program with a home of its own has a secret.
  if (!hasBucket(who) || !who.host || who.host === "here" || program.home || program.command[2] === MACHINE) return through(program); // the last is a copy of its own
  const computer = computerOf(who);
  const guarded = { ...program, command: [...GUARD, ...program.command] };
  let ran;
  let coming = true;
  try {
    ran = await through(guarded);
    if (ran.code === 97 && ran.output?.startsWith(NEW)) {
      if (!await work(computer, who, "back")) {
        coming = false; // nothing is copied until its files are back
        return through(program);
      }
      ran = await through(guarded);
    }
    return ran;
  } finally {
    if (coming) await copyLater(computer, who); // also after one that was cut: it can have written
  }
}

export { bucket } from "./bucket.js";
export { reset } from "./owners.js";
export { download, list, open, share, unshare } from "./shares.js";

/** GET /files/settings */
export function settings(_, who) {
  const where = hasBucket(who)
    ? { value: "In the bucket", help: "What agents share with you is opened with links of an hour, and the computer of each agent is copied there" }
    : { value: "In the data folder of the gateway", help: "What agents share with you works now, and only you can open it. A bucket of R2 or S3 adds a copy of the computer of each agent, and links of an hour: the README of the plugin says how" };
  if (hasBucket(who)) masterOf(who.dir);
  return { title: "Files", options: [
    { name: "where", type: "text", title: "Shared files", ...where },
    ...(hasBucket(who) ? [{ name: "key", type: "text", title: "The key of the copies", value: keyFile(who.dir), help: "The copies of the computers open only with this file. Keep another copy of it apart: without it they do not open, and nobody can make it again" }] : []),
  ] };
}
