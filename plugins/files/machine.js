/**
 * Runs in the computer of an agent, with node: it sends the files of its home to the bucket, or brings them back, or sends one to share it. What to do and the keys of
 * this copy come by stdin, never as arguments. It answers with one JSON.
 */
const fs = require("node:fs");
const { basename, dirname, extname, join, resolve } = require("node:path");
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
const LEFT = [".guri-files", ".cache", ".npm", ".bun/install/cache", ".cargo/registry", "go/pkg/mod", ".local/share/pnpm/store", ".ssh", ".aws", ".netrc", ".npmrc", ".git-credentials", ".config/gh", ".docker", ".claude", ".bash_history", ".zsh_history", ".python_history", ".node_repl_history"];
const NAMED = 3; // files that the notice of a return names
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
  // The folder is of the agent, whose git settings can name programs to run, and this copy can run outside of nono: git runs none of them.
  const args = ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "--literal-pathspecs", "-C", dirname(full), "ls-files", "--", names];
  const env = { ...process.env, GIT_ALLOW_PROTOCOL: "", GIT_NO_LAZY_FETCH: "1" }; // nor asks a remote for what a clone left there
  try { return !execFileSync("git", args, { env, stdio: ["ignore", "pipe", "ignore"] }).length; } catch { return true; }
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

/** Whether what is here stays, and not what the copy has with its name. A new user is born with some files, which nobody wrote, whatever their time says. */
function stays(one, path, here, skel) {
  if (!here) return false;
  if (one.type === "l" || !here.isFile()) return true;
  if (here.mtimeMs < one.time - 1) return false;
  try { return !fs.readFileSync(join(skel, path)).equals(fs.readFileSync(join(HOME, path))); } catch { return true; }
}

/** Whether it is the one of the copy, which a return that failed later had brought. */
const isBack = (one, path, here) => one.type === "l"
  ? Boolean(here?.isSymbolicLink()) && fs.readlinkSync(join(HOME, path)) === one.to
  : Boolean(here?.isFile()) && here.size === one.size && Math.abs(here.mtimeMs - one.time) <= 1;

/** Another name beside it for the one of the copy, with its extension, so that it opens the same, and that fits in a disk. */
function besideOf(path, n) {
  const ext = Buffer.byteLength(extname(path)) > 50 ? "" : extname(path);
  const mark = n > 1 ? ` (old ${n})` : " (old)";
  let name = basename(path).slice(0, basename(path).length - ext.length);
  while (Buffer.byteLength(name + mark + ext) > 255) name = [...name].slice(0, -1).join("");
  return join(dirname(path), name + mark + ext);
}

/** The next free name beside one of the copy, from `n`. `taken` has all the paths of the copy, as they are there, and the ones that were given already: two long names can be cut to the same. */
function freeBeside(path, taken, n) {
  while (taken.has(besideOf(path, n))) n++;
  return { name: besideOf(path, n), n: n + 1 };
}

/** Where each folder of the copy goes, by its path there: with another name if something that is not a folder has its own, so nothing goes out of the home through a link. */
function placesOf(files, taken = new Set(files.map(({ path }) => path))) {
  const places = new Map([[".", { path: "." }]]);
  for (const one of files.filter(({ type }) => type === "d")) {
    const parent = places.get(dirname(one.path));
    if (!parent) continue;
    const own = join(parent.path, basename(one.path));
    let path = own;
    let here = statOf(path);
    for (let n = 1, name; here && !here.isDirectory();) {
      ({ name, n } = freeBeside(one.path, taken, n));
      here = statOf(path = join(parent.path, basename(name)));
      if (!here || here.isDirectory()) taken.add(name);
    }
    places.set(one.path, { path, isNew: !here, instead: path === own ? undefined : own });
  }
  return places;
}

function isEqual(one, other) {
  try {
    const { size } = fs.statSync(one);
    if (fs.statSync(other).size !== size) return false;
    for (let at = 0; at < size; at += 2 ** 20) if (!pieceOf(one, at, 2 ** 20).equals(pieceOf(other, at, 2 ** 20))) return false;
    return true;
  } catch { return false; } // one that cannot be read
}

const statOf = (path) => fs.lstatSync(join(HOME, path), { throwIfNoEntry: false });
const indexOf = async ({ id, index }) => JSON.parse(unseal(index.key, `${id}/index`, await partAt(index.url, "index")));
const partAt = async (url, name) => url ? ask(url) : fs.readFileSync(join(IN, name));

/** The parts that back() is going to ask for, for the gateway to hand them over. */
async function wants({ record }) {
  if (fs.existsSync(READY)) {
    fs.rmSync(IN, { recursive: true, force: true });
    return { wants: [] };
  }
  const names = new Set();
  const files = await indexOf(record);
  const places = placesOf(files);
  for (const one of files.filter(({ type, size }) => type === "f" && size)) {
    const folder = places.get(dirname(one.path));
    const path = folder && join(folder.path, basename(one.path));
    if (!folder || isBack(one, path, statOf(path))) continue;
    for (let n = Math.floor(one.at / record.part); n * record.part < one.at + one.size; n++) names.add(`${one.pack}-${n}`);
  }
  return { wants: [...names] };
}

