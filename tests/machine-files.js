/** What the machine of the agents is made of, kept from one run of the tests to the next. */
import { cpSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { programsOf } from "../src/guri.js";
import { Plugins } from "../src/plugins.js";
import { newFolder } from "./folders.js";

const KEPT = join(tmpdir(), "guri-machine-tests");

export const PROGRAMS = programsOf({ plugins: new Plugins(newFolder()) });

/** Leaves it in a folder of data, where the machine looks for it before it downloads it. */
export async function giveFiles(dir) {
  const { downloads, getAll } = await import("../plugins/machine/downloads.js");
  await getAll(downloads(PROGRAMS), KEPT);
  mkdirSync(join(dir, "machine"), { recursive: true });
  cpSync(KEPT, join(dir, "machine", "downloads"), { recursive: true });
}

/** The programs that have the machine of a folder of data open, as pgrep says them. */
export const helpersOf = (dir) => Bun.spawnSync(["/usr/bin/pgrep", "-f", join(dir, "machine", "helper-")]).stdout.toString().trim();
