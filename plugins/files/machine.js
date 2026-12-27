/**
 * Runs in the computer of an agent, with node: it sends the files of its home to the bucket, or brings them back. What to do and the keys of
 * this copy come by stdin, never as arguments. It answers with one JSON.
 */
const fs = require("node:fs");
const { join, dirname } = require("node:path");
const { createCipheriv, createDecipheriv, createHash, randomBytes } = require("node:crypto");
const { gzipSync, gunzipSync } = require("node:zlib");
const { execFileSync, spawn } = require("node:child_process");

const HOME = process.env.HOME;
const STATE = join(HOME, ".guri-files");
const READY = join(STATE, "ready");
const INDEX = join(STATE, "index.json");
/** Logins and caches, only at the top of the home. */
const LEFT = [".guri-files", ".cache", ".ssh", ".aws", ".netrc", ".npmrc", ".git-credentials", ".config/gh", ".docker", ".claude", ".bash_history", ".zsh_history", ".python_history", ".node_repl_history"];
const STOPPED_AT_MOST = 20; // seconds, after which the programs go on by themselves

function seal(key, name, bytes) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "base64"), iv).setAAD(Buffer.from(name));
  return Buffer.concat([iv, cipher.update(gzipSync(bytes, { level: 1 })), cipher.final(), cipher.getAuthTag()]);
}

function unseal(key, name, bytes) {
  const decipher = createDecipheriv("aes-256-gcm", Buffer.from(key, "base64"), bytes.subarray(0, 12)).setAAD(Buffer.from(name)).setAuthTag(bytes.subarray(-16));
  return gunzipSync(Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]));
}

