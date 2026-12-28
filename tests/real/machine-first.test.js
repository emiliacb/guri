/** The first start of the Linux machine, with the gateway closed in the middle. What it leaves has to be a machine that starts again. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newFolder } from "../folders.js";
import { PROGRAMS, giveFiles, helpersOf } from "../machine-files.js";
import { ROOT, createData, until } from "../setup.js";

const on = test.skipIf(process.platform !== "darwin" || process.arch !== "arm64");
const dirs = [];
let machine;
let opener;
beforeAll(async () => {
  machine = await import("../../plugins/machine/machine.js");
  machine.LINUX.idleSeconds = 5;
  opener = join(newFolder(), "open.js");
  writeFileSync(opener, `import ${JSON.stringify(join(ROOT, "tests", "setup.js"))};
    const { LINUX } = await import(${JSON.stringify(join(ROOT, "plugins", "machine", "linux.js"))});
    await LINUX.open(process.argv[2], (text) => console.log(text), ${JSON.stringify(PROGRAMS)});`);
});
afterAll(async () => { for (const dir of dirs) await machine.reset({ copy: newFolder() }, { dir }); }, 60_000);

const runs = async (dir, script) => (await machine.run({ command: ["/bin/bash", "-c", script], seconds: 30 }, { dir, bot: "guri", channel: 1, person: "emilia", call: async (path) => path === "agent/programs" ? PROGRAMS : undefined })).output.trim();

/** Opens it from another program, which dies some time after it says something. */
async function dies(dir, text, ms) {
  const first = Bun.spawn([process.execPath, opener, dir], { stdout: "pipe", stderr: "inherit" });
  let said = "";
  void (async () => { for await (const part of first.stdout) said += new TextDecoder().decode(part); })();
  await until(() => said.includes(text), () => `it says ${text}: ${said}`, 60_000);
  await Bun.sleep(ms);
  first.kill("SIGKILL");
  await first.exited;
}

for (const [when, text, ms] of [["its disk is made", "making the disk", 1_500], ["its program is opened", "for the first time", 0], ["its Linux starts", "for the first time", 4_000]]) on(`a gateway that dies while ${when} leaves a machine that starts again`, async () => {
  const dir = createData();
  dirs.push(dir);
  await giveFiles(dir);
  await dies(dir, text, ms);
  expect(await runs(dir, "echo kept > ~/kept; uname")).toBe("Linux");
  const files = readdirSync(join(dir, "machine"));
  expect(files.filter((name) => name.startsWith("system-"))).toHaveLength(1);
  expect(files.filter((name) => /^(fresh|seed|making)/.test(name))).toEqual([]);
  await until(() => !helpersOf(dir), "it turns off", 90_000);
  expect(await runs(dir, "cat ~/kept")).toBe("kept"); // from the disk that was kept
  await until(() => !helpersOf(dir), "it turns off again", 90_000);
}, 400_000);
