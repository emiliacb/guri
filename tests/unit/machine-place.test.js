/** What the gateway and the machine say to each other, with the machine of tests/machine.js. */
import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { serve } from "../../plugins/machine/guest/serve.js";
import { RELEASE } from "../../src/nono.js";
import { newFolder } from "../folders.js";
import { PROGRAMS } from "../machine-files.js";
import { openMachine } from "../machine.js";
import { REAL } from "../nono.js";
import { until } from "../setup.js";

const { LINUX, list, run, wake } = await import("../../plugins/machine/machine.js"); // it imports "guri", which setup.js has to register first
const { allOf, downloads, getAll } = await import("../../plugins/machine/downloads.js");
const real = { ...LINUX };
const ID = "0123456789abcdef01234567";
const dir = newFolder();
const counted = join(dir, "counted");
let machine;
let cut; // whether the connection ends with a line, which arrives only if it returns "after"
let between;
let passed = 0;

beforeAll(async () => {
  machine = openMachine(LINUX);
  const { open, socketOf } = LINUX;
  const path = join(newFolder(), "s");
  between = createServer((from) => {
    passed++;
    const to = connect(socketOf(dir));
    for (const [one, other] of [[from, to], [to, from]]) {
      one.on("error", () => {}).on("close", () => other.destroy()).on("data", (data) => {
        const when = cut?.(String(data));
        if (when === "before") return from.destroy();
        other.write(data, () => { if (when) from.destroy(); });
      });
    }
  });
  await open(dir);
  await new Promise((done) => between.listen(path, done));
  LINUX.socketOf = () => path;
});
afterAll(() => {
  between.close();
  machine.close();
});

const who = { dir, bot: "guri", channel: 1, person: "emilia", call: async () => {} };
const count = () => run({ command: ["/bin/sh", "-c", `echo x >> "${counted}"; sleep 0.2; echo done`], seconds: 5 }, who);
const times = () => readFileSync(counted, "utf8").trim().split("\n").length;

test("a command that can have begun never runs again", async () => {
  writeFileSync(counted, "");
  let cuts = 0;
  cut = (data) => data.includes('"ready"') && !cuts++ && "before"; // nothing began
  expect((await count()).output).toBe("done\n");
  expect([cuts, times()]).toEqual([2, 1]);

  writeFileSync(counted, "");
  passed = 0;
  cut = (data) => data.includes('"go"') && "after";
  await expect(count()).rejects.toThrow("stopped in the middle");
  await Bun.sleep(300);
  expect(readFileSync(counted, "utf8").length).toBeLessThanOrEqual(2);
  expect(passed).toBe(2); // whether it is on, and the command
  cut = undefined;
});

test("a turn that begins has its Linux made, once and only if it is not, and it is said", async () => {
  const { isMade, open } = LINUX;
  const opened = Promise.withResolvers();
  let opens = 0;
  try {
    LINUX.open = (_, say) => { opens++; say("downloading its Linux"); return opened.promise; };
    await wake({}, who);
    expect(opens).toBe(0);
    LINUX.isMade = () => false;
    const woken = wake({}, who);
    await until(() => opens);
    expect(list({}, who)).toMatchObject([{ bot: "guri", state: "starting", text: "downloading its Linux" }]);
    opened.resolve();
    await woken;
    expect(list({}, who)).toEqual([]);
  } finally { Object.assign(LINUX, { isMade, open }); }
});

/** A turn whose gateway goes away when it says something. */
function leaveTurn(command, { isAlone = () => true, waitSeconds }) {
  const [input, output, did] = [new PassThrough(), new PassThrough(), []];
  const over = serve(input, output, { enter: async () => ["/usr/bin/env"], left: () => did.push("left"), isAlone, leave: async () => did.push("leave") });
  output.on("data", (data) => {
    if (String(data).includes('"ready"')) input.write('{"go":true}\n');
    if (String(data).includes('"out"')) input.end();
  });
  input.write(`${JSON.stringify({ id: ID, what: "turn", command: ["/bin/sh", "-c", command], env: { PATH: process.env.PATH }, waitSeconds })}\n`);
  return { over, did };
}

