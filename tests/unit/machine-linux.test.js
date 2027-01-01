/** What opens the machine of the agents in Linux, with a Firecracker that is made up: it has the sockets of the real one, and no machine. */
import { afterAll, expect, spyOn, test } from "bun:test";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readlinkSync, renameSync, writeFileSync } from "node:fs";
import dns from "node:dns/promises";
import { connect, createServer } from "node:net";
import { networkInterfaces, userInfo } from "node:os";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { RELEASE } from "../../src/nono.js";
import { newFolder } from "../folders.js";
import { PROGRAMS } from "../machine-files.js";
import { REAL } from "../nono.js";
import { ROOT, addPlugin, close, createGateway, until } from "../setup.js";

const { answer, isPublic, pass } = await import("../../plugins/machine/internet.js");
const { configOf, lacks } = await import("../../plugins/machine/firecracker.js");
const { answers, systemOf } = await import("../../plugins/machine/linux.js");
const { writeDisc } = await import("../../plugins/machine/iso.js");
const { unpack } = await import("../../plugins/machine/qcow2.js");
const on = test.skipIf(process.platform !== "linux");

const FAKE = `#!${process.execPath}
const { appendFileSync, existsSync, readFileSync } = require("node:fs");
const { connect, createServer } = require("node:net");
appendFileSync("ran", JSON.stringify({ pid: process.pid, args: process.argv.slice(2), env: Object.keys(process.env) }) + "\\n");
if (existsSync("broken")) { console.error("Error: it cannot boot"); process.exit(1); }
setInterval(() => existsSync("ran") || process.exit(), 500); // the folder of the test is gone
createServer((socket) => socket.once("data", (data) => {
  const [first, ...rest] = String(data).split("\\n");
  if (first !== "CONNECT 1024" || existsSync("deaf")) return socket.destroy();
  socket.write("OK 1073741824\\n");
  const hear = (text) => {
    if (text.includes('"off"')) {
      appendFileSync("asked", "x");
      if (existsSync("busy")) return socket.end('{"busy":true}\\n');
      socket.end();
      return process.exit(0);
    }
    if (!text.startsWith("ask ")) return socket.write("heard " + text);
    connect("vsock_1025").on("data", (said) => socket.write(said)).write(text.slice(4));
  };
  if (rest.join("\\n")) hear(rest.join("\\n"));
  socket.on("data", (more) => hear(String(more)));
})).listen("vsock");`;

const opened = [];
afterAll(() => opened.forEach((one) => one.kill("SIGKILL")));
function newMachine() {
  const folder = newFolder();
  writeFileSync(join(folder, "firecracker"), FAKE);
  chmodSync(join(folder, "firecracker"), 0o700);
  return folder;
}
function open(folder, idle = 60) {
  const relay = Bun.spawn([process.execPath, join(ROOT, "plugins", "machine", "relay.js"), JSON.stringify({ socket: "socket", disks: ["system.raw", "homes.raw"], processors: 2, memory: 2 ** 31, idle })], { cwd: folder, stdout: "pipe", stderr: "pipe" });
  opened.push(relay);
  return relay;
}
const ranIn = (folder) => existsSync(join(folder, "ran")) ? readFileSync(join(folder, "ran"), "utf8").trim().split("\n").map((line) => JSON.parse(line)) : [];
const isAlive = (pid) => { try { return Boolean(readlinkSync(`/proc/${pid}/cwd`)); } catch { return false; } }; // one that ended and nobody waited for has none
/** What arrives after a line is said, until it has `text` or the connection ends. */
const says = (folder, line, text) => new Promise((done) => {
  let said = "";
  const socket = connect(join(folder, "socket"), () => socket.write(line));
  socket.on("error", () => {}).on("close", () => done(said)).on("data", (data) => {
    said += data;
    if (text && said.includes(text)) socket.destroy();
  });
});
const isOpen = (folder) => until(async () => (await says(folder, "x", "x")).includes("heard x"), "it is open", 20_000);

