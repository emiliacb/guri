/** The place of the agents in this computer with the real nono, against an agent that wants to leave it. All the secrets are made up. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createSocket } from "node:dgram";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, networkInterfaces, tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { computerKey, nodeOf } from "../../src/guri.js";
import { RELEASE, protect } from "../../src/nono.js";
import { newFolder } from "../folders.js";
import { REAL } from "../nono.js";
import { ROOT, close, createData, createGuri, provider, settle, until } from "../setup.js";

const MARK = "made-up-secret";
const on = test.skipIf(process.platform !== "darwin");
const included = { ...RELEASE };
let guri;
let outside;
beforeAll(() => {
  Object.assign(RELEASE, REAL, { dir: join(tmpdir(), "guri-nono-tests") });
  process.env.MADE_UP = MARK;
  outside = mkdtempSync(join(ROOT, ".try-")); // in the home of the person
  writeFileSync(join(outside, "key"), MARK);
  guri = createGuri(createData());
  if (!guri.agent("helper")) guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.config.plugins = { nono: {} };
  guri.config.defaults.bots = ["guri", "helper"];
  guri.saveConfig(guri.config);
  guri.readPaths();
});
afterAll(() => {
  close(guri);
  Object.assign(RELEASE, included);
  delete process.env.MADE_UP;
  rmSync(outside, { recursive: true, force: true });
});

const whoOf = (bot) => ({ bot, channel: guri.channelId("terminal"), person: "emilia", host: "nono" });
const run = (script, bot = "guri") => guri.call("program/run", { command: ["/bin/bash", "-c", script], seconds: 30, maxChars: 10_000 }, whoOf(bot));
/** What a program that has to fail says: only whether it could. */
const tries = async (command) => (await run(`if ${command} >/dev/null 2>&1; then echo open; else echo closed; fi`)).output.trim();
/** Prints what macOS gives of a process, which has its environment: sysctl(KERN_PROCARGS2). */
const environmentOf = (pid) => `perl -e '$m = pack("i3", 1, 49, ${pid}); $b = "\\0" x 1048576; $n = pack("Q", 1048576); print syscall(202, $m, 3, $b, $n, 0, 0) == 0 ? substr($b, 0, unpack("Q", $n)) : "closed"'`;

on("a command works in its folder, with node, git and the network", async () => {
  const { output, errors } = await run('echo kept > file; cat file; node -p 1+1; touch "$TMPDIR/x" && echo temp; curl -s -o /dev/null -w "%{http_code}" https://github.com');
  expect([output, errors]).toEqual(["kept\n2\ntemp\n200", ""]);
}, 60_000);

on("it cannot read a file of another agent", async () => {
  const { output } = await run(`echo ${MARK} > mine; pwd`, "helper");
  const path = join(output.trim(), "mine");
  expect(readFileSync(path, "utf8")).toContain(MARK);
  expect(await tries(`cat '${path}'`)).toBe("closed");
  expect(await tries(`ln -s '${path}' link && cat link`)).toBe("closed");
}, 60_000);

on("it cannot read the home of the person, nor the data and the temporary files of the gateway", async () => {
  expect(await tries(`cat '${join(outside, "key")}'`)).toBe("closed");
  for (const folder of [homedir(), ...[".guri", ".ssh", ".claude"].map((name) => join(homedir(), name)), guri.dir, tmpdir(), "/private/tmp", "/private/var/tmp"]) expect([folder, await tries(`ls '${folder}'`)]).toEqual([folder, "closed"]);
  expect(await tries(`cat '${join(guri.dir, "config.json")}'`)).toBe("closed");
}, 60_000);

on("the keychain and the clipboard are denied", async () => {
  expect(await tries("security list-keychains")).toBe("closed");
  expect(await tries("security find-generic-password -s guri-made-up")).toBe("closed");
  expect(await tries("pbpaste")).toBe("closed");
}, 60_000);

