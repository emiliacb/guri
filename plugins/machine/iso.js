/** Writes the disc that a new Linux installs from: ISO 9660 with all its files in one folder, and only what Linux reads of it. */
import { createReadStream, createWriteStream, statSync, writeFileSync } from "node:fs";
import { pipeline } from "node:stream/promises";

const SECTOR = 2_048;
const FOLDER = 18; // the sector where the folder begins, after the sixteen that are free and two that say what is there
const sectors = (bytes) => Math.ceil(bytes / SECTOR);

/** A number as this format wants it: with its last byte first, and again with it last. */
function both(to, at, value, size) {
  to.writeUIntLE(value, at, size);
  to.writeUIntBE(value, at + size, size);
}

function entry(name, sector, bytes, isFolder) {
  const one = Buffer.alloc(33 + name.length + (name.length + 1) % 2);
  one[0] = one.length;
  both(one, 2, sector, 4);
  both(one, 10, bytes, 4);
  one[25] = isFolder ? 2 : 0;
  both(one, 28, 1, 2);
  one[32] = name.length;
  one.write(name, 33, "latin1");
  return one;
}

/** @param {string} path @param {string} label @param {Record<string, string>} files where each one is, by its name there */
export async function writeDisc(path, label, files) {
  const all = Object.entries(files).map(([name, from]) => ({ name, from, bytes: statSync(from).size }));
  const place = (folderBytes) => {
    let next = FOLDER + sectors(folderBytes);
    const entries = [entry("\0", FOLDER, folderBytes, true), entry("\x01", FOLDER, folderBytes, true)];
    for (const one of all) {
      one.sector = next;
      entries.push(entry(one.name, next, one.bytes, false));
      next += sectors(one.bytes);
    }
    const parts = [];
    let used = 0;
    for (const one of entries) {
      const left = SECTOR - used % SECTOR;
      if (one.length > left) { // none can be in two sectors
        parts.push(Buffer.alloc(left));
        used += left;
      }
      parts.push(one);
      used += one.length;
    }
    return { end: next, folder: Buffer.concat(parts, sectors(used) * SECTOR) };
  };
  const { folder, end } = place(place(0).folder.length);

  const head = Buffer.alloc(SECTOR * 2);
  for (const [at, kind] of [[0, 1], [SECTOR, 255]]) head.write(`${String.fromCharCode(kind)}CD001\x01`, at, "latin1");
  head.fill(" ", 8, 72);
  head.write(label, 40);
  both(head, 80, end, 4);
  for (const at of [120, 124]) both(head, at, 1, 2);
  both(head, 128, SECTOR, 2);
  entry("\0", FOLDER, folder.length, true).copy(head, 156);
  head[881] = 1;
  writeFileSync(path, Buffer.concat([Buffer.alloc(SECTOR * 16), head, folder]), { mode: 0o600 });
  for (const { from, sector } of all) await pipeline(createReadStream(from), createWriteStream(path, { flags: "r+", start: sector * SECTOR }));
  await pipeline([Buffer.alloc(SECTOR)], createWriteStream(path, { flags: "r+", start: end * SECTOR })); // so the last sector is whole
}
