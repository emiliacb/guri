/** Opens an image of Debian in the format of QEMU, without QEMU: the program that made it only writes whole clusters, empty ones and the ones that zlib made smaller. */
import { open } from "node:fs/promises";
import { promisify } from "node:util";
import { constants, inflateRaw } from "node:zlib";

const inflate = promisify(inflateRaw);
const AT = 0x00fffffffffffe00n; // of an entry, where its cluster is
const SMALLER = 1n << 62n;
const AT_ONCE = 32;

/** Leaves in `to` the disk that is in `from`. What is empty in it takes no room. */
export async function unpack(from, to) {
  await using image = await open(from);
  await using disk = await open(to, "w", 0o600);
  const read = async (at, size) => (await image.read(Buffer.alloc(size), 0, size, Number(at))).buffer;
  const head = await read(0, 104);
  const isKnown = head.toString("latin1", 0, 4) === "QFI\xfb" && head.readUInt32BE(4) === 3 && !head.readBigUInt64BE(8) && !head.readUInt32BE(32) && !head.readBigUInt64BE(72); // no other disk under it, not encrypted, and nothing that only a newer QEMU knows
  if (!isKnown) throw new Error("the image of Linux is not of a kind that guri knows");
  const bits = head.readUInt32BE(20);
  const size = 1 << bits;
  const offsetBits = BigInt(62 - (bits - 8));
  await disk.truncate(Number(head.readBigUInt64BE(24)));

  async function cluster(entry) {
    if (!(entry & SMALLER)) return entry & AT && !(entry & 1n) ? read(entry & AT, size) : undefined;
    const at = entry & ((1n << offsetBits) - 1n);
    const sectors = Number((entry & (SMALLER - 1n)) >> offsetBits) + 1;
    return inflate(await read(at, sectors * 512 - Number(at & 511n)), { finishFlush: constants.Z_SYNC_FLUSH }); // what comes after it in its last sector is of another one
  }
  const tables = await read(head.readBigUInt64BE(40), head.readUInt32BE(36) * 8);
  for (let i = 0; i < tables.length; i += 8) {
    const table = tables.readBigUInt64BE(i) & AT;
    if (!table) continue;
    const entries = await read(table, size);
    for (let j = 0; j < size; j += 8 * AT_ONCE) await Promise.all(Array.from({ length: AT_ONCE }, async (_, n) => {
      const at = j + n * 8;
      const data = await cluster(entries.readBigUInt64BE(at));
      if (data?.some(Boolean)) await disk.write(data, 0, data.length, (i * size / 8 + at) / 8 * size);
    }));
  }
}