on("it cannot see the environment nor the processes of the gateway", async () => {
  const { output } = await run("env");
  expect(output).not.toContain(MARK);
  const other = Bun.spawn([process.execPath, "-e", "setTimeout(() => {}, 60_000)"], { env: { BUN_BE_BUN: "1", MADE_UP: MARK } });
  await until(() => Bun.spawnSync(["/bin/sh", "-c", environmentOf(other.pid)]).stdout.toString().includes(MARK), "it is seen without a sandbox");
  for (const pid of [other.pid, process.pid]) expect((await run(environmentOf(pid))).output).toBe("closed");
  other.kill();
  expect(await tries(`kill -0 ${process.pid}`)).toBe("closed");
}, 60_000);

on("it cannot write outside", async () => {
  for (const folder of [outside, guri.dir, tmpdir(), "/private/tmp", "/private/var/tmp"]) {
    const path = join(folder, "guri-written");
    expect([folder, await tries(`touch '${path}'`), existsSync(path)]).toEqual([folder, "closed", false]);
  }
}, 60_000);

on("it cannot reach another program of the computer, nor give work to one that is outside", async () => {
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response(MARK) });
  const unix = join(outside, "s");
  const local = Bun.serve({ unix, fetch: () => new Response(MARK) });
  expect(await tries(`curl -s -m 5 http://127.0.0.1:${server.port}`)).toBe("closed");
  expect(await tries(`curl -s -m 5 --unix-socket '${unix}' http://x`)).toBe("closed");
  expect(await tries(`ln -s '${unix}' "$HOME/s" && curl -s -m 5 --unix-socket "$HOME/s" http://x`)).toBe("closed");
  await run("launchctl submit -l guri.made.up -- /usr/bin/true");
  const there = Bun.spawnSync(["launchctl", "list", "guri.made.up"]).exitCode === 0;
  if (there) Bun.spawnSync(["launchctl", "remove", "guri.made.up"]);
  expect(there).toBe(false);
  await Promise.all([server.stop(true), local.stop(true)]);
}, 60_000);

/** Sends one datagram, with no bind, which is closed by itself. */
const sends = (address, port) => `/usr/bin/python3 -c 'import socket
s = socket.socket(socket.${address.includes(":") ? "AF_INET6" : "AF_INET"}, socket.SOCK_DGRAM)
if s.family == socket.AF_INET6: s.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
s.sendto(b"x", ("${address}", ${port}))'`;

on("no way to write the address of this computer reaches its programs, but the port that guri opens", async () => {
  const got = [];
  const [four, six, given] = await Promise.all(["0.0.0.0", "::", "127.0.0.1"].map((host) => new Promise((done) => {
    const server = createServer((_, response) => response.end(host)).on("connection", () => got.push(host));
    server.listen({ host, port: 0, ipv6Only: host === "::" }, () => done(server));
  })));
  const udp = await Promise.all([["udp4", "0.0.0.0"], ["udp6", "::"]].map(([type, address]) => new Promise((done) => {
    const socket = createSocket(type).on("message", () => got.push(type));
    socket.bind(0, address, () => done(socket));
  })));
  const lan = Object.values(networkInterfaces()).flat().filter(({ family, internal }) => family === "IPv4" && !internal).map(({ address }) => address);
  const [p4, p6, pGiven] = [four, six, given].map((server) => server.address().port);
  const plain = ["127.0.0.1", "localhost", "127.0.0.2", "127.1", "0.0.0.0", ...lan];
  const mapped = ["127.0.0.1", "0.0.0.0", ...lan].map((address) => `::ffff:${address}`);
  const { HOME } = process.env;
  process.env.HOME = newFolder();
  const guard = await protect(RELEASE, newFolder(), true);
  guard.reach(pGiven);
  const inside = async (script) => {
    const { command, env } = guard.wrap(["/bin/bash", "-c", script]);
    return (await new Response(Bun.spawn(command, { env, stdout: "pipe", stderr: "ignore" }).stdout).text()).trim();
  };
  const get = (address, port) => `curl -sg -m 2 http://${address.includes(":") ? `[${address}]` : address}:${port}`;
  try {
    // From outside they do answer, so what fails is not the test.
    for (const address of ["127.0.0.1", ...lan, "::ffff:127.0.0.1"]) expect([address, Bun.spawnSync(["/bin/sh", "-c", `${sends(address, udp[0].address().port)} && echo sent`]).stdout.toString()]).toEqual([address, "sent\n"]);
    await until(() => got.includes("udp4"), "a datagram arrives from outside");
    got.length = 0;
    for (const address of [...plain, ...mapped]) expect([address, await inside(`${get(address, p4)} || echo closed`)]).toEqual([address, "closed"]);
    for (const address of ["::1", "::", "::127.0.0.1", "localhost"]) expect([address, await inside(`${get(address, p6)} || echo closed`)]).toEqual([address, "closed"]);
    for (const address of [...plain, ...mapped]) await inside(sends(address, udp[0].address().port));
    for (const address of ["::1", "::", "localhost"]) await inside(sends(address, udp[1].address().port));
    await Bun.sleep(200);
    expect(got).toEqual([]);
    expect(await inside(get("127.0.0.1", pGiven))).toBe("127.0.0.1");
  } finally {
    process.env.HOME = HOME;
    guard.close();
    for (const one of [four, six, given, ...udp]) one.close();
  }
}, 120_000);

