/**
 * Runs in the computer of an agent, with node: it sends the files of its home to the bucket, or brings them back, or sends one to share it. What to do and the keys of
 * this copy come by stdin, never as arguments. It answers with one JSON.
 */
const fs = require("node:fs");
const { join, dirname, resolve } = require("node:path");
const { createCipheriv, createDecipheriv, createHash, randomBytes } = require("node:crypto");
const { gzipSync, gunzipSync } = require("node:zlib");
const { execFileSync, spawn } = require("node:child_process");

const HOME = process.env.HOME;
const STATE = join(HOME, ".guri-files");
const READY = join(STATE, "ready");
const INDEX = join(STATE, "index.json");
const OUT = join(STATE, "tmp"); // the parts of a copy, sealed
const IN = join(STATE, "in"); // the ones that the gateway hands over, when this computer cannot reach the bucket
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

/** What there is of a file from a place, which is less than it was asked for at its end. */
function pieceOf(path, at, length) {
  const bytes = Buffer.alloc(length);
  const from = fs.openSync(path, "r");
  let got = 0;
  try { for (let n; got < length && (n = fs.readSync(from, bytes, got, length - got, at + got)) > 0;) got += n; } finally { fs.closeSync(from); }
  return bytes.subarray(0, got);
}

const tooBig = (limit) => `a home of more than ${Math.round(limit / 2 ** 20)} MB is not copied`;

/** What can be made again is not saved. A folder that git keeps is part of the project, whatever its name is. */
function isMadeAgain(path, names) {
  const full = join(HOME, path);
  const made = fs.existsSync(join(full, "pyvenv.cfg")) || fs.existsSync(join(full, "CACHEDIR.TAG")) || (names === "node_modules" && fs.existsSync(join(dirname(full), "package.json")));
  if (!made) return false;
  try { return !execFileSync("git", ["--literal-pathspecs", "-C", dirname(full), "ls-files", "--", names], { stdio: ["ignore", "pipe", "ignore"] }).length; } catch { return true; }
}

/** Calls `seen` with each thing that is saved: a folder before what it has. */
function walk(seen, folder = "") {
  let names;
  try { names = fs.readdirSync(join(HOME, folder)); } catch { return; }
  for (const name of names.sort()) {
    const path = folder ? `${folder}/${name}` : name;
    if (LEFT.includes(path)) continue;
    const stat = fs.lstatSync(join(HOME, path), { throwIfNoEntry: false });
    if (!stat) continue;
    if (stat.isDirectory() && isMadeAgain(path, name)) continue;
    if (stat.isDirectory()) {
      seen(path, "d", stat);
      walk(seen, path);
    } else if (stat.isFile() || stat.isSymbolicLink()) seen(path, stat.isFile() ? "f" : "l", stat);
  }
}

/** Every program of this user but this one and whoever waits for it stops while the files are read, so all of them are of one moment. */
function pause() {
  if (!fs.existsSync("/proc/self/stat")) return () => {};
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
  if (!stopped.size) return () => {};
  const watch = spawn("sh", ["-c", `sleep ${STOPPED_AT_MOST}; kill -CONT ${[...stopped].join(" ")}`], { detached: true, stdio: "ignore" });
  return () => {
    for (const pid of stopped) try { process.kill(pid, "SIGCONT"); } catch {}
    try { process.kill(-watch.pid); } catch {}
  };
}

/**
 * Reads what changed while the programs go on, and then, with them stopped, what changed meanwhile: they stop only for a moment. It writes to
 * files of its own, which it sends after, or leaves there for the gateway to take if it gets no addresses.
 */