on("its Linux can take a while to answer, in a slow computer", async () => {
  const path = join(newFolder(), "socket");
  const slow = createServer((socket) => socket.once("data", () => setTimeout(() => socket.write('{"hello":true,"system":"one"}\n'), 2_500))).listen(path);
  expect(await answers(path)).toEqual({ system: "one" });
  slow.close();
  expect(await answers(path)).toBeUndefined();
}, 10_000);

on("it passes what each side says, and turns off when nobody is there", async () => {
  const folder = newMachine();
  const relay = open(folder, 1);
  await isOpen(folder);
  expect(await says(folder, "x", "heard x")).toBe("heard x");
  const [{ args, env }] = ranIn(folder);
  expect(args).toEqual(["--no-api", "--config-file", "firecracker.json", "--level", "off"]);
  expect(env.filter((name) => !["PWD", "SHLVL", "_"].includes(name))).toEqual([]);
  expect(await relay.exited).toBe(0);
  expect(["socket", "vsock", "vsock_1025"].filter((name) => existsSync(join(folder, name)))).toEqual([]);
}, 60_000);

on("it stays while Linux says that it is busy, and ends when it is told to", async () => {
  const folder = newMachine();
  writeFileSync(join(folder, "busy"), "");
  const relay = open(folder, 1);
  await isOpen(folder);
  await until(() => existsSync(join(folder, "asked")) && readFileSync(join(folder, "asked"), "utf8").length > 2, "it hears that it is busy, and asks again later", 12_000);
  expect(relay.exitCode).toBe(null);
  renameSync(join(folder, "busy"), join(folder, "free"));
  relay.kill();
  expect(await relay.exited).toBe(0);
}, 60_000);

on("two never have the disks at once, and the machine of one that was killed ends before the next one opens", async () => {
  const folder = newMachine();
  const first = open(folder);
  await isOpen(folder);
  const near = Bun.spawn(["sleep", "300"], { cwd: folder }); // any other program that is in that folder
  opened.push(near);
  const second = open(folder);
  await Bun.sleep(1_500);
  expect(ranIn(folder)).toHaveLength(1);
  const [{ pid }] = ranIn(folder);
  writeFileSync(join(folder, "new"), FAKE); // as an update does
  chmodSync(join(folder, "new"), 0o700);
  renameSync(join(folder, "new"), join(folder, "firecracker"));
  first.kill("SIGKILL");
  await until(() => ranIn(folder).length === 2, "the second one opens", 20_000);
  expect([isAlive(pid), isAlive(near.pid)]).toEqual([false, true]);
  await isOpen(folder);
  second.kill();
  await second.exited;
}, 90_000);

on("one that does not start says why, and one whose Linux does not listen yet closes the connection", async () => {
  const folder = newMachine();
  writeFileSync(join(folder, "broken"), "");
  const relay = open(folder);
  expect(await relay.exited).toBe(1);
  expect(await new Response(relay.stderr).text()).toBe("the machine stopped: Error: it cannot boot\n");
  const other = newMachine();
  writeFileSync(join(other, "deaf"), "");
  open(other);
  await until(() => ranIn(other).length && existsSync(join(other, "socket")) && existsSync(join(other, "vsock")), "it is open", 20_000);
  expect(await says(other, "x")).toBe("");
}, 60_000);

on("the machine does not reach this computer through its way to the internet", async () => {
  let asked = 0;
  const server = createServer((socket) => socket.end(`${++asked}`)).listen(0, "0.0.0.0");
  const folder = newMachine();
  open(folder);
  await isOpen(folder);
  const { port } = /** @type {any} */ (server.address());
  const own = Object.values(networkInterfaces()).flat().filter(({ family }) => family === "IPv4").map(({ address }) => address);
  for (const host of [...own, "0.0.0.0", "169.254.169.254", "::1", "::ffff:127.0.0.1", "localhost"]) expect(await says(folder, `ask tcp ${host} ${port}\n`, "no\n")).toBe("no\n");
  expect(await says(folder, "ask name localhost\n", "\n")).toBe("\n");
  for (const line of ["tcp 1.1.1.1 80.5", "tcp 1.1.1.1 99999", "tcp 1.1.1.1 -1", "tcp 1.1.1.1", "tcp", "what"]) expect([line, await says(folder, `ask ${line}\n`, "no\n")]).toEqual([line, "no\n"]);
  await isOpen(folder); // nothing that it is asked for ends the one of all
  server.close();
  expect(asked).toBe(0);
}, 60_000);