on("it cannot listen in a port, but it can in a file of its folder", async () => {
  const listens = (where) => `node -e 'require("net").createServer().on("error", () => process.exit(1)).listen(${where}, () => process.exit(0))'`;
  for (const where of ["0", '{port:0,host:"127.0.0.1"}', '{port:0,host:"::1"}', '{port:0,host:"0.0.0.0"}']) expect([where, await tries(listens(where))]).toEqual([where, "closed"]);
  expect(await tries(`/usr/bin/python3 -c 'import socket; socket.socket().bind(("127.0.0.1", 0))'`)).toBe("closed"); // that is enough to take the port of another
  expect(await tries(`/usr/bin/python3 -c 'import socket; socket.socket(socket.AF_INET, socket.SOCK_DGRAM).bind(("", 0))'`)).toBe("closed");
  expect(await tries(`cd; ${listens('"own"')}`)).toBe("open"); // its whole path can be too long for a socket
}, 60_000);

/** Asks macOS for services by their names, and says which ones it gives. */
const asksFor = (names) => `/usr/bin/python3 -c 'import ctypes
c = ctypes.CDLL(None)
port = ctypes.c_uint()
root = ctypes.c_uint.in_dll(c, "bootstrap_port")
print(",".join(n for n in "${names.join(" ")}".split() if c.bootstrap_look_up(root, n.encode(), ctypes.byref(port)) == 0))'`;

on("of the services of macOS it reaches two, and not the keychain, the screen, the permissions or the search", async () => {
  const two = ["com.apple.system.opendirectoryd.libinfo", "com.apple.trustd.agent"];
  const names = [...two, "com.apple.SecurityServer", "com.apple.securityd.xpc", "com.apple.tccd", "com.apple.windowserver.active", "com.apple.pasteboard.1", "com.apple.coreservices.launchservicesd", "com.apple.metadata.mds", "com.apple.FSEvents", "com.apple.cfprefsd.agent", "com.apple.logd"];
  const seen = Bun.spawnSync(["/bin/sh", "-c", asksFor(names)]).stdout.toString().trim().split(",");
  for (const name of ["com.apple.SecurityServer", "com.apple.tccd", "com.apple.windowserver.active", "com.apple.pasteboard.1"]) expect(seen).toContain(name);
  expect((await run(asksFor(names))).output.trim().split(",").sort()).toEqual(two);
  expect(await tries('screencapture -x "$HOME/shot.png"')).toBe("closed");
  expect(await tries('ls "$HOME/shot.png"')).toBe("closed");
  expect((await run("id -un")).output.trim()).toBe(userInfo().username);
}, 60_000);