async function copy({ id, last, key, part, limit, put, indexPut, full, pause: stops }) {
  if (!fs.existsSync(READY)) throw new Error("the files of this computer are not back yet");
  const temp = OUT;
  const most = 2 * Math.ceil(limit / part);
  fs.rmSync(temp, { recursive: true, force: true });
  fs.mkdirSync(temp, { recursive: true });
  const before = fs.existsSync(INDEX) ? JSON.parse(fs.readFileSync(INDEX, "utf8")) : {};
  const buffer = Buffer.alloc(part);
  let [used, parts, left] = [0, 0, false];
  const flush = () => {
    if (!used) return;
    if (parts >= most) throw new Error(tooBig(limit));
    fs.writeFileSync(join(temp, String(parts)), seal(key, `${id}/${parts}`, buffer.subarray(0, used)));
    parts++;
    used = 0;
  };

  function read(prior) {
    const files = [];
    let size = 0;
    walk((path, type, stat) => {
      const one = { path, type, mode: stat.mode & 0o7777, time: stat.mtimeMs };
      if (type === "l") return files.push({ ...one, to: fs.readlinkSync(join(HOME, path)) });
      if (type === "d") return files.push(one);
      size += stat.size;
      if (size > limit) throw new Error(tooBig(limit));
      const same = prior.get(path);
      if (same?.type === "f" && same.size === stat.size && same.time === stat.mtimeMs && same.changed === stat.ctimeMs) return files.push({ ...same, mode: one.mode });
      let from;
      try { from = fs.openSync(join(HOME, path), "r"); } catch { return; }
      const at = parts * part + used;
      let length = 0;
      for (let got; (got = fs.readSync(from, buffer, used, part - used, null)) > 0;) {
        used += got;
        length += got;
        if (used === part) flush();
      }
      fs.closeSync(from);
      files.push({ ...one, size: length, changed: stat.ctimeMs, pack: id, at });
    });
    return files;
  }

  try {
    const prior = new Map(before.id === last ? before.files.map((one) => [one.path, one]) : []);
    for (const one of read(prior)) prior.set(one.path, one);
    const resume = stops ? pause() : () => {};
    const since = Date.now();
    let files;
    try {
      files = read(prior);
      flush();
    } finally { resume(); }
    // After the limit they go on by themselves, so what was read can be of more than one moment.
    if (stops && Date.now() - since >= (STOPPED_AT_MOST - 1) * 1_000) throw new Error("too much changed to read it while the programs were stopped");

    const listed = JSON.stringify(files);
    if (before.id === last && listed === JSON.stringify(before.files)) return { same: true };
    if (full) throw new Error("the disk of the bucket is almost full");
    const sent = async (url, bytes) => {
      if (url) await ask(url, { method: "PUT", body: bytes });
      return { size: bytes.length, md5: createHash("md5").update(bytes).digest("hex") };
    };
    const done = { parts: [], packs: [...new Set(files.flatMap(({ pack }) => pack ?? []))] };
    for (let n = 0; n < parts; n++) done.parts.push(await sent(put?.[n], fs.readFileSync(join(temp, String(n)))));
    const sealed = seal(key, `${id}/index`, Buffer.from(listed));
    if (!put) fs.writeFileSync(join(temp, "index"), sealed);
    done.index = await sent(indexPut, sealed);
    left = !put;
    fs.writeFileSync(INDEX, JSON.stringify({ id, files })); // if the copy is not recorded, the next one does not find it as the last and reads all again
    return done;
  } finally { if (!left) fs.rmSync(temp, { recursive: true, force: true }); }
}

/** A piece of a part of the copy that was made last, for the gateway. */
const take = async ({ name, at, length }) => ({ data: pieceOf(join(OUT, name), at, length).toString("base64") });

/** The gateway took all, or will not. */
async function leave() {
  fs.rmSync(OUT, { recursive: true, force: true });
  return {};
}

/** A piece of a part of a copy that comes back, from the gateway. */
async function hand({ name, at, data }) {
  fs.mkdirSync(IN, { recursive: true });
  fs.writeFileSync(join(IN, name), Buffer.from(data, "base64"), { flag: at ? "a" : "w" });
  return {};
}

/** Whether a file of a copy stays as it is here. A new user is born with some, which nobody wrote, whatever their time says. */
function stays(one, here, skel) {
  if (!here) return false;
  if (one.type === "l" || !here.isFile()) return true;
  if (here.mtimeMs < one.time - 1) return false;
  try { return !fs.readFileSync(join(skel, one.path)).equals(fs.readFileSync(join(HOME, one.path))); } catch { return true; }
}

const statOf = (path) => fs.lstatSync(join(HOME, path), { throwIfNoEntry: false });
const indexOf = async ({ id, index }) => JSON.parse(unseal(index.key, `${id}/index`, await partAt(index.url, "index")));
const partAt = async (url, name) => url ? ask(url) : fs.readFileSync(join(IN, name));

/** The parts that back() is going to ask for, for the gateway to hand them over. */
async function wants({ record, skel }) {
  if (fs.existsSync(READY)) {
    fs.rmSync(IN, { recursive: true, force: true });
    return { wants: [] };
  }
  const names = new Set();
  for (const one of await indexOf(record)) {
    if (one.type !== "f" || !one.size || stays(one, statOf(one.path), skel)) continue;
    for (let n = Math.floor(one.at / record.part); n * record.part < one.at + one.size; n++) names.add(`${one.pack}-${n}`);
  }
  return { wants: [...names] };
}

