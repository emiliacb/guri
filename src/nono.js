/**
 * nono, https://github.com/nolabs-ai/nono, inside of the machine of an agent: the commands of a turn and its program can only use the home, and
 * /tmp on Linux, so they cannot read the processes or the files of the ones that have a key, and sudo does not work in them. Its proxy puts the key of a
 * model in the requests, and the program only has a substitute. The network stays as it was. It goes into the machine with in-machine.js.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { accessSync, chmodSync, constants, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { createServer, connect } from "node:net";
import { join, sep } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

/** The one release that runs, with what each of its files has to be. */
export const RELEASE = {
  url: "https://github.com/nolabs-ai/nono/releases/download/v0.84.0/",
  dir: "/var/tmp/guri-nono", // outside what a command can write
  writable: ["/tmp", "/dev/shm"], // what a command can write on Linux, besides its home. A Mac is also of other programs, so there it is only the home
  files: {
    "linux-x64": ["nono-v0.84.0-x86_64-unknown-linux-musl.tar.gz", "f7266b859dc3c5856788782c4ebbe5d2babd9b81c3acac60568633bae91c196a"],
    "darwin-x64": ["nono-v0.84.0-x86_64-apple-darwin.tar.gz", "e4f1a453dc85dd5c7778bf495068071498ff108ec7271de4fc7e6336fbd1a586"],
    "darwin-arm64": ["nono-v0.84.0-aarch64-apple-darwin.tar.gz", "7979b3eeb3d3c13338e55ddeb05a2a9208cd637567c4bc16be28c377cdc5527a"],
    "linux-arm64": ["nono-v0.84.0-aarch64-unknown-linux-gnu.tar.gz", "537361bf7d6d442e393f7879c7dd0867a451141a0f7523857c5da068fe7a5d11"],
  },
};
// All that a command can read in macOS besides its home. Its other folders of /private/var have the temporary files of every program of the person.
const INSTALLED = ["/usr/local", "/opt/homebrew"].flatMap((root) => ["bin", "sbin", "lib", "libexec", "opt", "Cellar", "share"].map((name) => join(root, name))); // not var nor etc, which have the data and the settings of services
const MAC_READ = ["/bin", "/sbin", "/usr/bin", "/usr/sbin", "/usr/libexec", "/usr/lib", "/usr/share", ...INSTALLED, "/System/Library", "/System/Cryptexes", "/System/Volumes/Preboot/Cryptexes", "/Library/Developer/CommandLineTools", "/private/etc/ssl", "/dev/fd", "/private/var/db/dyld", "/private/var/db/timezone"];
const MAC_FILES = ["/dev/null", "/dev/zero", "/dev/random", "/dev/urandom", "/private/etc/hosts", "/private/etc/passwd", "/private/etc/group", "/private/etc/protocols", "/private/etc/services", "/private/etc/shells", "/private/etc/profile", "/private/etc/bashrc", "/private/etc/paths"];
const MAC_GROUPS = ["system_read_macos", "system_write_macos", "user_tools", "homebrew_macos", "dangerous_commands", "dangerous_commands_macos"];
const DNS = "/private/var/run/mDNSResponder";
const MACH = ["com.apple.system.opendirectoryd.libinfo", "com.apple.trustd.agent"]; // the names of the users, for ssh, and the certificates, for the programs in Go
/** What nono leaves open in macOS: the environment of any process of the person, all the services of the system but the keychain, and the sockets, which can run commands outside. */
const macRules = (home, ports) => [
  `(deny file-write-unlink file-write-create (literal ${JSON.stringify(home)}))`, // or a link in its place would open another folder in the next run
  '(deny file-read-data file-write-data (regex #"^/dev/tty"))', // what a person writes in their terminals
  '(deny sysctl-read (sysctl-name-prefix "kern.procargs"))',
  '(deny sysctl-read (sysctl-name-prefix "kern.proc."))',
  "(deny process-info*)", // not `(target others)`, which leaves the environment of the others open
  "(allow process-info* (target same-sandbox))",
  "(deny mach-lookup)",
  "(deny mach-per-user-lookup)",
  `(allow mach-lookup ${MACH.map((name) => `(global-name "${name}")`).join(" ")})`,
  `(allow file-read-metadata (literal "/var") (literal "/etc") (literal "/private/var") (literal "/private/var/run") (literal "${DNS}"))`,
  "(deny network-outbound (remote unix-socket))",
  `(allow network-outbound (path "${DNS}"))`,
  `(allow network-outbound (subpath ${JSON.stringify(home)}))`,
  '(deny network-outbound (remote ip "localhost:*"))',
  '(deny network-outbound (remote tcp6 "*:*") (remote udp6 "*:*"))', // an address like ::ffff:127.0.0.1 is this computer and not localhost. With ip6 the rule before would stop working
  "(deny network-inbound network-bind)", // or it could take the port of the gateway while that is closed
  `(allow network-inbound network-bind (subpath ${JSON.stringify(home)}))`,
  ...ports.map((port) => `(allow network-outbound (remote tcp "localhost:${port}"))`),
];
/** What a command gets of the environment of who runs it. All the rest has to be given to it by its name. */
const KEPT = ["PATH", "LANG", "LC_ALL", "LC_CTYPE", "TERM", "TZ", "USER", "LOGNAME", "SHELL", "TMPDIR", "GURI_NODE"];
const DOWNLOAD_MS = 60_000;
const PROXY_MS = 10_000;

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const canRun = (path) => { try { accessSync(path, constants.X_OK); return lstatSync(realpathSync(path)).isFile(); } catch { return false; } };
const isIn = (path, folder) => `${path}${sep}`.startsWith(`${folder}${sep}`);
// The proxy, which ends also when who started it is killed: what tells it is that its input closes.
const WATCHED = 'const p=require("child_process").spawn(process.argv[1],process.argv.slice(2),{stdio:"ignore"});p.on("error",()=>process.exit(1)).on("exit",()=>process.exit(1));process.stdin.on("end",()=>p.kill("SIGKILL")).resume()';