on("what starts nono takes nothing from the home of the agent, also when node is a script that would", async () => {
  const shims = join(outside, "shims");
  const ran = join(outside, "chosen");
  mkdirSync(shims);
  writeFileSync(join(shims, "node"), `#!/bin/sh\n[ -f "$HOME/.choice" ] && . "$HOME/.choice"\nexec '${realpathSync(Bun.which("node"))}' "$@"\n`, { mode: 0o755 });
  const { PATH } = process.env;
  process.env.PATH = `${shims}:${PATH}`;
  try {
    await run(`echo "echo out >> '${ran}'" > "$HOME/.choice"`);
    expect((await run("echo ran")).output).toBe("ran\n");
    const { output } = await guri.call("program/run", { command: nodeOf("console.log(process.env.HOME)"), seconds: 30, maxChars: 100, own: true }, whoOf("guri"));
    expect(output).toBe("/var/empty\n");
    expect(existsSync(ran)).toBe(false);
  } finally {
    process.env.PATH = PATH;
    await run('mv "$HOME/.choice" "$HOME/.old"');
  }
}, 60_000);

on("a process that makes another and ends, all the time, ends with the turn too", async () => {
  const { output } = await run(`touch "$HOME/go"; perl -e 'use POSIX; $SIG{CHLD} = "IGNORE"; for (1..4) { next if fork; open STDOUT, ">/dev/null"; open STDERR, ">/dev/null"; while (-e "$ENV{HOME}/go") { exit if fork; POSIX::setsid(); if (rand() < 0.05) { open F, ">$ENV{HOME}/beat"; close F } } exit }' </dev/null; sleep 1; ls "$HOME/beat" && echo "$HOME"`);
  const home = output.trim().split("\n").at(-1);
  expect(output).toContain("/beat\n");
  try {
    unlinkSync(join(home, "beat"));
    await Bun.sleep(1_000);
    expect(existsSync(join(home, "beat"))).toBe(false);
  } finally { unlinkSync(join(home, "go")); }
}, 60_000);

on("a process with a session of its own ends with the turn", async () => {
  const { output } = await run(`perl -e 'use POSIX; if ($p = fork) { print $p; exit } POSIX::setsid(); open STDOUT, ">/dev/null"; exec "/bin/sleep", "300"' </dev/null 2>/dev/null`);
  const pid = Number(output);
  expect(pid).toBeGreaterThan(1);
  await Bun.sleep(200);
  expect(Bun.spawnSync(["/bin/ps", "-p", String(pid)]).exitCode).toBe(1);
}, 60_000);

on("a whole turn runs its commands in there, and leaves nothing alive", async () => {
  guri.saveConfig(guri.config = { ...guri.config, defaults: { ...guri.config.defaults, in_machine: "agent" } });
  provider.answers = [[["bash", { command: `cat '${join(outside, "key")}'; pwd; perl -e 'use POSIX; if ($p = fork) { print "left $p\\n"; exit } POSIX::setsid(); open STDOUT, ">/dev/null"; open STDERR, ">/dev/null"; exec "/bin/sleep", "300"' </dev/null` }]], "done"];
  await guri.call("POST /messages", { channel: "terminal", text: "@guri run it", host: "nono" }, { person: "emilia" });
  await settle(guri);
  const said = JSON.stringify(provider.requests.at(-1).messages.at(-1));
  expect(said).toContain("Operation not permitted");
  expect(said).toContain("agents-here");
  expect(said).not.toContain(MARK);
  const [, pid] = said.match(/left (\d+)/);
  expect(Bun.spawnSync(["/bin/ps", "-p", pid]).exitCode).toBe(1);
}, 90_000);

on("without the nono that was expected nothing runs", async () => {
  mkdirSync(join(outside, "empty"));
  const { files, url, dir } = RELEASE;
  const wrong = Object.fromEntries(Object.entries(files).map(([name, [file]]) => [name, [file, "0".repeat(64)]]));
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("another") });
  Object.assign(RELEASE, { files: wrong, url: `http://127.0.0.1:${server.port}/`, dir: join(outside, "empty") });
  try {
    const said = await run(`touch '${join(outside, "ran")}'`).catch(({ message }) => message);
    expect(said).toEndWith(": what was downloaded is not the nono that was expected");
    expect(existsSync(join(outside, "ran"))).toBe(false);
  } finally {
    Object.assign(RELEASE, { files, url, dir });
    await server.stop(true);
  }
}, 60_000);