/** Writes what is missing or older here than in the copy. Nothing that is newer here is written over, and nothing is deleted. */
async function back({ record, skel }) {
  fs.mkdirSync(STATE, { recursive: true });
  if (fs.existsSync(READY)) return {};
  if (!record) {
    fs.writeFileSync(READY, "");
    return {};
  }
  const { id, part, packs } = record;
  const files = await indexOf(record);
  let cached; // the last part that came, which the next file can go on in
  async function partOf(pack, n) {
    const name = `${pack}/${n}`;
    if (cached?.name !== name) cached = { name, bytes: unseal(packs[pack].key, name, await partAt(packs[pack].urls?.[n], `${pack}-${n}`)) };
    return cached.bytes;
  }

  const folders = [];
  const kept = [];
  const real = new Set(["."]); // the folders that nothing goes out of the home through: not a file nor a link of this computer with their name
  for (const one of files.filter(({ type }) => type === "d")) {
    if (!real.has(dirname(one.path))) continue;
    if (!statOf(one.path)) {
      fs.mkdirSync(join(HOME, one.path));
      folders.push(one);
    }
    if (statOf(one.path).isDirectory()) real.add(one.path);
  }
  for (const one of files.filter(({ type }) => type !== "d").sort((a, b) => (a.pack ?? "").localeCompare(b.pack ?? "") || a.at - b.at)) {
    if (!real.has(dirname(one.path))) {
      kept.push(one.path);
      continue;
    }
    const here = statOf(one.path);
    if (stays(one, here, skel)) {
      if (here.mtimeMs > one.time + 1) kept.push(one.path);
      continue;
    }
    const full = join(HOME, one.path);
    if (one.type === "l") {
      fs.symlinkSync(one.to, full);
      continue;
    }
    const temp = join(STATE, "coming"); // it takes its place only when it is whole
    fs.rmSync(temp, { force: true }); // one of a return that was ended can be read only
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
    if (statOf(one.path)?.mtimeMs !== here?.mtimeMs) { // written while this one was coming
      kept.push(one.path);
      fs.rmSync(temp, { force: true });
      continue;
    }
    fs.renameSync(temp, full);
    Object.assign(one, { changed: fs.lstatSync(full).ctimeMs, time: fs.lstatSync(full).mtimeMs });
  }
  for (const { path, mode, time } of folders.reverse()) {
    fs.chmodSync(join(HOME, path), mode);
    fs.utimesSync(join(HOME, path), time / 1_000, time / 1_000);
  }
  fs.writeFileSync(INDEX, JSON.stringify({ id, files }));
  fs.writeFileSync(READY, "");
  fs.rmSync(IN, { recursive: true, force: true });
  return { kept };
}

// Every hidden file or folder, where the logins of the programs are, and the files that are keys.
const SECRET = /(^|\/)(\.|id_(rsa|ed25519|ecdsa|dsa)|credentials|secrets?\.|auth\.json$|service[-_]?account)|\.env\.|\.(env|pem|key|p12|pfx|jks|keystore|ppk)$/i;
const TYPES = { html: "text/html", txt: "text/plain", md: "text/plain", csv: "text/csv", json: "application/json", pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", mp4: "video/mp4" };

/** A file of the home that can be shared. The name that was asked for and the one that it leads to are both looked at. */
function wanted(path, limit) {
  const full = resolve(path.replace(/^~(?=\/|$)/, HOME));
  let real;
  try { real = fs.realpathSync(full); } catch { throw new Error("there is no file with that name"); }
  const home = fs.realpathSync(HOME);
  if (!real.startsWith(`${home}/`)) throw new Error("only a file of the home can be shared");
  if ([full, real.slice(home.length)].some((one) => SECRET.test(one))) throw new Error("that file is not shared: it can hold a key or a login");
  const stat = fs.statSync(real);
  if (!stat.isFile()) throw new Error("that is not a file");
  if (stat.size > limit) throw new Error(`a file of more than ${limit / 2 ** 20} MB is not shared`);
  return { real, size: stat.size };
}

/** One part of it, for the gateway to keep. */
async function read({ path, at, length, limit }) {
  const { real, size } = wanted(path, limit);
  return { size, data: pieceOf(real, at, Math.max(0, Math.min(length, size - at))).toString("base64") };
}

/** Sends it as it is, to be read with a link. */
async function share({ path, put, limit }) {
  const { real } = wanted(path, limit);
  const type = TYPES[real.split(".").pop().toLowerCase()] ?? "application/octet-stream";
  await ask(put, { method: "PUT", body: fs.readFileSync(real), headers: { "content-type": type.startsWith("text/") ? `${type}; charset=utf-8` : type } });
  return {};
}

(async () => {
  let said = "";
  for await (const chunk of process.stdin) said += chunk;
  const input = JSON.parse(said);
  const answer = await { copy, take, leave, wants, hand, back, read, share }[input.what](input).catch((error) => ({ error: error.message }));
  process.stdout.write(JSON.stringify(answer));
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
