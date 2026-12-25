import { expect, test } from "bun:test";
import { cpSync } from "node:fs";
import { join } from "node:path";
import { newFolder } from "../folders.js";
import { ROOT, createGateway } from "../setup.js";

test("guri desktop says in one line how to build it, when nobody did", async () => {
  const guri = createGateway();
  const code = newFolder(); // a copy, which has nothing built
  for (const folder of ["src", "plugins"]) cpSync(join(ROOT, folder), join(code, folder), { recursive: true });
  const { stderr, exited } = Bun.spawn([process.execPath, join(code, "src", "main.js"), "desktop", "--dir", guri.dir], { stderr: "pipe" });
  expect(await exited).toBe(1);
  const lines = (await new Response(stderr).text()).trim().split("\n");
  expect(lines).toHaveLength(1);
  expect(lines[0]).toContain("cargo build --release --manifest-path");
});
