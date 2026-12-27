/**
 * The files that agents share while there is no bucket: in the folder `files` of the data, one folder for each person. Each file has another
 * one beside it, with its name and who shared it, which is written last: a file is there when that one is.
 */
import { randomBytes } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeSync } from "node:fs";
import { join } from "node:path";
import { placeOf } from "./owners.js";

const ALL = 2 * 2 ** 30; // of one person: an agent must not fill the disk of the gateway
const HALF_MS = 60 * 60_000; // what is half written after this is of a share that ended with the gateway
const FACTS = ".json";
const HALF = ".half";

export const FOLDER = "files";
export const isId = (id) => /^[0-9a-f]{16}$/.test(id);

export function folderOf(who) {
  const folder = join(who.dir, FOLDER, placeOf(who));
  const names = () => { try { return readdirSync(folder); } catch { return []; } };
  const factsOf = (id) => { try { return JSON.parse(readFileSync(join(folder, id + FACTS), "utf8")); } catch { return undefined; } };
  const used = () => names().reduce((sum, name) => sum + (statSync(join(folder, name), { throwIfNoEntry: false })?.size ?? 0), 0);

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
      for (const old of names()) if (old.endsWith(HALF) && Date.now() - (statSync(join(folder, old), { throwIfNoEntry: false })?.mtimeMs ?? Infinity) > HALF_MS) rmSync(join(folder, old), { force: true });
      const id = randomBytes(8).toString("hex");
      const half = join(folder, id + HALF);
      const file = openSync(half, "wx", 0o600);
      let size = 0;
      try {
        for await (const bytes of parts) {
          if (used() + bytes.length > ALL) throw Object.assign(new Error(`the files shared with a person cannot pass ${ALL / 2 ** 30} GB. They can stop sharing some first, in the Files tab`), { status: 400 });
          writeSync(file, bytes);
          size += bytes.length;
        }
        renameSync(half, join(folder, id));
        const facts = openSync(join(folder, id + FACTS), "wx", 0o600);
        try { writeSync(facts, JSON.stringify({ name, bot, size, at: Date.now() })); } finally { closeSync(facts); }
      } finally {
        closeSync(file);
        rmSync(half, { force: true });
      }
    },
  };
}
