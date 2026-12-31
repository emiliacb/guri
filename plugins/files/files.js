/**
 * Keeps a copy of the home of each computer of an agent in a bucket, one for each agent, channel and person, and brings it back to a new one.
 * The computer sends and gets the files by itself, with addresses for one object each and keys of that copy only: the key that opens the
 * records stays here. If it cannot reach the bucket they go through the gateway, as through.js says. A copy is there when its record is, which is written last.
 */
import { createHmac, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { nodeOf } from "guri";
import { shownName } from "guri/ui";
import { LIMIT_THROUGH, MOST_CHARS, handCopy, takeCopy } from "./through.js";

const PART = 4 * 2 ** 20; // three copies at once have to fit in a computer with 512 MB
const LIMIT = 5 * 2 ** 30;
const SECONDS = 590;
const REQUEST_MS = 15_000; // Bun's client has no limit of time
const ADDRESS_S = 3_600;
const MACHINE = await Bun.file(new URL("machine.js", import.meta.url)).text();
const newKey = () => randomBytes(32).toString("base64");
const KEPT = 3; // the last copies of each computer
const DAYS = 7; // and the last one of each of the last days that have copies
/** What a command waits for the files of a new computer, and how soon a copy has to fail to be tried again. The tests wait less. */
export const waiting = { ms: 60_000, quick: 60_000 };
const NOT_BACK = 503; // the status of a command that did not run because of them
const COPY_AFTER_S = 60;
const TRIES = 3; // with a minute before each one, and the ten that the last one can take, they fit in the 15 minutes of pass/keep
export const FULL = "the disk of the bucket is almost full";
const NEW = "guri-files: this computer is new";
const GUARD = ["/bin/bash", "-c", `[ -e "$HOME/.guri-files/ready" ] || { echo "${NEW}"; exit 97; }; exec "$@"`, "files"];
/** Of each computer: its copies and returns go one after another, `waits` if a copy will be made, `said` is the last thing that its person was told, `failed` how many copies failed since one was made, and `problem` why the last of them did. */
const computers = new Map();

/** The name of a computer, as computerKey() of guri says it, which this cannot import: the tests open this file alone. */
const nameOf = ({ bot, channel, holder, starter, person, removed }) => [bot, channel, holder ?? starter ?? person, removed].filter(Boolean).join("/");

const keyFile = (dir) => join(dir, "files.key");
/** The key that opens the copies, made the first time. */
export function masterOf(dir) {
  if (!existsSync(keyFile(dir))) writeFileSync(keyFile(dir), `${newKey()}\n`, { mode: 0o600, flag: "wx" });
  return Buffer.from(readFileSync(keyFile(dir), "utf8").trim(), "base64");
}

const folderIn = (master, who) => createHmac("sha256", master).update(nameOf(who)).digest("hex").slice(0, 32);
/** A file that is there if the computer has copies, to know it while the bucket does not answer. */
const markOf = (dir, who) => join(dir, "files.copies", folderIn(masterOf(dir), who));
function mark(dir, who) {
  mkdirSync(join(dir, "files.copies"), { recursive: true, mode: 0o700 });
  writeFileSync(markOf(dir, who), "");
}

/**
 * The bucket of config.json, or the one that another plugin offers. Without any, nothing of the computers is copied.
 * @returns {Promise<{ settings: any, key: string, url: string, full?: boolean } | undefined>} `url` is the address where the others reach it, and is empty if only the gateway does
 */
export async function bucketFor({ settings, key, call }, pass) {
  if (settings?.endpoint && settings.bucket && settings.access_key_id) return { settings, key, url: settings.endpoint };
  const { endpoint, bucket, access_key_id, region, key: found, url = "", full } = await call("bucket/find", {}, pass);
  return endpoint ? { settings: { ...settings, endpoint, bucket, access_key_id, region }, key: found, url, full } : undefined;
}

/**
 * The bucket as the settings say it, with the key that opens the records, `far`, which signs the addresses for others, and `soon`, which gives up on a request:
 * Bun's client has no limit of time.
 */
export function bucketOf({ settings, key, dir, url = settings.endpoint, wait = REQUEST_MS }) {
  const { endpoint, bucket, access_key_id: accessKeyId, region } = settings;
  const clientOf = (endpoint) => new Bun.S3Client({ endpoint, bucket, accessKeyId, secretAccessKey: key, region });
  const soon = (promise) => Promise.race([promise, new Promise((_, fail) => setTimeout(() => fail(new Error("the bucket does not answer")), wait).unref())]);
  return { s3: clientOf(endpoint), far: url ? clientOf(url) : undefined, soon, master: masterOf(dir) };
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
  const { code, output, errors = "", stopped } = await run({ command: nodeOf(MACHINE), input: JSON.stringify({ what, ...values }), seconds: SECONDS, maxChars: MOST_CHARS });
  let answer;
  try { answer = JSON.parse(output); } catch { throw new Error(stopped ? "it took more than 10 minutes" : `the program of the copy ended with code ${code}: ${errors.slice(-200)}`); }
  if (answer.error) throw new Error(answer.error);
  return answer;
}

/**
 * @param {{ settings: { endpoint: string, bucket: string, access_key_id: string, region?: string, pause?: boolean }, key: string, dir: string, url?: string, full?: boolean,
 *   part?: number, limit?: number, wait?: number, skel?: string, run: (program: { command: string[], input: string, seconds: number }) => Promise<{ code?: number, output: string, errors?: string }> }} options `run` runs a program in the computer, which cannot reach a bucket with an empty `url`
 */
export function filesOf({ settings, key, dir, url, full, run, part = PART, limit = url === "" ? LIMIT_THROUGH : LIMIT, wait = REQUEST_MS, skel = "/etc/skel" }) {
  const { pause = true } = settings;
  const { s3, far, soon, master } = bucketOf({ settings, key, dir, url, wait });
  const folderOf = (who) => folderIn(master, who);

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

  const addressOf = (name, method) => far?.presign(name, { method, expiresIn: ADDRESS_S });
  const partsOf = (pack, count, method) => far && Array.from({ length: count }, (_, n) => addressOf(`${pack.name}/${n}`, method));

  /** Deletes what arrived of a copy that will not have a record, or a computer could fill the bucket with them. */
  async function discard(pack, index) {
    try {
      for (const { key } of await listed({ s3, soon }, `${pack.name}/`)) await soon(s3.delete(key));
      await soon(s3.delete(index));
    } catch {} // the bucket fails, and why the copy failed is what its person has to read
  }

  /** @returns {Promise<object | undefined>} the record of the copy, or nothing if nothing changed */
  async function copy(who) {
    await check();
    const last = (await recordsOf(who)).at(-1);
    if (last) mark(dir, who);
    const before = last ? await read(last) : undefined;
    // It sorts after the last one even if the clock that made that one was ahead of this one.
    const then = last ? Date.parse(last.split("/").at(-1).slice(0, 24).replace(/-(\d\d)-(\d\d)-(\d+)Z/, ":$1:$2.$3Z")) : 0;
    const id = `${idAt(Math.max(Date.now(), then + 1))}-${randomBytes(4).toString("hex")}`;
    const pack = { name: `${folderOf(who)}/packs/${id}`, key: newKey() };
    const index = `${folderOf(who)}/index/${id}`;
    const most = 2 * Math.ceil(limit / part);
    let packs;
    try {
      const done = await machine("copy", { id, last: before?.id ?? "", key: pack.key, part, limit, pause, full, put: full ? undefined : partsOf(pack, most, "PUT"), indexPut: full ? undefined : addressOf(index, "PUT") });
      if (done.same) {
        if (far && !full) await discard(pack, index); // it had the addresses, and what it says is not believed
        return;
      }
      if (full) throw new Error(FULL);
      if (!far) await takeCopy({ machine, write: (name, bytes) => soon(s3.write(name, bytes)), done, pack, index, part, most });

      for (const [name, { size, md5 }] of [...done.parts.map((one, n) => [`${pack.name}/${n}`, one]), [index, done.index]]) {
        const there = await soon(s3.stat(name));
        if (there.size !== size || there.etag.replaceAll('"', "") !== md5) throw new Error("a part of the copy did not arrive whole");
      }
      packs = Object.fromEntries(done.packs.map((one) => [one, one === id ? { ...pack, parts: done.parts.length } : before?.packs[one]]));
      if (Object.values(packs).includes(undefined)) throw new Error("the computer names a copy that is not there");
    } catch (error) {
      await discard(pack, index);
      throw error;
    }
    // Out of there: a record that says that it failed can have arrived, and it needs its parts.
    const record = { id, part, index: { name: index, key: pack.key }, packs };
    mark(dir, who);
    await write(`${folderOf(who)}/records/${id}`, record);
    await forget(who, `${folderOf(who)}/records/${id}`).catch(() => {}); // the copy is made; the next one tries again
    return record;
  }

  /** Brings the last copy to a computer that does not have it yet. */
  async function back(who) {
    await check();
    const last = (await recordsOf(who)).at(-1);
    if (!last) {
      rmSync(markOf(dir, who), { force: true });
      return machine("back", {});
    }
    mark(dir, who);
    const { id, part, index, packs } = await read(last);
    const record = {
      id, part, index: { key: index.key, url: addressOf(index.name, "GET") },
      packs: Object.fromEntries(Object.entries(packs).map(([one, pack]) => [one, { key: pack.key, urls: partsOf(pack, pack.parts, "GET") }])),
    };
    if (!far) await handCopy({ machine, read: (name) => soon(s3.file(name).bytes()), record, index, packs, skel });
    return machine("back", { skel, record });
  }

  return { check, copy, back };
}

const idAt = (time) => new Date(time).toISOString().replace(/[:.]/g, "-");

function computerOf(who) {
  const name = `${who.dir} ${nameOf(who)}`;
  if (!computers.has(name)) computers.set(name, { last: Promise.resolve(), waits: false, failed: 0 });
  return computers.get(name);
}

/** Says something of a computer in one line to its person, once while it is the same. */
async function tell(computer, who, text, pass, same = text) {
  if (same === computer.said) return;
  computer.said = same; // before it goes out: two commands can fail at once
  await who.call("plugin/notice", { text: `Files: ${text}`, mine: true }, pass).catch(() => {});
}
/** The name that is shown of the agent whose computer it is. */
const calledOf = (who, pass) => who.call("GET /agents", {}, pass).then((everybody) => shownName({ agents: () => everybody }, who.bot)).catch(() => who.bot);
const whyOf = ({ message }) => message.replace(/https?:\/\/\S+/g, "…").slice(0, 150);

/** What a return left beside what was new. The names come from the computer, so they are only text. */
function besideText({ kept = [], more = 0 }, bot) {
  const name = (path) => String(path).replace(/\p{C}/gu, "").slice(0, 100);
  const all = kept.map(({ path, as }) => `${name(path)}, whose old one is now ${name(as)}`).join("; ");
  return `the files of the computer of ${bot} are back, and some had a new one with the same name. Both are there: ${all}${more ? `; and ${Number(more)} more` : ""}`;
}

/** How many seconds after a command its copy is made. */
const afterOf = ({ settings }) => Math.min(settings?.seconds ?? COPY_AFTER_S, COPY_AFTER_S);
/** The MB of the biggest home that is copied. */
const mostOf = ({ url }) => (url ? LIMIT : LIMIT_THROUGH) / 2 ** 20;

/** Copies or brings back the files of a computer. @returns {Promise<boolean>} whether it could, and if not `problem` of the computer says why */
function work(computer, who, what, pass) {
  computer.last = computer.last.then(async () => {
    const bucket = await bucketFor(who, pass);
    if (!bucket) return true;
    const run = (program) => who.call("program/run", program, pass);
    const done = await filesOf({ ...bucket, dir: who.dir, run })[what](who);
    if (what === "copy") Object.assign(computer, { said: undefined, failed: 0 });
    else if (done.kept?.length) await who.call("plugin/notice", { text: `Files: ${besideText(done, await calledOf(who, pass))}`, mine: true }, pass).catch(() => {});
    return true;
  }).catch((error) => {
    computer.problem = error;
    return false;
  });
  return computer.last;
}

/**
 * The files of a new computer, before a command. If it has copies, nothing runs there until they are back: what was written meanwhile would take the names of the old ones.
 * It is tried for a while, and then the command fails.
 * @returns {Promise<boolean>} whether they are back. If not, no copy is known, and the command can run
 */
async function bringBack(computer, who) {
  const end = Date.now() + waiting.ms;
  for (let pause = 500; ; pause = Math.min(2 * pause, 10_000)) {
    if (await work(computer, who, "back")) {
      computer.said = undefined;
      return true;
    }
    const why = whyOf(computer.problem);
    if (!existsSync(markOf(who.dir, who))) {
      await tell(computer, who, `the files of the computer of ${await calledOf(who)} were not brought back: ${why}`);
      return false;
    }
    await tell(computer, who, `the files of the computer of ${await calledOf(who)} are not back yet, so no command runs there, and it is tried again: ${why}. To go on without them, turn off Files in the settings`, undefined, "waits");
    if (Date.now() + pause > end) throw Object.assign(new Error(`the files of your computer are not back yet (${why}), so nothing ran. Try again later. You can go on reading and writing in the channel`), { status: NOT_BACK });
    await Bun.sleep(pause);
    who.signal?.throwIfAborted();
  }
}

/**
 * Whether its files are kept in a bucket. If the bucket cannot be asked for, it is
 * as one that fails: the command runs, and the person reads why.
 */
const isCopied = async (who) => Boolean(who.host && await bucketFor(who).catch(() => true));

/** A copy, once the files are back if the computer lost them meanwhile. */
const save = async (computer, who, pass) => await work(computer, who, "back", pass) && work(computer, who, "copy", pass);

/**
 * One copy, a while after the first command since the one before. One that fails is tried again, because a computer can lose its disk before its next command.
 * Not one that was slow to fail: it would send all again, and the pass, which also tells the person, ends after 15 minutes.
 */
async function copyLater(computer, who) {
  if (computer.waits) return;
  computer.waits = true;
  try {
    const { text: pass } = await who.call("pass/keep");
    const again = () => setTimeout(async () => {
      computer.waits = false;
      const began = Date.now();
      if (await save(computer, who, pass)) return;
      if (++computer.failed >= TRIES || Date.now() - began > waiting.quick) {
        // The command that waits for the files has said it already.
        if (computer.said !== "waits") await tell(computer, who, `the files of the computer of ${await calledOf(who, pass)} were not copied: ${whyOf(computer.problem)}`, pass);
      } else if (!computer.waits) {
        computer.waits = true;
        again();
      }
    }, afterOf(who) * 1_000).unref();
    again();
  } catch {
    computer.waits = false; // the next command tries again
  }
}

/** agent/place: what a bot has to know of the copies, unless the last one failed. */
export async function place(_, who) {
  const { text, commands } = await who.call("agent/place");
  const bucket = commands !== "nowhere" && who.host && await bucketFor(who).catch(() => {});
  if (!bucket || bucket.full || computerOf(who).failed) return { text, commands };
  return { commands, text: `${text}\n\nYour home is copied to a bucket ${afterOf(who)} seconds after a command, if it has less than ${mostOf(bucket)} MB and what changed can be sent in 10 minutes: keep it small. If your computer starts again without its files they come back before your next command, which then takes longer. What you wrote after the last copy is lost, also by programs that you left running. Logins, caches, node_modules and Python environments are not copied: install them again.` };
}

/** agent/closing: a last copy before a computer stops, of what was written since the one before. */
export async function closing({ last }, who) {
  if (!await isCopied(who)) return {};
  const computer = computerOf(who);
  const copied = await save(computer, who);
  if (!copied) await tell(computer, who, `the computer of ${await calledOf(who)} ${last ? "stops without a copy of its last files" : "stays on to try again, because its files could not be copied"}: ${whyOf(computer.problem)}`);
  return copied ? { done: true } : { failed: true };
}

/** program/turn: the whole turn of an agent in its computer, which has its files first, and is copied after. */
export async function turn(program, who) {
  const through = () => who.call("program/turn", program);
  if (!await isCopied(who)) return through();
  // A command of nothing brings the files back to a new computer. If the computer fails, the turn says it.
  await who.call("program/run", { command: ["true"], seconds: 60 }).catch((error) => {
    if (error.status === NOT_BACK) throw Object.assign(error, { fatal: true }); // it has waited already
  });
  try {
    return await through();
  } finally {
    await copyLater(computerOf(who), who); // what the turn ran never went through program/run
  }
}

/** program/run: the programs of an agent run as always, after its computer has its files. */
export async function run(program, who) {
  const through = (one) => who.call("program/run", one);
  // A program with a home of its own has a secret, and MACHINE is a copy of its own.
  if (program.home || program.command[4] === MACHINE || !await isCopied(who)) return through(program);
  const computer = computerOf(who);
  const guarded = { ...program, command: [...GUARD, ...program.command] };
  let ran;
  let coming = true;
  try {
    ran = await through(guarded);
    if (ran.code === 97 && ran.output?.startsWith(NEW)) {
      coming = false; // nothing is copied until its files are back
      if (!await bringBack(computer, who)) return through(program);
      coming = true;
      ran = await through(guarded);
    }
    return ran;
  } finally {
    if (coming) await copyLater(computer, who); // also after one that was cut: it can have written
  }
}

export { bucket } from "./bucket.js";
export { reset } from "./owners.js";
export { createFolder, deleteFolder, move, renameFolder, download, list, open, share, tree, unshare } from "./shares.js";

/** GET /files/settings */
export async function settings(_, who) {
  const bucket = await bucketFor(who);
  const where = bucket?.url
    ? { value: "In the bucket", help: "What agents share with you is opened with links of an hour" }
    : { value: "In the data folder of the gateway", help: bucket ? "Who can read the conversation where a file was shared downloads it" : "They work now, also without a bucket" };
  if (bucket) masterOf(who.dir);
  return { options: [
    { name: "where", type: "text", title: "Shared files", ...where },
    ...(bucket ? [{
      name: "copies", type: "text", title: "Copies of the computers", value: `Up to ${mostOf(bucket)} MB each`,
      help: bucket.url ? "The computers send them to the bucket. A bigger home is not copied" : "They go through the gateway, which is slow, because the computers cannot reach the bucket. A bigger home is not copied",
    }, { name: "key", type: "text", title: "The key of the copies", value: keyFile(who.dir), help: "The copies open only with this file, and nobody can make it again. Keep another one apart" }] : [{
      name: "copies", type: "text", title: "Copies of the computers", value: "None",
      help: "A computer that loses its files, like a free one that sleeps, starts empty. With a bucket it gets them back: write above its address, its name and its key, and open the gateway again",
    }]),
  ] };
}
