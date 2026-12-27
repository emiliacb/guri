/**
 * nono, https://github.com/nolabs-ai/nono, inside of the machine of an agent: the commands of a turn and its program can only use the home and
 * /tmp, so they cannot read the processes or the files of the ones that have a key, and sudo does not work in them. Its proxy puts the key of a
 * model in the requests, and the program only has a substitute. The network stays as it was. It goes into the machine with in-machine.js.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createServer, connect } from "node:net";
import { join, sep } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

/** The one release that runs, with what each of its files has to be. */
export const RELEASE = {
  url: "https://github.com/nolabs-ai/nono/releases/download/v0.84.0/",
  dir: "/var/tmp/guri-nono", // outside what a command can write
  files: {
    "linux-x64": ["nono-v0.84.0-x86_64-unknown-linux-musl.tar.gz", "f7266b859dc3c5856788782c4ebbe5d2babd9b81c3acac60568633bae91c196a"],
    "linux-arm64": ["nono-v0.84.0-aarch64-unknown-linux-gnu.tar.gz", "537361bf7d6d442e393f7879c7dd0867a451141a0f7523857c5da068fe7a5d11"],
  },
};
const DOWNLOAD_MS = 60_000;
const PROXY_MS = 10_000;

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const isIn = (path, folder) => `${path}${sep}`.startsWith(`${folder}${sep}`);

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

/** The program of the release, checked each time before it runs. */
async function take({ url, dir, files }) {
  const file = files[`${process.platform}-${process.arch}`];
  if (!file) throw new Error(`there is no nono for ${process.platform} on ${process.arch}`);
  const [name, wanted] = file;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700); // it fails if it is of another user
  const archive = join(dir, name);
  if (!existsSync(archive) || sha256(readFileSync(archive)) !== wanted) {
    const response = await fetch(url + name, { signal: AbortSignal.timeout(DOWNLOAD_MS) });
    if (!response.ok) throw new Error(`nono could not be downloaded: ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (sha256(bytes) !== wanted) throw new Error("what was downloaded is not the nono that was expected");
    writeFileSync(`${archive}.new`, bytes);
    renameSync(`${archive}.new`, archive);
  }
  const out = join(dir, "bin");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out);
  const { status, stderr } = spawnSync("tar", ["-xzf", archive, "-C", out], { encoding: "utf8" });
  if (status !== 0 || !existsSync(join(out, "nono"))) throw new Error(`nono could not be unpacked: ${String(stderr).trim().slice(0, 200)}`);
  return join(out, "nono");
}

/**
 * Throws why this machine cannot be protected.
 * @param {typeof RELEASE} release
 */
export async function protect(release) {
  const home = process.env.HOME;
  const nono = await take(release);
  const own = join(release.dir, "home"); // nono reads its own settings in its home, which a command cannot write
  mkdirSync(own, { recursive: true });
  const node = realpathSync(process.execPath);
  if (isIn(node, realpathSync(home)) || isIn(node, "/tmp")) throw new Error("node is in a folder that the agent can write");
  const profile = (name, rest) => {
    const path = join(release.dir, `${name}.json`);
    writeFileSync(path, JSON.stringify({ meta: { name: `guri-${name}`, version: "1.0.0" }, extends: "default", ...rest }));
    return path;
  };
  // The programs of the system read all of it but /var/tmp and the other homes. What is of another process in /proc stays closed by Landlock.
  // The deny lists of its default are of the home of nono, not of the agent: one inside of a folder that is allowed stops it on Linux.
  // Its list of commands that it refuses, like rm, is not wanted, and a command has to stop what one before started.
  const files = profile("commands", { filesystem: { allow: [home, "/tmp", "/dev/shm"], read: ["/usr", "/etc", "/opt", "/proc", "/sys", "/var/lib"] }, groups: { exclude: ["dangerous_commands", "dangerous_commands_linux"] }, security: { signal_mode: "allow_all" } });
  const env = { ...process.env, HOME: own, XDG_CONFIG_HOME: join(own, ".config") };
  const wrap = (command) => [nono, "-s", "wrap", "--profile", files, "--", "/usr/bin/env", "-u", "XDG_CONFIG_HOME", `HOME=${home}`, ...command];

  const [name, ...args] = wrap(["true"]);
  const tried = spawnSync(name, args, { env, encoding: "utf8" });
  if (tried.status !== 0) throw new Error(`nono does not start: ${String(tried.stderr ?? tried.error?.message).trim().split("\n").at(-1).slice(0, 200)}`);

  return {
    /** The command, and the environment that nono gets with it. */
    wrap: (command, given) => ({ command: wrap(command), env: { ...given, HOME: env.HOME, XDG_CONFIG_HOME: env.XDG_CONFIG_HOME } }),
    /**
     * Starts the proxy of a model. The key goes to it in its environment, never in its arguments.
     * @param {{ upstream: string, header: string, format: string }} credential
     * @returns {Promise<{ url: string, substitute: string, stop: () => void }>}
     */
    async proxy({ upstream, header, format }, key) {
      const endpoint_rules = ["/v1/messages", "/v1/messages/**"].map((path) => ({ method: "POST", path })); // nothing of the account of its owner
      const path = profile("proxy", { network: { credentials: ["model"], custom_credentials: { model: { upstream, credential_key: "env://GURI_MODEL_KEY", env_var: "GURI_MODEL_TOKEN", inject_header: header, credential_format: format, endpoint_rules } } } });
      const port = await freePort();
      const substitute = `guri-${randomBytes(24).toString("hex")}`;
      const proxy = spawn(nono, ["proxy", "--profile", path, "--port", String(port)], { env: { ...env, GURI_MODEL_KEY: key, NONO_PROXY_PASS: substitute }, stdio: "ignore", detached: true });
      proxy.on("error", () => {});
      const stop = () => { try { process.kill(-proxy.pid, "SIGKILL"); } catch {} };
      for (const end = Date.now() + PROXY_MS; !await listens(port); await sleep(50)) {
        if (proxy.exitCode === null && Date.now() < end) continue;
        stop();
        throw new Error("the proxy of nono does not start");
      }
      return { url: `http://127.0.0.1:${port}/model`, substitute, stop };
    },
  };
}
