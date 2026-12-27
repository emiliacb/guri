import { expect, test } from "bun:test";
import { copyFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { bundled } from "../../plugins/desktop/bundle.js";
import { newFolder } from "../folders.js";

test.skipIf(process.platform !== "darwin")("the program is put once in a signed app", () => {
  const program = join(newFolder(), "guri-desktop");
  copyFileSync("/usr/bin/true", program);
  const inside = bundled(program);
  expect(inside).toEndWith("guri.app/Contents/MacOS/guri-desktop");
  const app = inside.split("/Contents")[0];
  expect(readFileSync(join(app, "Contents", "Info.plist"), "utf8")).toContain("<string>guri-desktop</string>");
  expect(Bun.spawnSync(["/usr/bin/codesign", "--verify", "--strict", app]).exitCode).toBe(0);
  expect(Bun.spawnSync([inside]).exitCode).toBe(0);
  expect(bundled(program)).toBe(inside);
}, 60_000); // macOS checks a program that is new, and that is slow in a busy computer
