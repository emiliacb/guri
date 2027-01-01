/** The Linux machine of this computer, where all its agents run: what it is made of, and how it opens. machine.swift in a Mac, or relay.js in Linux, closes it when nothing runs. */
import { randomBytes } from "node:crypto";
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { cpus, totalmem } from "node:os";
import { basename, join, relative } from "node:path";
import { createInterface } from "node:readline";
import { asProgram } from "guri";
import { boot, downloads, getAll } from "./downloads.js";
import { lacks as lacksKvm, programIn } from "./firecracker.js";
import { helperIn, offerAgain } from "./helper.js";
import { writeDisc } from "./iso.js";
import { unpack } from "./qcow2.js";

const GB = 1_073_741_824;
const SYSTEM_BYTES = 32 * GB; // the disks only take from this computer what is written in them
const HOMES_BYTES = 256 * GB;
const START_MS = 120_000; // the first time it installs what it has
const LOOK_MS = 200;
const SAFE = /^[\w@][\w./@-]*$/;
const [GUEST, SEED] = ["guest", "seed"].map((name) => join(import.meta.dir, name));

const isMac = () => process.platform === "darwin";
const HELLO_MS = isMac() ? 2_000 : 30_000; // in Linux, Firecracker drops a connection that nobody takes in 2 s, so one that stays open is of a slow one that is awake
/** Why there can be no machine here, or nothing. */
export function lacks() {
  if (process.platform === "linux") return lacksKvm();
  if (!isMac() || process.arch !== "arm64") return "it cannot run agents: for now only Linux, and a Mac with an Apple processor, can";
}

