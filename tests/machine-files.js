/** What the machine of the agents is made of, kept from one run of the tests to the next. */
import { cpSync, mkdirSync, readlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { programsOf } from "../src/guri.js";
import { Plugins } from "../src/plugins.js";
import { newFolder } from "./folders.js";

const KEPT = join(tmpdir(), "guri-machine-tests");

/** Whether this computer can make the machine. */
export const isHere = !(await import("../plugins/machine/linux.js")).lacks();
export const PROGRAMS = programsOf({ plugins: new Plugins(newFolder()) });

/** Leaves it in a folder of data, where the machine looks for it before it downloads it. */
export async function giveFiles(dir) {
  const { downloads, getAll } = await import("../plugins/machine/downloads.js");
  await getAll(downloads(PROGRAMS), KEPT);
  mkdirSync(join(dir, "machine"), { recursive: true });
  cpSync(KEPT, join(dir, "machine", "downloads"), { recursive: true });
}

/** The programs that have the machine of a folder of data open, as pgrep says them. */
export function helpersOf(dir) {
  const pgrep = (text) => Bun.spawnSync(["/usr/bin/pgrep", "-f", text]).stdout.toString().trim();
  if (process.platform === "darwin") return pgrep(join(dir, "machine", "helper-"));
  return pgrep("machine/relay.js").split("\n").filter((pid) => { // its paths are from the folder where it runs
    try { return readlinkSync(`/proc/${pid}/cwd`) === join(dir, "machine"); } catch { return false; }
  }).join("\n");
}
