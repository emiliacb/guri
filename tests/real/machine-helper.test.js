/** The program that opens the machine, for real, with disks that have nothing: it starts, but no Linux answers in it. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hasCompiler, helperIn } from "../../plugins/machine/helper.js";
import { newFolder } from "../folders.js";
import { until } from "../setup.js";

const on = test.skipIf(process.platform !== "darwin" || !hasCompiler());
const opened = [];
let folder;
let helper;
beforeAll(async () => {
  if (process.platform !== "darwin" || !hasCompiler()) return;
  folder = newFolder();
  helper = await helperIn(join(folder, "made"));
}, 120_000);
afterAll(() => opened.forEach((one) => one.kill("SIGKILL")));

function open(name, idle) {
  const [socket, disk, saved] = ["s", "disk", "saved"].map((what) => join(folder, `${name}-${what}`));
  if (!existsSync(disk)) {
    writeFileSync(disk, "");
    truncateSync(disk, 16 * 1_048_576);
  }
  const program = Bun.spawn([helper, JSON.stringify({ socket, disks: [disk], saved, processors: 2, memory: 1_073_741_824, idle })], { stdout: "pipe", stderr: "pipe" });
  opened.push(program);
  const said = { text: "" };
  for (const stream of [program.stdout, program.stderr]) void (async () => { for await (const part of stream) said.text += new TextDecoder().decode(part); })();
  return { program, socket, said };
}
const began = ({ said }) => until(() => said.text.includes("started"), () => said.text, 60_000);

on("it is made once", async () => {
  const before = statSync(helper).mtimeMs;
  expect(await helperIn(join(folder, "made"))).toBe(helper);
  expect(statSync(helper).mtimeMs).toBe(before);
});

on("with the disks of one that is still open it waits, and one with no system ends and leaves nothing", async () => {
  const lock = join(folder, "a-saved.lock");
  const other = Bun.spawn(["/usr/bin/perl", "-e", 'open(F, ">", $ARGV[0]); flock(F, 2); print "locked\\n"; $| = 1; print ""; sleep 60', lock], { stdout: "pipe" });
  opened.push(other);
  await other.stdout.getReader().read();
  const one = open("a", 60);
  await Bun.sleep(1_500);
  expect([one.said.text, existsSync(one.socket)]).toEqual(["", false]);
  other.kill();
  await began(one);
  expect(await one.program.exited).toBe(0);
  expect(existsSync(one.socket)).toBe(false);
}, 120_000);

on("it says why it cannot open", async () => {
  const program = Bun.spawn([helper, JSON.stringify({ socket: join(folder, "c"), disks: [join(folder, "nothing")], saved: join(folder, "c-saved"), processors: 2, memory: 1_073_741_824, idle: 2 })], { stderr: "pipe" });
  expect(await new Response(program.stderr).text()).toContain("the machine cannot be opened");
  expect(await program.exited).toBe(1);
}, 60_000);
