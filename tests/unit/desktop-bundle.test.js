import { expect, test } from "bun:test";
import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bundled } from "../../plugins/desktop/bundle.js";
import { newFolder } from "../folders.js";
import { ROOT } from "../setup.js";

test("a copy of the plugin opens the program that guri has, until it builds its own", async () => {
  const [data, root] = [newFolder(), newFolder()];
  cpSync(join(ROOT, "plugins", "desktop"), join(data, "plugins", "desktop"), { recursive: true });
  const { findProgram } = await import(join(data, "plugins", "desktop", "window.js"));
  const build = (at) => {
    mkdirSync(join(at, "dist", "desktop", "release"), { recursive: true });
    writeFileSync(join(at, "dist", "desktop", "release", "guri-desktop"), "");
    return join(at, "dist", "desktop", "release", "guri-desktop");
  };
  expect(findProgram(root)).toBeUndefined();
  const given = build(root);
  expect(findProgram(root)).toBe(given);
  expect(findProgram(root)).not.toBe(build(data));
  expect(findProgram(root)).toContain(data);
});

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
