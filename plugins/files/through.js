/**
 * A copy of a computer that cannot reach the bucket: the gateway takes its parts from there, or hands them over, a piece each time, over the
 * connection that it has to run its programs. The parts are sealed there, as when the computer sends them by itself.
 */
const PIECE = 3 * 2 ** 20; // in base64 it has to fit in the 5 MB that a host can take for a program
const INDEX_MOST = 64 * 2 ** 20;
const SEALED = 2 ** 16; // what sealing a part can add to it

/** The most of a home that is copied so: the pass of the plugin ends after 15 minutes. */
export const LIMIT_THROUGH = 512 * 2 ** 20;

/** What machine.js has to give at a time, with its marks. */
export const MOST_CHARS = 2 * PIECE;

/** One part of the copy that is in the computer. Nothing that the computer says of it is believed: what comes is counted here. */
async function taken(machine, name, { size }, most) {
  const wrong = () => new Error("a part of the copy did not arrive whole");
  if (!Number.isInteger(size) || size < 0 || size > most) throw wrong();
  const pieces = [];
  for (let at = 0; at < size; at += PIECE) {
    const length = Math.min(PIECE, size - at);
    const { data } = await machine("take", { name, at, length });
    pieces.push(Buffer.from(String(data), "base64"));
    if (pieces.at(-1).length !== length) throw wrong();
  }
  return Buffer.concat(pieces);
}

/** Puts in the bucket the copy that the computer has just made, whose parts can be `part` long and no more than `most`. */
export async function takeCopy({ machine, write, done, pack, index, part, most }) {
  try {
    if (!Array.isArray(done.parts) || done.parts.length > most) throw new Error("the copy has more parts than it can have");
    for (const [n, one] of done.parts.entries()) await write(`${pack.name}/${n}`, await taken(machine, String(n), one, part + SEALED));
    await write(index, await taken(machine, "index", done.index, INDEX_MOST));
  } finally { await machine("leave", {}).catch(() => {}); }
}

/** Leaves in the computer the parts of a copy that it needs, before it brings it back. */
export async function handCopy({ machine, read, record, index, packs, skel }) {
  async function hand(name, bytes) {
    for (let at = 0; at < bytes.length; at += PIECE) await machine("hand", { name, at, data: Buffer.from(bytes.subarray(at, at + PIECE)).toString("base64") });
  }
  await hand("index", await read(index.name));
  const wants = new Set((await machine("wants", { record, skel })).wants);
  for (const [id, pack] of Object.entries(packs)) {
    for (let n = 0; n < pack.parts; n++) if (wants.has(`${id}-${n}`)) await hand(`${id}-${n}`, await read(`${pack.name}/${n}`));
  }
}