test("only the internet is reached, by IPv4", () => {
  for (const one of ["1.1.1.1", "9.255.255.255", "172.32.0.1", "168.63.129.17"]) expect([one, isPublic(one)]).toEqual([one, true]);
  for (const one of ["0.0.0.0", "10.1.2.3", "100.64.0.1", "127.0.0.2", "169.254.169.254", "172.31.255.255", "192.0.0.192", "192.168.1.1", "198.19.0.1", "224.0.0.1", "255.255.255.255", "168.63.129.16", "::1", "::ffff:1.1.1.1", "2606:4700::1111", "0x7f.1", "example.com", ""]) expect([one, isPublic(one)]).toEqual([one, false]);
});

test("a name that changes after it was looked at does not lead to this computer", async () => {
  const lookup = spyOn(dns, "lookup").mockImplementation(/** @type {any} */ (async () => [{ address: lookup.mock.calls.length === 1 ? "1.1.1.1" : "127.0.0.1", family: 4 }]));
  let asked = 0;
  const server = createServer((socket) => socket.end(`${++asked}`)).listen(0, "127.0.0.1");
  const path = join(newFolder(), "s");
  const outside = createServer((socket) => void answer(socket)).listen(path);
  const ask = (line) => new Promise((done) => {
    let said = "";
    const socket = connect(path, () => socket.write(`${line}\n`));
    socket.on("data", (data) => { said += data; }).on("close", () => done(said));
  });
  try {
    expect(await ask("name changes.example.com")).toBe("1.1.1.1\n");
    expect(await ask("name changes.example.com")).toBe("\n");
    expect(await ask(`tcp changes.example.com ${/** @type {any} */ (server.address()).port}`)).toBe("no\n");
    expect([lookup.mock.calls.length, asked]).toEqual([2, 0]);
  } finally {
    lookup.mockRestore();
    server.close();
    outside.close();
  }
});

test("what the machine asks for does not keep a place after it is answered", async () => {
  const path = join(newFolder(), "s");
  const closed = [];
  const outside = createServer((socket) => void answer(socket.on("error", () => {}).on("close", () => closed.push(socket)))).listen(path);
  for (const line of ["tcp 127.0.0.1 80\nx", "name localhost\nx", "x".repeat(400)]) {
    const socket = connect(path, () => socket.write(line));
    const before = closed.length;
    socket.on("error", () => {}).resume();
    await until(() => closed.length > before, `it closes after ${line.slice(0, 20)}`);
  }
  outside.close();
});

test("a connection whose side in the machine closed ends outside too, with all that it said, also if the other side is silent", async () => {
  const [said, paths] = [[], ["a", "b"].map((name) => join(newFolder(), name))];
  let isOver = false;
  const silent = createServer({ allowHalfOpen: true }, (socket) => socket.on("error", () => {}).on("data", (data) => said.push(data)).on("end", () => { isOver = true; })).listen(paths[0]);
  const closed = [];
  const between = createServer((socket) => {
    const there = connect(paths[0], () => pass(socket, there));
    for (const one of [socket, there]) one.on("error", () => {}).on("close", () => closed.push(one));
  }).listen(paths[1]);
  const agent = connect(paths[1], () => agent.end("x".repeat(300_000)));
  agent.on("error", () => {});
  await until(() => closed.length === 2 && isOver, "both closed");
  expect(Buffer.concat(said).length).toBe(300_000);
  silent.close();
  between.close();
});

