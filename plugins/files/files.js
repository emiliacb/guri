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

const keyFile = (dir) => join(dir, "files.key");
/** The key that opens the copies, made the first time. */
export function masterOf(dir) {
  if (!existsSync(keyFile(dir))) writeFileSync(keyFile(dir), `${newKey()}\n`, { mode: 0o600, flag: "wx" });
  return Buffer.from(readFileSync(keyFile(dir), "utf8").trim(), "base64");
}

/**
 * @param {{ settings: { endpoint: string, bucket: string, access_key_id: string, region?: string, pause?: boolean }, key: string, dir: string,
 *   part?: number, limit?: number, wait?: number, skel?: string, run: (program: { command: string[], input: string, seconds: number }) => Promise<{ code?: number, output: string, errors?: string }> }} options `run` runs a program in the computer
 */
export function filesOf({ settings, key, dir, run, part = PART, limit = LIMIT, wait = REQUEST_MS, skel = "/etc/skel" }) {
  const { endpoint, bucket, access_key_id: accessKeyId, region, pause = true } = settings;
  const s3 = new Bun.S3Client({ endpoint, bucket, accessKeyId, secretAccessKey: key, region });
  const master = masterOf(dir);
  const soon = (promise) => Promise.race([promise, new Promise((_, fail) => setTimeout(() => fail(new Error("the bucket does not answer")), wait).unref())]);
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

  /** The name of the last record of a computer. */
  async function lastOf(who) {
    let last;
    for (let startAfter; ;) {
      const { contents = [], isTruncated } = await soon(s3.list({ prefix: `${folderOf(who)}/records/`, startAfter }));
      last = contents.at(-1)?.key ?? last;
      if (!isTruncated) return last;
      startAfter = last;
    }
  }

  async function machine(what, values) {
    const { code, output, errors = "" } = await run({ command: ["node", "-e", MACHINE], input: JSON.stringify({ what, ...values }), seconds: SECONDS });
    let answer;
    try { answer = JSON.parse(output); } catch { throw new Error(`the program of the copy ended with code ${code}: ${errors.slice(-200)}`); }
    if (answer.error) throw new Error(answer.error);
    return answer;
  }

  const partsOf = (pack, count, method) => Array.from({ length: count }, (_, n) => s3.presign(`${pack.name}/${n}`, { method, expiresIn: ADDRESS_S }));

  /** @returns {Promise<object | undefined>} the record of the copy, or nothing if nothing changed */
  async function copy(who) {
    await check();
    const last = await lastOf(who);
    const before = last ? await read(last) : undefined;
    const id = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomBytes(4).toString("hex")}`;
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
    const record = { id, at: Date.now(), part, index: { name: index, key: pack.key }, packs, left: done.left, unread: done.unread };
    await write(`${folderOf(who)}/records/${id}`, record);
    return record;
  }

  /** Brings the last copy to a computer that does not have it yet. */
  async function back(who) {
    await check();
    const last = await lastOf(who);
    if (!last) return machine("back", {});
    const { id, part, index, packs } = await read(last);
    return machine("back", {
      skel, record: {
        id, part, index: { key: index.key, url: s3.presign(index.name, { method: "GET", expiresIn: ADDRESS_S }) },
        packs: Object.fromEntries(Object.entries(packs).map(([one, pack]) => [one, { key: pack.key, urls: partsOf(pack, pack.parts, "GET") }])),
      },
    });
  }

  return { copy, back };
}

/** GET /files, in the settings of the owner. */
export function settings(_, { dir }) {
  masterOf(dir);
  return { title: "Files", options: [{ name: "key", type: "text", title: "The key of the copies", value: keyFile(dir), help: "The copies of the computers open only with this file. Keep another copy of it apart: without it they do not open, and nobody can make it again" }] };
}