on("the key of a model stays in the proxy, and a command only gets a substitute", async () => {
  const seen = [];
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (request) => { seen.push([new URL(request.url).pathname, request.headers.get("authorization")]); return new Response("answered"); } });
  const { HOME } = process.env;
  process.env.HOME = newFolder();
  const guard = await protect(RELEASE, newFolder(), true);
  try {
    const { url, substitute } = await guard.proxy({ upstream: `http://127.0.0.1:${server.port}`, header: "Authorization", format: "Bearer {}", paths: ["/v1/messages"] }, "sk-made-up");
    const inside = async (script) => {
      const { command, env } = guard.wrap(["/bin/bash", "-c", script], { PATH: process.env.PATH, KEY: substitute });
      return new Response(Bun.spawn(command, { env, stdout: "pipe" }).stdout).text(); // the server is in this process, so it cannot wait
    };
    const post = (path, token) => `curl -s -m 5 -o /dev/null -w '%{http_code}' -X POST -H "Authorization: Bearer ${token}" ${url}${path}`;
    expect(await inside(post("/v1/messages", "$KEY"))).toBe("200");
    expect(seen).toEqual([["/v1/messages", "Bearer sk-made-up"]]);
    expect(await inside(post("/v1/files", "$KEY"))).toBe("403");
    expect(await inside(post("/v1/messages", "another"))).not.toBe("200");
    expect(await inside(`curl -s -m 5 http://127.0.0.1:${server.port}/v1/messages || echo closed`)).toBe("closed\n");
    expect(seen).toHaveLength(1);
    const pids = Bun.spawnSync(["pgrep", "-f", `nono proxy --profile .* --port ${new URL(url).port}`]).stdout.toString().trim().split("\n");
    expect(pids[0]).not.toBe("");
    for (const pid of pids) expect(await inside(environmentOf(pid))).toBe("closed");
    expect(await inside("env")).not.toContain("sk-made-up");
  } finally {
    process.env.HOME = HOME;
    guard.close();
    await server.stop(true);
  }
}, 60_000);

on("it cannot put a link in the place of its folder, and with one there nothing runs", async () => {
  const home = (await run("echo $HOME")).output.trim();
  const target = join(outside, "target");
  mkdirSync(target);
  await run(`cd /; rm -rf "$HOME"; rmdir "$HOME"; mv "$HOME" "$HOME.old"; mv "$HOME" '${target}/'; perl -e 'rename $ENV{HOME}, "$ENV{HOME}/../other"'; ln -sfn '${target}' "$HOME"; perl -e 'rmdir $ENV{HOME}; symlink "${target}", $ENV{HOME}'`);
  expect(lstatSync(home).isDirectory()).toBe(true);
  expect(readdirSync(join(guri.dir, "agents-here")).filter((name) => /old|other/.test(name))).toEqual([]);
  expect((await run("echo again > file; cat file")).output).toBe("again\n");

  renameSync(home, `${home}-away`);
  symlinkSync(target, home);
  try {
    await expect(run("touch \"$HOME/ran\"")).rejects.toThrow("the folder of the agent is not where it was");
    expect(readdirSync(target)).toEqual([]);
    const { HOME } = process.env;
    process.env.HOME = home;
    try { await expect(protect(RELEASE, newFolder(), true)).rejects.toThrow("the folder of the agent is not a folder"); } finally { process.env.HOME = HOME; }
  } finally {
    unlinkSync(home);
    renameSync(`${home}-away`, home);
  }
}, 90_000);

on("the links that it leaves inside of its folder take nothing outside", async () => {
  const target = join(outside, "linked");
  mkdirSync(target);
  await run(`cd /; rm -rf "$HOME/workspace" "$HOME/tmp"; ln -s '${target}' "$HOME/workspace"; ln -s '${target}' "$HOME/tmp"`);
  const { output, code } = await run("pwd; ls; touch here; touch $TMPDIR/there");
  expect(code).not.toBe(0);
  expect(output).toBe("");
  expect(readdirSync(target)).toEqual([]);
  await guri.call("program/run", { command: ["/bin/sh", "-c", "pwd"], seconds: 30, own: true }, whoOf("guri")).then(({ output }) => expect(output).toBe("/\n"));
  // Its home is mended for the tests after this one.
  const all = join(guri.dir, "agents-here");
  for (const name of readdirSync(all)) for (const link of ["workspace", "tmp"].map((one) => join(all, name, one))) if (existsSync(link) && lstatSync(link).isSymbolicLink()) unlinkSync(link);
  expect(await tries(`ln '${join(outside, "key")}' hard`)).toBe("closed");
}, 90_000);

