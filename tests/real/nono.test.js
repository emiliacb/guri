/** The place of the agents in this computer with the real nono, against an agent that wants to leave it. All the secrets are made up. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { RELEASE } from "../../src/nono.js";
import { REAL } from "../nono.js";
import { ROOT, close, createData, createGuri, provider, settle } from "../setup.js";

const MARK = "made-up-secret";
const on = test.skipIf(process.platform !== "darwin");
const included = { ...RELEASE };
let guri;
let outside;
beforeAll(() => {
  Object.assign(RELEASE, REAL, { dir: join(tmpdir(), "guri-nono-tests"), writable: [] });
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
  // sysctl(KERN_PROCARGS2), which gives the environment of any process of the person to a program without a sandbox.
  const look = `perl -e '$m = pack("i3", 1, 49, ${process.pid}); $b = "\\0" x 1048576; $n = pack("Q", 1048576); exit(syscall(202, $m, 3, $b, $n, 0, 0) == 0 ? 0 : 1)'`;
  expect(Bun.spawnSync(["/bin/sh", "-c", look]).exitCode).toBe(0);
  expect(await tries(look)).toBe("closed");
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
  await run("launchctl submit -l guri.made.up -- /usr/bin/true");
  const there = Bun.spawnSync(["launchctl", "list", "guri.made.up"]).exitCode === 0;
  if (there) Bun.spawnSync(["launchctl", "remove", "guri.made.up"]);
  expect(there).toBe(false);
  await Promise.all([server.stop(true), local.stop(true)]);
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
    const { output, errors, code } = await run("echo ran");
    expect([output, code]).toEqual(["", 1]);
    expect(errors.trim()).toContain("nothing runs in it: what was downloaded is not the nono that was expected");
    expect(errors.trim().split("\n")).toHaveLength(1);
  } finally {
    Object.assign(RELEASE, { files, url, dir });
    await server.stop(true);
  }
}, 60_000);