/** Writes what is missing or older here than in the copy. What is newer here stays, with the one of the copy beside it, and nothing is deleted. */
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

  const kept = [];
  const taken = new Set(files.map(({ path }) => path)); // before any of them changes
  const places = placesOf(files, taken);
  const folders = files.filter(({ type, path }) => type === "d" && places.has(path)).map((one) => ({ one, ...places.get(one.path) }));
  for (const { path, isNew, instead } of folders) {
    if (isNew) fs.mkdirSync(join(HOME, path));
    if (instead) kept.push({ path: instead, as: path });
  }
  /** Beside the one that has its name in `path`. It returns nothing if a return that failed later had already left it there, which `isIt` says. */
  function besideFor(one, own, path, isIt) {
    for (let n = 1, name; ;) {
      ({ name, n } = freeBeside(own, taken, n));
      const as = join(dirname(path), basename(name));
      const here = statOf(as);
      if (here && !isIt(as, here)) continue;
      taken.add(name);
      kept.push({ path, as });
      one.path = as;
      return here ? undefined : join(HOME, as);
    }
  }
  for (const one of files.filter(({ type }) => type !== "d").sort((a, b) => (a.pack ?? "").localeCompare(b.pack ?? "") || a.at - b.at)) {
    const folder = places.get(dirname(one.path));
    if (!folder) throw new Error("the copy names a file without its folder");
    const own = one.path;
    const path = join(folder.path, basename(own));
    one.path = path;
    const here = statOf(path);
    if (isBack(one, path, here)) continue;
    let full = join(HOME, path);
    if (one.type === "l") {
      if (here) full = besideFor(one, own, path, (as, there) => isBack(one, as, there));
      if (full) fs.symlinkSync(one.to, full);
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
    const isIt = (as, there) => there.isFile() && isEqual(temp, join(HOME, as));
    const now = statOf(path);
    if (now && (stays(one, path, now, skel) || now.mtimeMs !== here?.mtimeMs)) full = isIt(path, now) ? undefined : besideFor(one, own, path, isIt); // it can have been written while this one was coming
    if (!full) {
      fs.rmSync(temp, { force: true });
      continue;
    }
    fs.renameSync(temp, full);
    Object.assign(one, { changed: fs.lstatSync(full).ctimeMs, time: fs.lstatSync(full).mtimeMs });
  }
  for (const { one, path, isNew } of folders.reverse()) {
    one.path = path;
    if (!isNew) continue;
    fs.chmodSync(join(HOME, path), one.mode);
    fs.utimesSync(join(HOME, path), one.time / 1_000, one.time / 1_000);
  }
  fs.writeFileSync(INDEX, JSON.stringify({ id, files }));
  fs.writeFileSync(READY, "");
  fs.rmSync(IN, { recursive: true, force: true });
  return { kept: kept.slice(0, NAMED), more: Math.max(0, kept.length - NAMED) };
}

// Every hidden file or folder, where the logins of the programs are, and the files that are keys.
const SECRET = /(^|\/)(\.|id_(rsa|ed25519|ecdsa|dsa)|credentials|secrets?\.|auth\.json$|service[-_]?account)|\.env\.|\.(env|pem|key|p12|pfx|jks|keystore|ppk)$/i;
const TYPES = { html: "text/html", txt: "text/plain", md: "text/plain", csv: "text/csv", json: "application/json", pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", mp4: "video/mp4" };

/** What whoever asked reads, and is not a failure. */
const refused = (text) => Object.assign(new Error(text), { fatal: true });

/** A file of the home that can be shared. The name that was asked for and the one that it leads to are both looked at. */
function wanted(path, limit) {
  const full = resolve(path.replace(/^~(?=\/|$)/, HOME));
  let real;
  try { real = fs.realpathSync(full); } catch { throw refused("there is no file with that name"); }
  const home = fs.realpathSync(HOME);
  if (!real.startsWith(`${home}/`)) throw refused("only a file of the home can be shared");
  if ([full, real.slice(home.length)].some((one) => SECRET.test(one))) throw refused("that file is not shared: it can hold a key or a login");
  const stat = fs.statSync(real);
  if (!stat.isFile()) throw refused("that is not a file");
  if (stat.size > limit) throw refused(`a file of more than ${limit / 2 ** 20} MB is not shared`);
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

void (async () => {
  let said = "";
  for await (const chunk of process.stdin) said += chunk;
  const input = JSON.parse(said);
  const answer = await { copy, take, leave, wants, hand, back, read, share }[input.what](input).catch((error) => ({ error: error.message, fatal: error.fatal }));
  process.stdout.write(JSON.stringify(answer));
})();