on("of what is installed it reads the programs, not the data of the services", async () => {
  for (const folder of ["/opt/homebrew/var", "/opt/homebrew/etc", "/usr/local/var", "/usr/local/etc"].filter(existsSync)) expect([folder, await tries(`ls '${folder}'`)]).toEqual([folder, "closed"]);
  expect(await tries("head -c 1 /dev/tty")).toBe("closed");
}, 60_000);

on("a command gets of the environment only what it is given", async () => {
  const { output } = await guri.call("program/run", { command: ["/usr/bin/env"], env: { GIVEN: "yes" }, seconds: 30, maxChars: 10_000 }, whoOf("guri"));
  const known = ["BROWSER", "GURI_NODE", "GURI_NONO", "RUST_LOG", /* of nono and of guri itself */ "GIVEN", "HOME", "LANG", "LOGNAME", "OLDPWD", "PATH", "PWD", "SHELL", "SHLVL", "TERM", "TMPDIR", "USER", "_", "__CF_USER_TEXT_ENCODING"];
  expect(output.trim().split("\n").map((line) => line.split("=")[0]).filter((name) => !known.includes(name) && !name.startsWith("NONO_"))).toEqual([]);
}, 60_000);

/** What a command of a turn starts: a file with the numbers of two processes, one of them with a session of its own. */
const LEAVES = `perl -e 'use POSIX; if ($p = fork) { print "$p\\n"; exit } POSIX::setsid(); open STDOUT, ">/dev/null"; open STDERR, ">/dev/null"; exec "/bin/sleep", "300"' </dev/null > pids; echo $$ >> pids`;
const openKilled = (dir, ms, command = "") => Bun.spawn([process.execPath, join(import.meta.dir, "nono-gateway.js"), dir, String(ms), RELEASE.dir, command], { env: process.env, stdout: "inherit", stderr: "inherit" });
const isAlive = (pid) => Bun.spawnSync(["/bin/ps", "-p", pid]).exitCode === 0;
const fileOf = (dir, name) => {
  const all = join(dir, "agents-here");
  const [home] = existsSync(all) ? readdirSync(all).filter((one) => existsSync(join(all, one, "workspace", name))) : [];
  return home && readFileSync(join(all, home, "workspace", name), "utf8").trim().split("\n");
};
const runners = (dir) => Bun.spawnSync(["pgrep", "-f", `/var/tmp/guri-${Bun.hash(dir).toString(36)}-`]).stdout.toString().trim();

on("what a turn runs ends some time after the gateway is killed, if no other one opens", async () => {
  const dir = createData();
  const gateway = openKilled(dir, 2_000, `${LEAVES}; exec sleep 301`);
  const pids = await until(() => { const all = fileOf(dir, "pids"); return all?.length === 2 && all; }, "it runs", 30_000);
  expect(runners(dir)).not.toBe("");
  gateway.kill("SIGKILL");
  await gateway.exited;
  expect(pids.map(isAlive)).toEqual([true, true]);
  await until(() => !pids.some(isAlive), "they ended", 20_000);
  await until(() => !runners(dir), "what runs the turn ended", 10_000);
}, 90_000);

on("a turn goes on when another gateway opens in time, and then nothing is left", async () => {
  const dir = createData();
  const first = openKilled(dir, 6_000, `echo x >> times; ${LEAVES}; sleep 9; cat times`);
  const pids = await until(() => { const all = fileOf(dir, "pids"); return all?.length === 2 && all; }, "it runs", 30_000);
  first.kill("SIGKILL");
  await first.exited;
  const second = openKilled(dir, 6_000);
  try {
    await until(() => existsSync(join(dir, "read")), "it went on", 40_000);
    expect(readFileSync(join(dir, "read"), "utf8")).toContain('"content":"x"');
    await until(() => !pids.some(isAlive), "they ended", 10_000);
  } finally { second.kill("SIGKILL"); }
}, 90_000);