async function ask(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(120_000) }).catch(() => { throw new Error("the bucket does not answer"); });
  if (!response.ok) throw new Error(`the bucket said ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

/** What can be made again is not saved. A folder that git keeps is part of the project, whatever its name is. */
function isMadeAgain(path, names) {
  const full = join(HOME, path);
  const made = fs.existsSync(join(full, "pyvenv.cfg")) || fs.existsSync(join(full, "CACHEDIR.TAG")) || (names === "node_modules" && fs.existsSync(join(dirname(full), "package.json")));
  if (!made) return false;
  try { return !execFileSync("git", ["--literal-pathspecs", "-C", dirname(full), "ls-files", "--", names], { stdio: ["ignore", "pipe", "ignore"] }).length; } catch { return true; }
}

/** Calls `seen` with each thing that is saved: a folder before what it has. */
function walk(seen, unread, left, folder = "") {
  let names;
  try { names = fs.readdirSync(join(HOME, folder)); } catch { return unread.push(folder); }
  for (const name of names.sort()) {
    const path = folder ? `${folder}/${name}` : name;
    if (LEFT.includes(path)) continue;
    const stat = fs.lstatSync(join(HOME, path), { throwIfNoEntry: false });
    if (!stat) continue;
    if (stat.isDirectory() && isMadeAgain(path, name)) left.push(path);
    else if (stat.isDirectory()) {
      seen(path, "d", stat);
      walk(seen, unread, left, path);
    } else if (stat.isFile() || stat.isSymbolicLink()) seen(path, stat.isFile() ? "f" : "l", stat);
  }
}

/** Every program of this user but this one and whoever waits for it stops while the files are read, so all of them are of one moment. */
function pause() {
  if (!fs.existsSync("/proc/self/stat")) return () => true;
  const parentOf = (pid) => Number(fs.readFileSync(`/proc/${pid}/stat`, "utf8").split(") ").pop().split(" ")[1]);
  const keep = new Set();
  for (let pid = process.pid; pid > 1; pid = parentOf(pid)) keep.add(pid);
  const stopped = new Set();
  for (let more = true; more;) {
    more = false;
    for (const pid of fs.readdirSync("/proc").map(Number).filter((pid) => pid > 1 && !keep.has(pid) && !stopped.has(pid))) {
      try {
        if (fs.statSync(`/proc/${pid}`).uid !== process.getuid()) continue;
        process.kill(pid, "SIGSTOP");
        stopped.add(pid);
        more = true;
      } catch {} // it ended
    }
  }
  if (!stopped.size) return () => true;
  const watch = spawn("sh", ["-c", `sleep ${STOPPED_AT_MOST}; kill -CONT ${[...stopped].join(" ")}`], { detached: true, stdio: "ignore" });
  const since = Date.now();
  /** Returns whether they were stopped all the time. */
  return () => {
    const whole = Date.now() - since < (STOPPED_AT_MOST - 1) * 1_000;
    for (const pid of stopped) try { process.kill(pid, "SIGCONT"); } catch {}
    try { process.kill(-watch.pid); } catch {}
    return whole;
  };
}

/**
 * Reads what changed while the programs go on, and then, with them stopped, what changed meanwhile: they stop only for a moment. It writes to
 * files of its own, which it sends after.
 */
async function copy({ id, last, key, part, limit, put, indexPut, pause: stops }) {
  if (!fs.existsSync(READY)) throw new Error("the files of this computer are not back yet");
  const temp = join(STATE, "tmp");
  fs.rmSync(temp, { recursive: true, force: true });
  fs.mkdirSync(temp, { recursive: true });
  const before = fs.existsSync(INDEX) ? JSON.parse(fs.readFileSync(INDEX, "utf8")) : {};
  const buffer = Buffer.alloc(part);
  let [used, parts] = [0, 0];
  const flush = () => {
    if (!used) return;
    if (parts >= put.length) throw new Error("the home is bigger than what can be copied");
    fs.writeFileSync(join(temp, String(parts)), seal(key, `${id}/${parts}`, buffer.subarray(0, used)));
    parts++;
    used = 0;
  };

  function read(prior) {
    const [files, unread, left] = [[], [], []];
    let size = 0;
    walk((path, type, stat) => {
      const one = { path, type, mode: stat.mode & 0o7777, time: stat.mtimeMs };
      if (type === "l") return files.push({ ...one, to: fs.readlinkSync(join(HOME, path)) });
      if (type === "d") return files.push(one);
      size += stat.size;
      if (size > limit) throw new Error("the home is bigger than what can be copied");
      const same = prior.get(path);
      if (same?.type === "f" && same.size === stat.size && same.time === stat.mtimeMs && same.changed === stat.ctimeMs) return files.push({ ...same, mode: one.mode });
      let from;
      try { from = fs.openSync(join(HOME, path), "r"); } catch { return unread.push(path); }
      const at = parts * part + used;
      let length = 0;
      for (let got; (got = fs.readSync(from, buffer, used, part - used, null)) > 0;) {
        used += got;
        length += got;
        if (used === part) flush();
      }
      fs.closeSync(from);
      files.push({ ...one, size: length, changed: stat.ctimeMs, pack: id, at });
    }, unread, left);
    return { files, unread, left };
  }

  try {
    const prior = new Map(before.id === last ? before.files.map((one) => [one.path, one]) : []);
    for (const one of read(prior).files) prior.set(one.path, one);
    const resume = stops ? pause() : () => true;
    let taken;
    let whole;
    try {
      taken = read(prior);
      flush();
    } finally { whole = resume(); }
    if (!whole) throw new Error("too much changed to read it while the programs were stopped");
    const { files, unread, left } = taken;

    const listed = JSON.stringify(files);
    if (before.id === last && listed === JSON.stringify(before.files)) return { same: true };
    const sent = async (url, bytes) => {
      await ask(url, { method: "PUT", body: bytes });
      return { size: bytes.length, md5: createHash("md5").update(bytes).digest("hex") };
    };
    const done = { parts: [], packs: [...new Set(files.flatMap(({ pack }) => pack ?? []))], left, unread };
    for (let n = 0; n < parts; n++) done.parts.push(await sent(put[n], fs.readFileSync(join(temp, String(n)))));
    done.index = await sent(indexPut, seal(key, `${id}/index`, Buffer.from(listed)));
    fs.writeFileSync(INDEX, JSON.stringify({ id, files })); // if the copy is not recorded, the next one does not find it as the last and reads all again
    return done;
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
}

/** Writes what is missing or older here than in the copy. Nothing that is newer here is written over, and nothing is deleted. */
async function back({ record, skel }) {
  fs.mkdirSync(STATE, { recursive: true });
  if (fs.existsSync(READY)) return {};
  if (!record) {
    fs.writeFileSync(READY, "");
    return {};
  }
  const { id, part, index, packs } = record;
  const files = JSON.parse(unseal(index.key, `${id}/index`, await ask(index.url)));
  const statOf = (path) => fs.lstatSync(join(HOME, path), { throwIfNoEntry: false });
  let cached; // the last part that came, which the next file can go on in
  async function partOf(pack, n) {
    const name = `${pack}/${n}`;
    if (cached?.name !== name) cached = { name, bytes: unseal(packs[pack].key, name, await ask(packs[pack].urls[n])) };
    return cached.bytes;
  }

  /** Whether it is as a new user is born with it: nobody wrote it here, whatever its time says. */
  const isBorn = (path) => {
    try { return fs.readFileSync(join(skel, path)).equals(fs.readFileSync(join(HOME, path))); } catch { return false; }
  };
  const folders = [];
  const kept = [];
  const hasFolder = (path) => fs.statSync(join(HOME, dirname(path)), { throwIfNoEntry: false })?.isDirectory(); // not if a file of this computer has its name
  for (const one of files.filter(({ type }) => type === "d")) {
    if (!hasFolder(one.path) || statOf(one.path)) continue;
    fs.mkdirSync(join(HOME, one.path));
    folders.push(one);
  }
  for (const one of files.filter(({ type }) => type !== "d").sort((a, b) => (a.pack ?? "").localeCompare(b.pack ?? "") || a.at - b.at)) {
    if (!hasFolder(one.path)) {
      kept.push(one.path);
      continue;
    }
    const here = statOf(one.path);
    if (here && (one.type === "l" || !here.isFile() || (here.mtimeMs >= one.time - 1 && !isBorn(one.path)))) {
      if (here.mtimeMs > one.time + 1) kept.push(one.path);
      continue;
    }
    const full = join(HOME, one.path);
    if (one.type === "l") {
      fs.symlinkSync(one.to, full);
      continue;
    }
    const temp = join(STATE, "coming"); // it takes its place only when it is whole
    const into = fs.openSync(temp, "w", 0o600);
    for (let at = one.at; at < one.at + one.size;) {
      const bytes = await partOf(one.pack, Math.floor(at / part));
      const piece = bytes.subarray(at % part, at % part + one.at + one.size - at);
      if (!piece.length) throw new Error("a part of the copy is not whole");
      fs.writeSync(into, piece);
      at += piece.length;
    }
    fs.closeSync(into);
    fs.chmodSync(temp, one.mode);
    fs.utimesSync(temp, one.time / 1_000, one.time / 1_000);
    fs.renameSync(temp, full);
    Object.assign(one, { changed: fs.lstatSync(full).ctimeMs, time: fs.lstatSync(full).mtimeMs });
  }
  for (const { path, mode, time } of folders.reverse()) {
    fs.chmodSync(join(HOME, path), mode);
    fs.utimesSync(join(HOME, path), time / 1_000, time / 1_000);
  }
  fs.writeFileSync(INDEX, JSON.stringify({ id, files }));
  fs.writeFileSync(READY, "");
  return { kept };
}

(async () => {
  let said = "";
  for await (const chunk of process.stdin) said += chunk;
  const input = JSON.parse(said);
  const answer = await (input.what === "copy" ? copy : back)(input).catch((error) => ({ error: error.message }));
  process.stdout.write(JSON.stringify(answer));
})();
