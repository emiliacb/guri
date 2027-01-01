import { expect, test } from "bun:test";
import { join } from "node:path";
import { newFolder } from "../folders.js";
import { ROOT } from "../setup.js";

test.skipIf(!Bun.which("rustc") || process.platform === "win32")("the window prepares its Linux in Windows, and never deletes one with data", () => {
  const program = join(newFolder(), "wsl");
  const run = (...args) => {
    const { exitCode, stdout, stderr } = Bun.spawnSync(args, { stdout: "pipe", stderr: "pipe" });
    expect(exitCode, `${stdout}${stderr}`).toBe(0);
  };
  run("rustc", "--edition", "2024", "--test", join(ROOT, "tests", "unit", "wsl.rs"), "-o", program);
  run(program, "--test-threads=1"); // a program that was just written cannot open while another thread starts one
}, 60_000);
