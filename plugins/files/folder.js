/**
 * The files that agents share while there is no bucket: in the folder `files` of the data, one folder for each person. Each file has another
 * one beside it, with its name and who shared it, which is written last: a file is there when that one is.
 */
import { randomBytes } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeSync } from "node:fs";
import { join } from "node:path";
import { placeOf } from "./owners.js";

const ALL = 2 * 2 ** 30; // of one person: an agent must not fill the disk of the gateway
const HALF_MS = 60 * 60_000; // since something was written last in what is not listed: after this it is of a share that ended with the gateway
const FACTS = ".json";
const HALF = ".half";

export const FOLDER = "files";
export const isId = (id) => /^[0-9a-f]{16}$/.test(id);

/** With a disk that is almost full, writeSync() writes only a part and does not fail. */
function writeWhole(file, bytes) {
  for (let at = 0; at < bytes.length;) {
    const written = writeSync(file, bytes, at);
    if (!written) throw new Error("the disk of the gateway is full");
    at += written;
  }
}

export function folderOf(who) {
  const folder = join(who.dir, FOLDER, placeOf(who));
  const names = () => { try { return readdirSync(folder); } catch { return []; } };
  const factsOf = (id) => { try { return JSON.parse(readFileSync(join(folder, id + FACTS), "utf8")); } catch { return undefined; } };
  const used = () => names().reduce((sum, name) => sum + (statSync(join(folder, name), { throwIfNoEntry: false })?.size ?? 0), 0);
  /** Takes away what is not listed, or nobody could, and it would count for ever. */
  function sweep() {
    const all = new Set(names());
    for (const name of all) {
      const age = Date.now() - (statSync(join(folder, name), { throwIfNoEntry: false })?.mtimeMs ?? Infinity);
      if ((name.endsWith(HALF) || (isId(name) && !all.has(name + FACTS))) && age > HALF_MS) rmSync(join(folder, name), { force: true });
    }
  }

  return {
    /** Newest first. */
    list: () => names().filter((name) => name.endsWith(FACTS)).flatMap((name) => {
      const id = name.slice(0, -FACTS.length);
      const facts = isId(id) && factsOf(id);
      return facts ? { id, ...facts } : [];
    }).sort((a, b) => b.at - a.at),
    /** @returns {{ name: string, path: string } | undefined} */
    find(id) {
      const facts = isId(id) && factsOf(id);
      return facts ? { name: facts.name, path: join(folder, id) } : undefined;
    },
    remove(id) {
      rmSync(join(folder, id + FACTS), { force: true });
      rmSync(join(folder, id), { force: true });
    },
    /** Keeps the bytes as they come, and nothing if they do not all come. @param {AsyncIterable<Buffer>} parts */
    async add({ name, bot }, parts) {
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      sweep();
      const id = randomBytes(8).toString("hex");
      const half = join(folder, id + HALF);
      const halfFacts = join(folder, id + FACTS + HALF);
      const file = openSync(half, "wx", 0o600);
      let size = 0;
      try {
        for await (const bytes of parts) {
          if (used() + bytes.length > ALL) throw Object.assign(new Error(`the files shared with a person cannot pass ${ALL / 2 ** 30} GB. They can stop sharing some first, in the Files tab`), { status: 400 });
          writeWhole(file, bytes);
          size += bytes.length;
        }
        renameSync(half, join(folder, id));
        const facts = openSync(halfFacts, "wx", 0o600);
        try { writeWhole(facts, Buffer.from(JSON.stringify({ name, bot, size, at: Date.now() }))); } finally { closeSync(facts); }
        renameSync(halfFacts, join(folder, id + FACTS));
      } catch (error) {
        for (const path of [half, halfFacts, join(folder, id)]) rmSync(path, { force: true });
        throw error;
      } finally { closeSync(file); }
    },
  };
}
