/** Where a screen that is a program of this computer leaves the files that a person downloads from the gateway. */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, parse } from "node:path";

const MOST_NAME = 200; // bytes in UTF-8, of the 255 that a disk takes
const MOST_EXT = 40;
const letters = new Intl.Segmenter();

/** As many whole letters as fit, also the ones that are made of several characters. */
function cutTo(text, most) {
  let kept = "";
  for (const { segment } of letters.segment(text)) {
    if (Buffer.byteLength(kept + segment) > most) break;
    kept += segment;
  }
  return kept;
}

/** U+200D joins the parts of some emoji. Somebody else chose the name, so it is only a name, that Windows takes too, and never one of a hidden file. The `n` is for one that is taken. */
export function safeName(name, n = 0) {
  const { name: first, ext } = parse(name.replace(/[/\\:*?"<>|]|(?!\u{200d})\p{C}/gu, "_").replace(/^[.\s]+/, ""));
  const end = `${n ? ` (${n})` : ""}${cutTo(ext, MOST_EXT)}`;
  return `${cutTo(first, MOST_NAME - Buffer.byteLength(end)) || "file"}${end}`;
}

/**
 * Writes it in the folder Downloads, beside what is there with the same name.
 * @param {{ name: string, blob: Blob }} file
 * @returns {Promise<string>} where it is, for a person
 */
export async function saveDownload({ name, blob }) {
  const folder = join(homedir(), "Downloads");
  const bytes = Buffer.from(await blob.arrayBuffer());
  mkdirSync(folder, { recursive: true });
  for (let n = 0; ; n++) {
    const own = safeName(name, n);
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