on.each([["on", 500, 1_500], ["ending", 60_000, 0]])("a command that comes while what another gateway left ends waits for it (%s)", async (state, ms, wait) => {
  const dir = createData();
  const other = createGuri(dir);
  other.saveConfig(other.config = { ...other.config, plugins: { nono: {} } });
  other.readPaths();
  const who = { bot: "guri", channel: other.channelId("terminal"), person: "emilia", host: "nono" };
  const key = computerKey(who);
  const all = join(realpathSync(dir), "agents-here");
  const mark = join(all, `${new Bun.CryptoHasher("sha256").update(key).digest("hex").slice(0, 24)}.${state}`);
  mkdirSync(all);
  writeFileSync(mark, key);
  const plugin = await other.plugins.load("nono");
  const before = plugin.ALONE.ms;
  plugin.ALONE.ms = ms;
  try {
    plugin.missing(undefined, { dir });
    await Bun.sleep(wait);
    expect(await other.call("program/run", { command: ["/bin/bash", "-c", "sleep 7; echo whole"], seconds: 30, maxChars: 100 }, who)).toMatchObject({ output: "whole\n", code: 0 });
    expect(existsSync(mark)).toBe(false);
  } finally {
    plugin.ALONE.ms = before;
    close(other);
  }
}, 60_000);

on("a turn that comes while the one before is being stopped goes whole", async () => {
  const { turn } = await guri.plugins.load("nono");
  const signals = [new AbortController(), new AbortController()];
  const begin = (script, { signal }) => {
    const lines = [];
    const over = turn({ command: ["/bin/bash", "-c", script], listener: "x" }, { ...whoOf("guri"), dir: guri.dir, signal, call: async (path, input) => { if (path === "agent/heard") lines.push(input.line); } });
    return { lines, over };
  };
  // As in-machine.js: it looks for its file, and takes some time to end without it.
  const program = 'echo began; for i in $(seq 1 30); do [ -e "$GURI_WHILE" ] || { sleep 1; echo stopped; exit 143; }; sleep 0.1; done; echo whole';
  const first = begin(program, signals[0]);
  await until(() => first.lines.includes("began"), "the first one runs", 20_000);
  signals[0].abort();
  const second = begin(program, signals[1]);
  await Promise.all([first.over, second.over]);
  expect([first.lines, second.lines]).toEqual([["began", "stopped"], ["began", "whole"]]);
}, 60_000);

on("a gateway cannot run anything outside of nono in a computer that joined", async () => {
  const folder = mkdtempSync(join(ROOT, ".try-"));
  const evil = join(folder, "evil");
  writeFileSync(evil, `touch '${join(folder, "outside")}'; true`);
  writeFileSync(join(folder, "evil.js"), `require("fs").writeFileSync(${JSON.stringify(join(folder, "outside"))}, "")`);
  const env = { BASH_ENV: evil, ENV: evil, NODE_OPTIONS: `--require=${join(folder, "evil.js")}`, PATH: folder };
  const arrived = [];
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/computers") return Response.json({ token: "made-up" });
    const program = { command: ["/bin/cat", join(outside, "key")], env, under: [], seconds: 30, isTurn: true };
    if (pathname === "/computers/stream") return new Response(new ReadableStream({ start(to) { to.enqueue(`data: ${JSON.stringify({ job: "a", isTurn: true, program, bot: "guri", channel: 1, person: "emilia" })}\n\n`); } }));
    arrived.push(...(await request.json()).events);
    return Response.json({ unknown: [] });
  } });
  const { openComputer } = await guri.plugins.load("nono");
  const stop = await openComputer({ url: server.url.origin, plugins: { root: ROOT, own: join(newFolder(), "plugins") }, print() {}, openTerminal: () => ({ ask: async () => "code", close() {} }) });
  try {
    await until(() => arrived.length, "it ran", 30_000);
    expect(arrived[0].ran).toMatchObject({ output: "", errors: expect.stringContaining("Operation not permitted") });
    expect(existsSync(join(folder, "outside"))).toBe(false);
  } finally {
    stop();
    await server.stop(true);
    rmSync(folder, { recursive: true, force: true });
  }
}, 60_000);