test("a computer that cannot make the machine says why, and what to do", () => {
  const kvm = join(newFolder(), "kvm");
  writeFileSync(kvm, "");
  const fails = (code) => () => { throw Object.assign(new Error(code), { code }); };
  const why = (code) => lacks({ arch: "x64", kvm, make: fails(code), isWindows: false });
  expect(lacks({ arch: "riscv64" })).toContain("needs a processor of x86-64 or Arm64");
  expect(why("GLIBC")).toContain("needs a Linux with glibc");
  for (const text of [why("ENOENT"), lacks({ arch: "x64", make: () => false, isWindows: false })]) expect(text).toContain("turn on virtualization in its BIOS");
  expect(lacks({ arch: "x64", make: () => false, isWindows: true })).toContain("does not turn off nestedVirtualization");
  chmodSync(kvm, 0o600);
  expect(why("EACCES")).toBe(`guri needs permission to use ${kvm}. An administrator has to let ${userInfo().username} read and write it`);
  chmodSync(kvm, 0o660);
  if (process.platform === "linux" && process.getgid()) expect(why("EACCES")).toMatch(/An administrator runs once: sudo usermod -aG \S+ \S+\. Then sign out, sign in and open guri again$/);
});

test("the machine has only its files, writes what Linux says that is saved, and has no serial port", () => {
  const config = configOf({ disks: ["system.raw", "homes.raw"], seed: "seed.iso", processors: 200, memory: 3 * 2 ** 30 });
  expect(config.drives.map(({ path_on_host: path, is_read_only: closed, cache_type: cache }) => [path, closed, cache])).toEqual([["system.raw", false, "Writeback"], ["homes.raw", false, "Writeback"], ["seed.iso", true, "Writeback"]]);
  expect(config["boot-source"].boot_args).toContain("8250.nr_uarts=0");
  expect(config["boot-source"].boot_args).not.toContain("console=");
  expect(config["machine-config"]).toEqual({ vcpu_count: 64, mem_size_mib: 3_072 });
  expect(Object.keys(config)).not.toContain("network-interfaces");
});

test("an image of a disk opens as it was, and one of another kind does not", async () => {
  const folder = newFolder();
  const [from, to, size] = [join(folder, "image"), join(folder, "disk"), 65_536];
  const [plain, small] = ["plain ", "small "].map((word) => Buffer.alloc(size, word));
  const packed = deflateRawSync(small);
  const image = Buffer.alloc(size * 5);
  image.write("QFI\xfb", 0, "latin1");
  image.writeUInt32BE(3, 4);
  image.writeUInt32BE(16, 20);
  image.writeBigUInt64BE(BigInt(size * 8_192 + size * 2), 24); // its last clusters are of the second table
  image.writeUInt32BE(2, 36);
  image.writeBigUInt64BE(BigInt(size), 40);
  image.writeBigUInt64BE(BigInt(size * 2) | 1n << 63n, size);
  image.writeBigUInt64BE(BigInt(size * 3) | 1n << 63n, size * 2 + 8);
  const at = size * 4 + 100;
  image.writeBigUInt64BE(1n << 62n | BigInt(Math.ceil((100 + packed.length) / 512) - 1) << 54n | BigInt(at), size * 2 + 24);
  plain.copy(image, size * 3);
  packed.copy(image, at);
  image.fill("x", at + packed.length, at + packed.length + 50); // of another one
  writeFileSync(from, image);
  await unpack(from, to);
  const disk = Bun.file(to);
  expect(disk.size).toBe(size * 8_194);
  expect(Buffer.from(await disk.slice(0, size * 5).arrayBuffer())).toEqual(Buffer.concat([Buffer.alloc(size), plain, Buffer.alloc(size), small, Buffer.alloc(size)]));
  image.writeUInt32BE(2, 4);
  writeFileSync(from, image);
  await expect(unpack(from, to)).rejects.toThrow("not of a kind that guri knows");
});

