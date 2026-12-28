/** The folders of the tests. They go away when the tests end, and the ones of a run that was cut go away when the next one starts. */
import { afterAll } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isMainThread } from "node:worker_threads";

const NAME = "guri-test-";
const mine = join(tmpdir(), NAME + process.pid);

function isOver(pid) {
  try { return !process.kill(pid, 0); } catch (error) { return error.code === "ESRCH"; }
}

function remove(folder) {
  try { rmSync(folder, { recursive: true, force: true, maxRetries: 3 }); } catch {} // a program that is still closing can write there, and the next run removes it
}

for (const name of readdirSync(tmpdir())) {
  const pid = name.startsWith(NAME) && Number(name.slice(NAME.length));
  if (pid && isOver(pid)) remove(join(tmpdir(), name));
}
const end = () => remove(mine);
try {
  afterAll(end); // bunfig.toml loads this file before the tests, so it is after the last one
} catch { // tests/same/run.js is no test, and its workers have the same folder
  if (isMainThread) process.on("exit", end);
}

/** A new folder that is empty. */
export function newFolder() {
  mkdirSync(mine, { recursive: true });
  return mkdtempSync(join(mine, "f-")); // short, because the path of a socket fits in 104 characters
}