const hashOf = (...parts) => parts.reduce((hash, part) => hash.update(part), new Bun.CryptoHasher("sha256")).digest("hex");
const folderOf = (dir) => join(realpathSync(dir), "machine");
let temporary;
/** The temporary folder that macOS makes for this person, whatever TMPDIR says: in one of all, somebody else could listen there first. */
function folderOfSockets() {
  if (temporary) return temporary;
  const path = Bun.spawnSync(["/usr/bin/getconf", "DARWIN_USER_TEMP_DIR"]).stdout.toString().trim();
  const found = path && lstatSync(path, { throwIfNoEntry: false });
  if (!found?.isDirectory() || found.uid !== process.getuid() || found.mode & 0o022) throw new Error("the temporary folder of this person is not only theirs");
  return temporary = path;
}
const opened = new Map(); // by the folder of the data, in Linux
/** Where the machine answers. The path of the data can be too long for a socket, so in Linux this process opens its folder and goes in by its number. */
function socketOf(dir) {
  if (isMac()) return join(folderOfSockets(), `guri-${hashOf(realpathSync(dir)).slice(0, 16)}`);
  if (!opened.has(dir)) opened.set(dir, openSync(dir, "r"));
  return `/proc/self/fd/${opened.get(dir)}/machine/socket`;
}
const filesOf = (folder) => readdirSync(folder, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map(({ parentPath, name }) => join(parentPath, name)).sort();
/** Changes with all that the system is made of. The disk of the homes is another one, so it stays. */
const version = (programs) => hashOf(JSON.stringify([downloads(programs), programs]), ...[GUEST, SEED].flatMap(filesOf).map((path) => readFileSync(path))).slice(0, 12);

/** The disk of its system, which is there once it started. */
export const systemOf = (dir, programs) => join(folderOf(dir), `system-${version(programs)}.raw`);

const FRESH = /^(fresh|seed|making)\b/; // of a system that did not end its first start

/** Leaves next to the disks what opens them in Linux: Firecracker, and the kernel and the initrd that are in the disk. */
async function prepare(folder, disk, id) {
  const put = (name, bytes) => { // one that runs keeps its own file
    writeFileSync(join(folder, `making-${name}-${id}`), bytes, { mode: 0o700 });
    renameSync(join(folder, `making-${name}-${id}`), join(folder, name));
  };
  const from = openSync(disk, "r");
  for (const { name, at, size, sha256 } of boot()) {
    const bytes = Buffer.alloc(size);
    readSync(from, bytes, 0, size, at);
    if (hashOf(bytes) !== sha256) throw new Error(`the machine could not be made: the ${name} of its image is not what was expected`);
    put(name, bytes);
  }
  closeSync(from);
  put("firecracker", await programIn(join(folder, "downloads", "firecracker.tgz")));
}

/** Leaves a new disk for the system in `path`, and what it installs from in `seed`. Its Linux says `id` when somebody asks, so nobody takes the disk of another one for the one that started. */
async function make(folder, path, seed, id, programs) {
  const { image, node, nono, packages, programs: files } = downloads(programs);
  const wrong = programs.find(({ name, path }) => !SAFE.test(name) || !SAFE.test(path)); // they go in a script
  if (wrong) throw new Error(`the machine could not be made: ${JSON.stringify(wrong.name)} cannot be a program of it`);
  const from = (name) => join(folder, "downloads", name);
  const [disk, guest, about] = ["disk", "guest", "about"].map((name) => join(folder, `making-${name}-${id}`));
  await unpack(from(image.name), disk);
  truncateSync(disk, SYSTEM_BYTES);
  if (!isMac()) await prepare(folder, disk, id);
  writeFileSync(guest, await new Bun.Archive({ // a disc changes some names, like the ones with @ or two dots
    ...Object.fromEntries(filesOf(GUEST).map((one) => [relative(GUEST, one), readFileSync(one)])),
    [nono.name]: readFileSync(from(nono.name)),
    programs: programs.map(({ name, path, sha256 }, i) => `${i} ${sha256} ${name} ${path}\n`).join(""),
    system: id,
  }).bytes());
  writeFileSync(about, `instance-id: ${version(programs)}\nlocal-hostname: guri\ndsmode: local\n`);
  await writeDisc(seed, "cidata", {
    "meta-data": about, "guest.tar": guest, "node.txz": from(node.name),
    ...Object.fromEntries([...filesOf(SEED).map((one) => [basename(one), one]), ...files.map(({ name }, i) => [`${i}.tgz`, from(name)]), ...packages.map(({ name }, i) => [`${i}.deb`, from(name)])]),
  });
  renameSync(disk, path);
}

/** Connects, and gives the lines that arrive to `heard`. */
export function dial(path, heard, ended) {
  const socket = connect(path);
  socket.on("error", () => {}).on("close", ended);
  createInterface({ input: socket }).on("error", () => {}).on("line", (line) => heard(JSON.parse(line)));
  return { say: (line) => socket.write(`${JSON.stringify(line)}\n`), close: () => socket.destroy() };
}

/** What Linux says there of itself, or nothing if it does not answer. In a Mac nobody closes a connection while it starts. @returns {Promise<{ system?: string } | undefined>} */
export const answers = (path) => new Promise((done) => {
  const late = setTimeout(() => line.close(), HELLO_MS);
  const line = dial(path, ({ hello, system }) => {
    done(hello ? { system } : undefined);
    line.close();
  }, () => {
    clearTimeout(late);
    done(undefined);
  });
  line.say({ what: "hello", now: Date.now() });
});

/** Whether a program has the machine open, also if its Linux is still starting. */
const isOpen = (path) => new Promise((done) => {
  const socket = connect(path, () => {
    done(true);
    socket.destroy();
  }).on("error", () => done(false));
});

/** Keeps the disk of the system that answers, if this was its first start, whoever opened it: a gateway can close in the middle, and the next one finds it on. */
export function keep(dir, { system }) {
  const [, made] = /^([0-9a-f]{12})-[0-9a-f]{12}$/.exec(system) ?? [];
  if (!made) return;
  const [folder, ready] = [folderOf(dir), `system-${made}.raw`];
  try { renameSync(join(folder, `fresh-${system}.raw`), join(folder, ready)); } catch (error) { // it is open, and keeps its file
    if (error.code === "ENOENT") return; // it was kept before, maybe by another gateway
    throw error;
  }
  for (const name of readdirSync(folder)) if (name !== ready && (name.startsWith("system-") || FRESH.test(name))) rmSync(join(folder, name), { recursive: true, force: true });
}

/** Opens it, which makes it the first time, and waits until it answers. `say` gets what it is doing. */
async function open(dir, say, programs) {
  const socket = socketOf(dir);
  const folder = folderOf(dir);
  const found = await answers(socket);
  if (found) return keep(dir, found);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const id = `${version(programs)}-${randomBytes(6).toString("hex")}`;
  const ready = systemOf(dir, programs);
  const [fresh, seed, homes, errors] = [`fresh-${id}.raw`, `seed-${id}.iso`, "homes.raw", "errors"].map((name) => join(folder, name));
  const isNew = !existsSync(ready);
  const opener = isMac() ? [await helperIn(folder, say)] : asProgram(join(import.meta.dir, "relay.js")); // first, because somebody may have to click
  if (isNew) {
    let said;
    await getAll(downloads(programs), join(folder, "downloads"), (part) => {
      const now = Math.floor(part * 100);
      if (now !== said) say(`downloading its Linux, only this once: ${said = now} %`);
    });
    say("making the disk of its Linux, only this once");
    if (!await isOpen(socket)) for (const name of readdirSync(folder)) if (FRESH.test(name)) rmSync(join(folder, name), { recursive: true, force: true });
    await make(folder, fresh, seed, id, programs); // one whose first start did not end is made again
  }
  if (!existsSync(homes)) {
    writeFileSync(homes, "", { mode: 0o600 });
    truncateSync(homes, HOMES_BYTES);
  }
  say(isNew ? "starting its Linux for the first time" : "starting its Linux");
  const settings = { socket: isMac() ? socket : basename(socket), disks: [isNew ? fresh : ready, homes], seed: isNew ? seed : undefined, saved: join(folder, "efi"), processors: cpus().length, memory: Math.max(2, Math.floor(totalmem() / 4 / GB)) * GB, idle: LINUX.idleSeconds };
  const to = openSync(errors, "w", 0o600);
  const program = Bun.spawn([...opener, JSON.stringify(settings)], { cwd: folder, env: {}, stdin: "ignore", stdout: "ignore", stderr: to, detached: true });
  closeSync(to);
  program.unref(); // it goes on while the gateway opens again
  let now;
  for (const end = Date.now() + START_MS; !(now = await answers(socket)); await Bun.sleep(LOOK_MS)) {
    if (program.exitCode !== null || program.signalCode) throw new Error(readFileSync(errors, "utf8").trim() || "its Linux stopped while it was starting");
    if (Date.now() < end) continue;
    program.kill();
    throw new Error("its Linux did not answer in time");
  }
  if (isNew && now.system !== id) program.kill(); // it waits for the one that another gateway opened
  keep(dir, now);
}

const opening = new Map(); // by the folder of the data
/** Whether the disk of its system is there, so it opens in seconds. */
const isMade = (dir, programs) => existsSync(systemOf(dir, programs));

/** What the plugin uses of the machine, which the tests change. */
export const LINUX = {
  idleSeconds: 60, // with no agent working, until it turns off
  waitSeconds: 600, // that a turn waits for a gateway that closed, once it can do nothing without it
  lacks,
  isMade,
  socketOf,
  /** @param {string} dir @param {(text: string) => void} say @param {ReturnType<typeof import("guri").programsOf>} programs that its Linux has besides the ones of all */
  open(dir, say, programs) {
    if (!opening.has(dir)) opening.set(dir, { said: new Set() });
    const one = opening.get(dir);
    one.said.add(say);
    if (one.text) say(one.text);
    offerAgain();
    one.done ??= open(dir, (text) => one.said.forEach((tell) => tell(one.text = text)), programs).finally(() => opening.delete(dir));
    return one.done;
  },
};