test("the disc has its name and each file whole, also with more than fit in a sector", async () => {
  const folder = newFolder();
  const files = Object.fromEntries(Array.from({ length: 90 }, (_, i) => [`${i}.deb`, "x".repeat(i * 100)]));
  files["user-data"] = "#cloud-config";
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
  const path = join(folder, "disc.iso");
  await writeDisc(path, "cidata", Object.fromEntries(Object.keys(files).map((name) => [name, join(folder, name)])));
  const disc = readFileSync(path);
  expect(disc.length % 2_048).toBe(0);
  const blkid = Bun.which("blkid");
  if (blkid) expect(Bun.spawnSync([blkid, "-p", "-o", "value", "-s", "LABEL", path]).stdout.toString()).toBe("cidata\n");
  const root = 16 * 2_048 + 156;
  const [start, size] = [disc.readUInt32LE(root + 2) * 2_048, disc.readUInt32LE(root + 10)];
  const found = {};
  for (let at = start; at < start + size;) {
    const length = disc[at];
    if (!length) {
      at = Math.ceil((at + 1) / 2_048) * 2_048;
      continue;
    }
    expect(Math.floor(at / 2_048)).toBe(Math.floor((at + length - 1) / 2_048));
    const [from, bytes] = [disc.readUInt32LE(at + 2) * 2_048, disc.readUInt32LE(at + 10)];
    const name = disc.toString("latin1", at + 33, at + 33 + disc[at + 32]);
    if (name > "\x01") found[name] = disc.toString("utf8", from, from + bytes);
    at += length;
  }
  expect(found).toEqual(files);
});

/** A Firecracker that is made up, with what Linux has in the real machine: the commands run on this computer. */
const SERVES = `#!${process.execPath}
import { createServer } from "node:net";
import { serve } from ${JSON.stringify(join(ROOT, "plugins", "machine", "guest", "serve.js"))};
const place = { off: async () => process.exit(0), clock: async () => {}, leave: async () => {}, left() {}, isAlone: () => true, enter: async () => ["/usr/bin/env", "HOME=/", "PATH=/usr/bin:/bin"] };
createServer({ allowHalfOpen: true }, (socket) => socket.once("data", (data) => {
  const at = data.indexOf(10) + 1;
  socket.pause();
  if (at < data.length) socket.unshift(data.subarray(at));
  socket.write("OK 1073741824\\n");
  void serve(socket, socket, place).then(() => socket.end());
})).listen("vsock");`;

on("the binary opens the machine and runs a command of an agent in it", async () => {
  const folder = newFolder();
  for (const path of ["src", "skills", "plugins", "build.js"]) cpSync(join(ROOT, path), join(folder, path), { recursive: true });
  expect(Bun.spawnSync([process.execPath, "build.js"], { cwd: folder }).exitCode).toBe(0);
  const guri = createGateway();
  const machine = join(guri.dir, "machine");
  mkdirSync(machine);
  const { files } = RELEASE;
  RELEASE.files = REAL.files; // other tests leave the ones of a nono that is made up
  writeFileSync(systemOf(guri.dir, PROGRAMS), ""); // so nothing is downloaded
  RELEASE.files = files;
  writeFileSync(join(machine, "firecracker"), SERVES);
  chmodSync(join(machine, "firecracker"), 0o700);
  addPlugin(guri.dir, "probe", `import { LINUX, reset, run } from ${JSON.stringify(join(guri.dir, "included", "plugins", "machine", "machine.js"))};
    export async function start() {
      const dir = ${JSON.stringify(guri.dir)};
      LINUX.lacks = () => undefined;
      const ran = await run({ command: ["/bin/echo", "ran"], seconds: 5 }, { dir, bot: "guri", channel: 1, person: "emilia", call: async (path) => path === "agent/programs" ? ${JSON.stringify(PROGRAMS)} : undefined });
      await reset({ copy: ${JSON.stringify(newFolder())} }, { dir });
      console.log(JSON.stringify(ran));
      process.exit(0);
    }`, { "probe/ui/open": { function: "start", help: "opens it" } });
  const probe = Bun.spawn([join(folder, "dist", "guri-full"), "probe", "--dir", guri.dir], { stdout: "pipe", stderr: "pipe" });
  opened.push(probe);
  const [said, errors] = await Promise.all([probe.stdout, probe.stderr].map((stream) => new Response(stream).text()));
  expect([errors, said]).toEqual(["", expect.stringContaining('"output":"ran\\n"')]);
  guri.close();
  close(guri);
}, 90_000);