/** A port that is free now. */
const freePort = () => new Promise((done, fail) => {
  const server = createServer().on("error", fail).listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    server.close(() => done(port));
  });
});

const listens = (port) => new Promise((done) => {
  const socket = connect(port, "127.0.0.1").on("error", () => done(false)).on("connect", () => {
    socket.destroy();
    done(true);
  });
});

/** One that can pass, like a network that is down: the next try of the turn can go. */
const passing = (message) => Object.assign(new Error(message), { passing: true });
const failed = ({ message }) => { throw passing(`nono could not be downloaded: ${message}`); };

const fileOf = ({ files }) => files[`${process.platform}-${process.arch}`];
const isKept = (archive, wanted) => existsSync(archive) && sha256(readFileSync(archive)) === wanted;
/** Whether the file of the release is here, so nothing is downloaded. */
export const hasRelease = (release) => Boolean(fileOf(release)) && isKept(join(release.dir, fileOf(release)[0]), fileOf(release)[1]);

/** The file of the release, which is kept in `dir` and checked each time. */
export async function getRelease({ url, dir, files }) {
  const file = fileOf({ files });
  if (!file) throw new Error(`there is no nono for ${process.platform} on ${process.arch}`);
  const [name, wanted] = file;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700); // it fails if it is of another user
  const archive = join(dir, name);
  if (!isKept(archive, wanted)) {
    const response = await fetch(url + name, { signal: AbortSignal.timeout(DOWNLOAD_MS) }).catch(failed);
    if (!response.ok) throw (response.status >= 500 || response.status === 429 ? passing : Error)(`nono could not be downloaded: ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer().catch(failed));
    if (sha256(bytes) !== wanted) throw new Error("what was downloaded is not the nono that was expected");
    const partial = `${archive}.${process.pid}.new`; // two turns can download it at once
    writeFileSync(partial, bytes);
    renameSync(partial, archive);
  }
  return archive;
}

/** The program of the release, in `out`. */
async function take(release, out) {
  const archive = await getRelease(release);
  mkdirSync(out, { recursive: true }); // one of each turn: two can run at once
  const { status, stderr } = spawnSync("tar", ["-xzf", archive, "-C", out], { encoding: "utf8" });
  if (status !== 0 || !existsSync(join(out, "nono"))) throw new Error(`nono could not be unpacked: ${String(stderr).trim().slice(0, 200)}`);
  return join(out, "nono");
}

/** Throws why this machine cannot be protected. */
async function start(release, folder) {
  const home = process.env.GURI_HOME ?? process.env.HOME; // the first one is where what is outside of nono cannot have the second
  delete process.env.GURI_HOME;
  const mac = process.platform === "darwin";
  if (mac && !lstatSync(home).isDirectory()) throw new Error("the folder of the agent is not a folder");
  const node = realpathSync(process.execPath);
  if ([realpathSync(home), ...(mac ? [] : release.writable)].some((folder) => isIn(node, folder))) throw new Error("node is in a folder that the agent can write");
  const nono = await take(release, join(folder, "bin"));
  const own = join(folder, "home"); // nono reads its own settings in its home, which a command cannot write
  mkdirSync(own, { recursive: true });
  const profile = (name, rest) => {
    const path = join(folder, `${name}.json`);
    writeFileSync(path, JSON.stringify({ meta: { name: `guri-${name}`, version: "1.0.0" }, extends: "default", ...rest }));
    return path;
  };
  // The programs of the system read all of it but /var/tmp and the other homes. What is of another process in /proc stays closed by Landlock.
  // The deny lists of its default are of the home of nono, not of the agent: one inside of a folder that is allowed stops it on Linux.
  // Its list of commands that it refuses, like rm, is not wanted, and a command has to stop what one before started. A socket of a
  // service that is not inside of the sandbox, like the one of systemd, would run a command outside of it.
  const ports = [];
  const programs = [];
  if (mac) process.chdir("/"); // where this began can be a folder that the agent put there
  const forMac = () => profile("commands", {
    extends: undefined, // the default can read and write the temporary files of every program
    groups: { exclude: MAC_GROUPS },
    filesystem: { allow: [realpathSync(home)], read: MAC_READ.filter(existsSync), read_file: [node, ...programs, ...MAC_FILES.filter(existsSync)], write_file: ["/dev/null"] },
    workdir: { access: "none" },
    security: { signal_mode: "allow_same_sandbox" },
    unsafe_macos_seatbelt_rules: macRules(realpathSync(home), ports),
  });
  const files = mac ? forMac() : profile("commands", {
    filesystem: { allow: [home, ...release.writable], read: ["/usr", "/etc", "/opt", "/proc", "/sys", "/var/lib"], unix_socket_subtree_bind: [home, ...release.writable] },
    linux: { af_unix_mediation: "pathname" },
    groups: { exclude: ["dangerous_commands", "dangerous_commands_linux"] },
    security: { signal_mode: "allow_all" },
  });
  // The version is pinned, so it has nothing to ask its service of updates.
  const env = { ...process.env, HOME: own, XDG_CONFIG_HOME: join(own, ".config"), NONO_NO_UPDATE_CHECK: "1" };
  // Its `run`, not its `wrap`, which cannot close the sockets. With no settings of the network it opens no proxy and closes nothing of it.
  const inside = mac ? ["/bin/bash", "-c", 'mkdir -p "$HOME/workspace" "$HOME/tmp" && cd "$HOME/workspace" || exit 1; exec "$@"', "bash"] : [];
  const wrap = (command) => [nono, "-s", "run", "--profile", files, "--", "/usr/bin/env", "-u", "XDG_CONFIG_HOME", `HOME=${home}`, ...(mac ? [`TMPDIR=${join(home, "tmp")}`] : []), ...inside, ...command];

  const [name, ...args] = wrap(["true"]);
  const tried = spawnSync(name, args, { env, encoding: "utf8", timeout: PROXY_MS * 3 });
  if (tried.status !== 0) throw new Error(`nono does not start: ${String(tried.stderr ?? tried.error?.message).trim().split("\n").at(-1).slice(0, 200)}`);

  const proxies = new Set();
  /** Lets the commands that start from now reach a port of this computer: in macOS they reach no other. */
  const reach = (port) => {
    ports.push(port);
    if (mac) forMac();
  };
  return {
    reach,
    temporary: mac ? join(home, "tmp") : undefined, // there no command can use /tmp
    /** Where the program of an agent is. In macOS it can be in the home of the person, where many install themselves, and only its file is opened. */
    find(name) {
      if (!mac) return name;
      const found = name.includes("/") ? name : process.env.PATH.split(":").map((folder) => join(folder, name)).find(canRun);
      if (!found) return name;
      const path = realpathSync(found);
      if (isIn(path, realpathSync(home))) throw new Error(`${name} is in a folder that the agent can write`);
      programs.push(path);
      forMac();
      return path;
    },
    /** The command, and the environment that nono gets with it, which has only what it was given and KEPT. */
    wrap: (command, given = {}) => ({ command: wrap(command), env: { ...Object.fromEntries(KEPT.filter((name) => process.env[name] !== undefined).map((name) => [name, process.env[name]])), ...given, HOME: env.HOME, XDG_CONFIG_HOME: env.XDG_CONFIG_HOME, NONO_NO_UPDATE_CHECK: "1" } }),
    /**
     * Starts the proxy of a model. The key goes to it in its environment, never in its arguments.
     * @param {{ upstream: string, header: string, format: string, paths: string[] }} credential `paths` are all that the key is for
     * @returns {Promise<{ url: string, substitute: string }>}
     */
    async proxy({ upstream, header, format, paths }, key) {
      const endpoint_rules = paths.map((path) => ({ method: "POST", path }));
      const path = profile("proxy", { network: { credentials: ["model"], custom_credentials: { model: { upstream, credential_key: "env://GURI_MODEL_KEY", env_var: "GURI_MODEL_TOKEN", inject_header: header, credential_format: format, endpoint_rules } } } });
      const port = await freePort();
      const substitute = `guri-${randomBytes(24).toString("hex")}`;
      // In the group of this program, so what kills all of it kills this too.
      const proxy = spawn(process.execPath, ["--disable-sigusr1", "-e", WATCHED, nono, "proxy", "--profile", path, "--port", String(port)], { env: { ...env, GURI_MODEL_KEY: key, NONO_PROXY_PASS: substitute }, stdio: ["pipe", "ignore", "ignore"] });
      proxy.on("error", () => {});
      proxies.add(proxy);
      for (const end = Date.now() + PROXY_MS; !await listens(port); await sleep(50)) {
        if (proxy.exitCode === null && proxy.signalCode === null && Date.now() < end) continue;
        proxy.stdin.destroy();
        throw new Error("the proxy of nono does not start");
      }
      reach(port);
      return { url: `http://127.0.0.1:${port}/model`, substitute };
    },
    /** Ends the proxies, which have keys. */
    close() {
      for (const proxy of proxies) proxy.stdin.destroy();
    },
  };
}

/**
 * What protects the commands of a turn, with its files in `folder`. It throws why this machine cannot have it. What it throws says
 * `broken` if nothing has to run: as root, and where it `ran` before, because something stopped it, maybe the agent itself. And `passing`
 * if to try again can help.
 * @param {typeof RELEASE} release
 * @param {boolean} [ran] as the gateway keeps it, because the machine loses its files of `/var/tmp` when it stops
 */
export async function protect(release, folder, ran) {
  // Root reads the environment and the memory of any process, also from inside of nono.
  if (process.getuid?.() === 0) throw Object.assign(new Error("this turn runs as root, which can read any key of the machine, so it gets none: run it as another user"), { broken: true });
  try {
    return await start(release, folder);
  } catch (error) {
    if (!ran) throw error;
    throw Object.assign(new Error(`nono ran in this machine before and does not now, so nothing runs in it: ${error.message}`), { broken: true, passing: error.passing });
  }
}
