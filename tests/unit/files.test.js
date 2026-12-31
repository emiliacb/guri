/** The copies of the computers, against the S3 of tests/bucket.js, with a folder as the home of each computer. */
import { afterAll, beforeEach, expect, setSystemTime, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import "../../src/plugins.js";
import { openBucket } from "../bucket.js";
import { newFolder } from "../folders.js";

const { filesOf, inMachine, masterOf } = await import("../../plugins/files/files.js"); // after plugins.js, which gives a plugin its "guri"
const bucket = openBucket();
afterAll(() => bucket.close());
beforeEach(() => {
  bucket.objects.clear();
  bucket.fail = undefined;
});
const who = { bot: "guri", channel: 1, person: "emilia" };

/** A computer: a home, and what was sent to it. */
function computer(dir, { skel, url, pause = false, first = "", change = (script) => script } = {}) {
  const home = newFolder();
  const said = [];
  const run = async ({ command, input }) => {
    said.push(input);
    const program = Bun.spawn([process.execPath, "-e", first + change(command.at(-1))], { env: { ...process.env, HOME: home, BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0" }, stdin: new Blob([input]), stdout: "pipe", stderr: "pipe" });
    const [output, errors, code] = await Promise.all([new Response(program.stdout).text(), new Response(program.stderr).text(), program.exited]);
    return { code, output, errors };
  };
  const files = filesOf({ settings: { endpoint: bucket.url, bucket: bucket.name, access_key_id: bucket.id, pause }, key: bucket.secret, dir, url, part: 1_000, limit: 100_000, wait: 500, skel, run });
  const put = (path, text, time) => {
    mkdirSync(join(home, path, ".."), { recursive: true });
    writeFileSync(join(home, path), text);
    if (time) utimesSync(join(home, path), time, time);
  };
  return { ...files, home, said, put, run, read: (path) => readFileSync(join(home, path), "utf8") };
}

/** One with its files back, and another to bring them to. */
async function start() {
  const dir = newFolder();
  const first = computer(dir);
  await first.back(who);
  return { dir, first, next: () => computer(dir) };
}

test("the program of the copy, which gets keys, does not listen for a debugger, if its node takes the flag", async () => {
  let command;
  await inMachine(async (program) => (({ command } = program), { code: 0, output: "{}" }), "share", {});
  const bin = newFolder();
  const flags = (takes) => {
    writeFileSync(join(bin, "node"), `#!/bin/sh\n[ "$*" != "--disable-sigusr1 -e 0" ] || exit ${takes ? 0 : 9}\n[ "$*" = "-e 0" ] || printf %s "$1"\n`, { mode: 0o755 });
    return Bun.spawnSync(command, { env: { PATH: `${bin}:/usr/bin:/bin` } }).stdout.toString();
  };
  expect([flags(true), flags(false)]).toEqual(["--disable-sigusr1", "-e"]);
});

test("the copy asks git of a folder of the agent without running what its settings name", async () => {
  const { first } = await start();
  const ran = join(newFolder(), "ran");
  first.put("hook.sh", `#!/bin/sh\necho >> '${ran}'\n`);
  chmodSync(join(first.home, "hook.sh"), 0o755);
  first.put("workspace/app/package.json", "{}");
  first.put("workspace/app/node_modules/kept.js", "in git");
  const git = (...args) => Bun.spawnSync(["git", "-C", join(first.home, "workspace/app"), ...args], { env: { PATH: process.env.PATH, HOME: newFolder() } });
  git("init", "-q");
  git("add", "-f", "node_modules/kept.js");
  git("config", "core.fsmonitor", join(first.home, "hook.sh"));
  first.put(".gitconfig", `[core]\n\tfsmonitor = ${join(first.home, "hook.sh")}\n`);
  const { index } = await first.copy(who);
  expect([Boolean(index), existsSync(ran)]).toEqual([true, false]);
});

test("a new computer gets the files of the one before, whole, and only what changed is sent again", async () => {
  const { dir, first, next } = await start();
  const long = "a long line that goes on. ".repeat(200);
  first.put("workspace/notes", long);
  first.put("workspace/.env", "TOKEN=hidden-value");
  first.put("workspace/run.sh", "echo hi");
  chmodSync(join(first.home, "workspace/run.sh"), 0o755);
  symlinkSync("notes", join(first.home, "workspace/link"));
  first.put(".ssh/id", "a login");
  first.put(".npm/_cacache/one", "made again");
  first.put("workspace/app/package.json", "{}");
  first.put("workspace/app/node_modules/one/index.js", "made again");
  await first.copy(who);
  expect(await first.copy(who)).toBeUndefined();

  first.put("workspace/run.sh", "echo again");
  const second = await first.copy(who);
  expect(second.packs[second.id].parts).toBe(1);

  const other = next();
  await other.back(who);
  expect([other.read("workspace/notes"), other.read("workspace/run.sh"), other.read("workspace/.env")]).toEqual([long, "echo again", "TOKEN=hidden-value"]);
  expect(statSync(join(other.home, "workspace/run.sh")).mode & 0o777).toBe(0o755);
  expect(readlinkSync(join(other.home, "workspace/link"))).toBe("notes");
  expect([".ssh", ".npm", "workspace/app/node_modules"].map((path) => existsSync(join(other.home, path)))).toEqual([false, false, false]);

  const stored = [...bucket.objects.entries()].map(([name, { bytes }]) => name + bytes.toString("latin1")).join();
  expect(stored).not.toContain("hidden-value");
  expect(stored).not.toContain("emilia");
  const master = masterOf(dir).toString("base64");
  expect([...first.said, ...other.said].join()).not.toContain(master);
});

test("what is newer in the computer is not written over, and nothing is deleted", async () => {
  const { first, next } = await start();
  first.put("changed", "from the copy", 1_000_000);
  first.put("older", "from the copy", 2_000_000);
  first.put("folder/in", "inside", 2_000_000);
  await first.copy(who);
  const other = next();
  other.put("changed", "written here after", 3_000_000);
  other.put("older", "what was here before", 1_000_000);
  other.put("only here", "kept");
  other.put("folder", "a file where the copy has a folder", 3_000_000);
  expect((await other.back(who)).kept).toEqual([{ path: "folder", as: "folder (old)" }, { path: "changed", as: "changed (old)" }]);
  expect([other.read("changed"), other.read("older"), other.read("only here")]).toEqual(["written here after", "from the copy", "kept"]);
  expect([other.read("changed (old)"), other.read("folder (old)/in")]).toEqual(["from the copy", "inside"]);
  await other.copy(who);
  const last = next();
  await last.back(who);
  expect(["changed", "changed (old)", "folder (old)/in"].map(last.read)).toEqual(["written here after", "from the copy", "inside"]);
});

test("the old file takes a name that is free and fits, keeps its extension, and is not left twice when a return is done again", async () => {
  const { first, next } = await start();
  const long = `${"ñ".repeat(125)}.md`;
  const names = ["notes.md", long, ".env", "same.txt"];
  for (const name of names) first.put(name, `old ${name}`, 1_000_000);
  first.put("z", "x".repeat(3_000));
  await first.copy(who);
  const other = next();
  for (const name of names) other.put(name, name === "same.txt" ? `old ${name}` : "new");
  other.put("notes (old).md", "of the agent");
  bucket.fail = { method: "GET", match: "/packs/", after: 3, kind: "500" };
  await expect(other.back(who)).rejects.toThrow();
  bucket.fail = undefined;
  const { kept, more } = await other.back(who);
  const beside = `${"ñ".repeat(123)} (old).md`;
  expect(kept.length + more).toBe(3);
  expect(["notes (old 2).md", beside, ".env (old)"].map(other.read)).toEqual(["notes.md", long, ".env"].map((name) => `old ${name}`));
  expect([other.read("notes.md"), other.read("notes (old).md")]).toEqual(["new", "of the agent"]);
  expect(readdirSync(other.home).filter((name) => name.includes("(old"))).toHaveLength(4);
});

test("an old file does not take the name of another one of the copy, nor of one that was cut to the same", async () => {
  const { first, next } = await start();
  const long = ["1", "2"].map((end) => `${"n".repeat(250)}${end}`);
  const old = { notes: "old notes", "folder/in": "in folder", "folder (old)/in": "in its own", [long[0]]: "text 1", [long[1]]: "text 2" };
  for (const [name, text] of Object.entries(old)) first.put(name, text, 1_000_000);
  first.put("notes (old)", "its own", 2_000_000); // later and newer, so it comes after and would be written over an older one
  await first.copy(who);
  const other = next();
  for (const name of ["notes", "folder", ...long]) other.put(name, "new");
  bucket.fail = { method: "GET", match: "/packs/", kind: "500" };
  await expect(other.back(who)).rejects.toThrow();
  bucket.fail = undefined;
  await other.back(who);
  expect(["notes", "folder", ...long].map(other.read)).toEqual(["new", "new", "new", "new"]);
  expect(["notes (old)", "notes (old 2)"].map(other.read)).toEqual(["its own", "old notes"]);
  expect(["folder (old)/in", "folder (old 2)/in"].map(other.read)).toEqual(["in its own", "in folder"]);
  const cut = readdirSync(other.home).filter((name) => name.startsWith("nnn") && name.includes("(old"));
  expect(cut.map(other.read).sort()).toEqual(["text 1", "text 2"]);
});

test("what is written while a file is coming stays", async () => {
  const { dir, first } = await start();
  for (const name of ["a", "b"]) first.put(name, "from the copy. ".repeat(100), 2_000_000);
  await first.copy(who);
  // It stands for the turn that works meanwhile: "a" is written while its first part comes, and "b", which was not there, while its last one does.
  const writes = 'const disk = require("node:fs"); const get = fetch; let parts = 0; globalThis.fetch = (url, options) => { const name = String(url).includes("/packs/") && { 1: "a", 3: "b" }[++parts]; if (name) disk.writeFileSync(process.env.HOME + "/" + name, "written meanwhile"); return get(url, options); };\n';
  const other = computer(dir, { first: writes });
  other.put("a", "what was here before", 1_000_000);
  await other.back(who);
  for (const name of ["a", "b"]) expect([other.read(name), other.read(`${name} (old)`)]).toEqual(["written meanwhile", "from the copy. ".repeat(100)]);
});

test("what changes while it is read is read again, with the programs stopped", async () => {
  const { dir, next } = await start();
  // It stands for a program that writes until it is stopped: it writes when the copy goes to stop them, and none is stopped here.
  const writes = 'const disk = require("node:fs"); const is = disk.existsSync; disk.existsSync = (path) => path === "/proc/self/stat" ? (disk.writeFileSync(process.env.HOME + "/db", "written last"), false) : is(path);\n';
  const busy = computer(dir, { pause: true, first: writes });
  await busy.back(who);
  busy.put("db", "written first");
  await busy.copy(who);
  const other = next();
  await other.back(who);
  expect(other.read("db")).toBe("written last");
});

test("a read that goes on after the programs were let go is not a copy, and the last one stays", async () => {
  const { dir, first, next } = await start();
  first.put("notes", "the good one");
  await first.copy(who);
  // The limit is one second less than it says, so with one it is past at once. No program is stopped here.
  const slow = computer(dir, { pause: true, first: 'const disk = require("node:fs"); const is = disk.existsSync; disk.existsSync = (path) => path !== "/proc/self/stat" && is(path);\n', change: (script) => script.replace("STOPPED_AT_MOST = 20", "STOPPED_AT_MOST = 1") });
  await slow.back(who);
  slow.put("notes", "half read");
  await expect(slow.copy(who)).rejects.toThrow("while the programs were stopped");
  const other = next();
  await other.back(who);
  expect(other.read("notes")).toBe("the good one");
});

test("a file that a new computer is born with gives way to the one of the copy", async () => {
  const { dir, first } = await start();
  first.put(".profile", "as they changed it", 1_000_000);
  await first.copy(who);
  const skel = newFolder();
  writeFileSync(join(skel, ".profile"), "as it is born");
  const other = computer(dir, { skel });
  other.put(".profile", "as it is born", 2_000_000);
  await other.back(who);
  expect(other.read(".profile")).toBe("as they changed it");
});

test("nothing is written through a link of the computer, also when it points out of the home", async () => {
  const { first, next } = await start();
  first.put("folder/in", "inside");
  first.put("folder/deep/more", "inside");
  await first.copy(who);
  const out = newFolder();
  const other = next();
  symlinkSync(out, join(other.home, "folder"));
  expect((await other.back(who)).kept).toEqual([{ path: "folder", as: "folder (old)" }]);
  expect(readdirSync(out)).toEqual([]);
  expect(other.read("folder (old)/deep/more")).toBe("inside");
});

test("a return that was ended with a read only file half made can be done again", async () => {
  const { first, next } = await start();
  first.put("notes", "whole");
  await first.copy(who);
  const other = next();
  other.put(".guri-files/coming", "half");
  chmodSync(join(other.home, ".guri-files/coming"), 0o400);
  await other.back(who);
  expect(other.read("notes")).toBe("whole");
});

test.each([["a part is refused", { method: "PUT", match: "/packs/", after: 1, kind: "500" }], ["the list is refused", { method: "PUT", match: "/index/", kind: "500" }], ["the record is refused", { method: "PUT", match: "/records/", kind: "500" }], ["the bucket stops answering", { method: "PUT", match: "/records/", kind: "hang" }]])("a copy that fails because %s leaves the one before, and the next one is whole", async (_, fail) => {
  const { first, next } = await start();
  first.put("notes", "the good one");
  await first.copy(who);
  first.put("notes", "x".repeat(3_000));
  bucket.fail = fail;
  await expect(first.copy(who)).rejects.toThrow();
  bucket.fail = undefined;
  const other = next();
  await other.back(who);
  expect(other.read("notes")).toBe("the good one");
  await first.copy(who);
  const last = next();
  await last.back(who);
  expect(last.read("notes")).toBe("x".repeat(3_000));
});

test("a return that fails in the middle can be done again, and until then nothing is copied", async () => {
  const { first, next } = await start();
  first.put("a", "one ".repeat(500), 1_000_000);
  first.put("b", "two ".repeat(500), 1_000_000);
  await first.copy(who);
  const other = next();
  for (const kind of ["500", "damage"]) {
    bucket.fail = { method: "GET", match: "/packs/", after: 2, kind };
    await expect(other.back(who)).rejects.toThrow();
    await expect(other.copy(who)).rejects.toThrow("not back yet");
  }
  bucket.fail = undefined;
  await other.back(who);
  expect([other.read("a"), other.read("b")]).toEqual(["one ".repeat(500), "two ".repeat(500)]);
});

test("a computer that does not reach the bucket is copied through the gateway, which hands over only what is missing", async () => {
  const dir = newFolder();
  const first = computer(dir, { url: "" });
  await first.back(who);
  const long = "a long line that goes on. ".repeat(200);
  for (const name of ["one", "two"]) first.put(name, long + name);
  expect((await first.copy(who)).id).toBeString();
  expect(await first.copy(who)).toBeUndefined();
  const second = computer(dir, { url: "" });
  second.put("one", `${long}one`, statSync(join(first.home, "one")).mtimeMs / 1_000); // as a return that failed later leaves it
  await second.back(who);
  const handed = second.said.map((said) => JSON.parse(said)).filter(({ what }) => what === "hand").length;
  await second.back(who); // as each closing does
  expect(existsSync(join(second.home, ".guri-files", "in"))).toBe(false);
  expect([second.read("one"), second.read("two")]).toEqual([`${long}one`, `${long}two`]);
  const third = computer(dir, { url: "" });
  await third.back(who);
  expect([third.read("one"), third.read("two")]).toEqual([`${long}one`, `${long}two`]);
  expect(existsSync(join(third.home, ".guri-files", "in"))).toBe(false);
  expect(third.said.filter((said) => said.includes('"hand"')).length).toBeGreaterThan(handed);
  expect(third.said.join()).not.toContain("http");
});

test("what a computer says of the parts that the gateway takes is not believed", async () => {
  const [size, data, parts] = ["return { size: bytes.length", "({ data:", "return done;"];
  for (const [from, to] of [[size, "return { size: 1e12"], [data, '({ data: "aGk=", was:'], [parts, "return { ...done, parts: Array(1e6).fill(done.parts[0]) };"]]) {
    bucket.objects.clear();
    const dir = newFolder();
    const one = computer(dir, { url: "", change: (script) => script.replace(from, () => to) });
    await one.back(who);
    one.put("note", "hello");
    await expect(one.copy(who)).rejects.toThrow(/whole|more parts/);
    expect([...bucket.objects.keys()]).toEqual(["key"]);
  }
});

test("a copy without a record leaves nothing in the bucket, whatever the computer says of it", async () => {
  for (const [said, answer] of [["return { ...done, packs: ['another'] };", "names a copy"], ["throw new Error('no more');", "no more"], ["return { same: true };"]]) {
    bucket.objects.clear();
    const one = computer(newFolder(), { change: (script) => script.replace("return done;", () => said) });
    await one.back(who);
    one.put("note", "hello");
    if (answer) await expect(one.copy(who)).rejects.toThrow(answer);
    else expect(await one.copy(who)).toBeUndefined();
    expect([...bucket.objects.keys()]).toEqual(["key"]);
  }
});

test("with a full disk only a computer that changed fails, and gets no addresses", async () => {
  const { dir, first } = await start();
  first.put("note", "hello");
  await first.copy(who);
  const there = [...bucket.objects.keys()];
  const full = filesOf({ settings: { endpoint: bucket.url, bucket: bucket.name, access_key_id: bucket.id, pause: false }, key: bucket.secret, dir, full: true, part: 1_000, limit: 100_000, wait: 500, run: first.run });
  expect(await full.copy(who)).toBeUndefined();
  first.put("note", "hello again");
  await expect(full.copy(who)).rejects.toThrow("almost full");
  expect(first.said.at(-1)).not.toContain("http");
  expect([...bucket.objects.keys()]).toEqual(there);
});

test("with another key no computer starts empty as if there were no copies", async () => {
  const { dir, first } = await start();
  first.put("notes", "near");
  await first.copy(who);
  rmSync(join(dir, "files.key"));
  await expect(computer(dir).back(who)).rejects.toThrow("does not open");
});

test("the copy of one person or agent is not given to another", async () => {
  const { first, next } = await start();
  first.put("notes", "of emilia");
  await first.copy(who);
  for (const another of [{ ...who, person: "ana" }, { ...who, bot: "helper" }, { ...who, channel: 2 }]) {
    const other = next();
    await other.back(another);
    expect(existsSync(join(other.home, "notes"))).toBe(false);
  }
});

test("only the last copies and the last of each day stay, with what they need of the older ones", async () => {
  const { first, next } = await start();
  first.put("stays", "written once, in the first copy. ".repeat(100));
  for (let n = 0; n < 6; n++) {
    first.put("changes", `number ${n}`);
    if (n < 5) setSystemTime(new Date(Date.now() - (n < 2 ? 2 * 86_400_000 : 2 * 3_600_000))); // only what is not recent is deleted
    await first.copy(who);
    setSystemTime();
  }
  const names = [...bucket.objects.keys()];
  const under = (kind) => names.filter((name) => name.split("/")[1] === kind);
  expect([under("records").length, under("index").length, new Set(under("packs").map((name) => name.split("/")[2])).size]).toEqual([4, 4, 5]); // the last three, and the last of the day before
  const other = next();
  await other.back(who);
  expect([other.read("changes"), other.read("stays").length]).toEqual(["number 5", 3_300]);
});

test("a copy is made though what is old cannot be deleted", async () => {
  const { first, next } = await start();
  bucket.fail = { method: "DELETE", kind: "500" };
  for (let n = 0; n < 5; n++) {
    first.put("changes", `number ${n}`);
    expect(await first.copy(who)).toBeDefined();
  }
  const other = next();
  await other.back(who);
  expect(other.read("changes")).toBe("number 4");
});

test("what another gateway is still sending is not deleted", async () => {
  const { first } = await start();
  first.put("changes", "number 0");
  await first.copy(who);
  const folder = [...bucket.objects.keys()].find((name) => name.includes("/records/")).split("/")[0];
  const sending = `${folder}/packs/${new Date(Date.now() - 60_000).toISOString().replace(/[:.]/g, "-")}-0badcafe/0`;
  bucket.objects.set(sending, { bytes: Buffer.from("part"), at: new Date().toISOString() });
  for (let n = 1; n < 5; n++) {
    first.put("changes", `number ${n}`);
    await first.copy(who);
  }
  expect([...bucket.objects.keys()]).toContain(sending);
});

test("the last copy is the last one that was made, though the clock of the one before was ahead", async () => {
  const { first, next } = await start();
  first.put("changes", "made with the clock ahead");
  setSystemTime(new Date(Date.now() + 30 * 60_000)); // the bucket of the test refuses a link that is an hour away
  await first.copy(who);
  setSystemTime();
  first.put("changes", "made after");
  await first.copy(who);
  const other = next();
  await other.back(who);
  expect(other.read("changes")).toBe("made after");
});
