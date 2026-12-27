/** Where a screen that is a program of this computer leaves the files that a person downloads from the gateway. */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, parse } from "node:path";

const MOST_NAME = 120;

/** Somebody else chose the name, so it is only a name, and never one of a hidden file. */
function safeName(name) {
  const { name: first, ext } = parse(name.replace(/[/\\:\p{C}]/gu, "_").replace(/^[.\s]+/, ""));
  return [[...first].slice(0, MOST_NAME).join("") || "file", [...ext].slice(0, 20).join("")];
}

/**
 * Writes it in the folder Downloads, beside what is there with the same name.
 * @param {{ name: string, blob: Blob }} file
 * @returns {Promise<string>} where it is, for a person
 */
export async function saveDownload({ name, blob }) {
  const folder = join(homedir(), "Downloads");
  const bytes = Buffer.from(await blob.arrayBuffer());
  const [first, ext] = safeName(name);
  mkdirSync(folder, { recursive: true });
  for (let n = 0; ; n++) {
    const own = `${first}${n ? ` (${n})` : ""}${ext}`;
    const path = join(folder, own);
    try { writeFileSync(path, bytes, { flag: "wx", mode: 0o600 }); } catch (error) {
      if (error.code === "EEXIST") continue;
      throw error;
    }
    // As a browser marks it, so macOS asks before it opens a program.
    if (process.platform === "darwin") try { execFileSync("/usr/bin/xattr", ["-w", "com.apple.quarantine", `0081;${Math.floor(Date.now() / 1_000).toString(16)};guri;`, path], { stdio: "ignore" }); } catch {}
    return `~/Downloads/${own}`;
  }
}