test("a command that is cut leaves its place at once, also if what it left has its output", async () => {
  const [input, output, did] = [new PassThrough(), new PassThrough(), []];
  const over = serve(input, output, { enter: async () => ["/usr/bin/env"], leave: async () => did.push("leave") });
  output.on("data", (data) => {
    if (String(data).includes('"ready"')) input.write('{"go":true}\n');
    if (String(data).includes("began")) input.end();
  });
  input.write(`${JSON.stringify({ id: ID, what: "run", command: ["/usr/bin/perl", "-e", 'use POSIX; $| = 1; if (!fork) { POSIX::setsid(); sleep 3; exit } print "began"; sleep 9'], env: { PATH: process.env.PATH }, seconds: 20 })}\n`);
  const began = Date.now();
  await over;
  expect(did).toEqual(["leave"]);
  expect(Date.now() - began).toBeLessThan(2_000);
});

test("a turn goes on without its gateway until it ends, and its place is there until then", async () => {
  const file = join(dir, "ended");
  const { over, did } = leaveTurn(`echo began; sleep 1; head -c 300000 /dev/zero; echo ended > "${file}"`, { waitSeconds: 0 });
  await until(() => did.length);
  expect(did).toEqual(["left"]);
  await over;
  expect(did).toEqual(["left", "leave"]);
  expect(readFileSync(file, "utf8")).toBe("ended\n");
});

test("a turn that can only wait for a gateway ends after a while, if none is there", async () => {
  const asks = 'while :; do echo \'{"n":1,"done":null}\'; sleep 0.05; done';
  await leaveTurn(asks, { waitSeconds: 0.3 }).over;
  const { over, did } = leaveTurn(`trap "exit 0" USR1; (sleep 1; kill -USR1 $$) & ${asks}`, { waitSeconds: 0.3, isAlone: () => false });
  const began = Date.now();
  await over;
  expect(Date.now() - began).toBeGreaterThan(900); // it ended by itself
  expect(did.at(-1)).toBe("leave");
});

test("the files of the machine come from addresses that do not change, and one that was changed is not used", async () => {
  const { files } = RELEASE;
  RELEASE.files = REAL.files;
  const all = downloads(PROGRAMS);
  RELEASE.files = files;
  const { packages, programs } = all;
  expect(packages).toHaveLength(57);
  for (const { url } of packages) expect(url).toMatch(/^https:\/\/snapshot\.debian\.org\/archive\/debian(-security)?\/\d{8}T\d{6}Z\/pool\//);
  expect(programs.map(({ name }) => name)).toEqual(["claude-code-linux-arm64-2.1.358.tgz"]);
  for (const one of allOf(all)) expect(one.sha512?.length ?? one.sha256.length).toBe(one.sha512 ? 128 : 64);

  const folder = newFolder();
  mkdirSync(folder, { recursive: true });
  const [right, wrong] = ["right", "wrong"].map((text) => ({ name: "one", url: "https://example.com/one", size: 5, sha256: new Bun.CryptoHasher("sha256").update(text).digest("hex") }));
  const same = (one) => ({ image: one, node: { ...one, name: "two" }, nono: { ...one, name: "three" }, packages: [], programs: [] });
  const asked = spyOn(globalThis, "fetch").mockImplementation(async () => new Response("right"));
  try {
    writeFileSync(join(folder, "one"), "wrong");
    await getAll(same(right), folder);
    expect(readFileSync(join(folder, "one"), "utf8")).toBe("right");
    asked.mockClear();
    await getAll(same(right), folder);
    expect(asked).not.toHaveBeenCalled();
    await expect(getAll(same(wrong), newFolder())).rejects.toThrow("is not what was expected");
  } finally { asked.mockRestore(); }
});

test.skipIf(process.platform !== "darwin")("the socket is in the folder of this person, whatever TMPDIR says", () => {
  const { TMPDIR } = process.env;
  try {
    process.env.TMPDIR = "/tmp";
    expect(real.socketOf(dir)).toStartWith("/var/folders/");
    delete process.env.TMPDIR;
    expect(real.socketOf(dir)).toStartWith("/var/folders/");
  } finally { process.env.TMPDIR = TMPDIR; }
});
