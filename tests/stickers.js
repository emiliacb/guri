/** Pictures drawn here, for the tests of the stickers. */
import { deflateSync } from "node:zlib";

/** A PNG with a disc of a color, and nothing behind it. @returns {Buffer} */
export function discOf(width, height, color = [217, 119, 87]) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(Bun.hash.crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 6, 0, 0, 0]);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  const rows = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const inside = ((x + 0.5) / width - 0.5) ** 2 + ((y + 0.5) / height - 0.5) ** 2 < 0.25;
    if (inside) rows.set([...color, 255], y * (width * 4 + 1) + 1 + x * 4);
  }
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

/** A WebP that moves, with the same picture in its two frames. */
export async function movingOf(png) {
  const { width, height } = await new Bun.Image(png).metadata();
  const file = Buffer.from(await new Bun.Image(png).webp().bytes());
  const frame = [];
  for (let at = 12; at < file.length; at += 8 + file.readUInt32LE(at + 4) + file.readUInt32LE(at + 4) % 2) if (/^(ALPH|VP8 |VP8L)/.test(file.toString("latin1", at, at + 4))) frame.push(file.subarray(at, at + 8 + file.readUInt32LE(at + 4) + file.readUInt32LE(at + 4) % 2));
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.write(type);
    head.writeUInt32LE(data.length, 4);
    return Buffer.concat([head, data]);
  };
  const [size, place] = [Buffer.alloc(10), Buffer.alloc(16)];
  size[0] = 0x12;
  size.writeUIntLE(width - 1, 4, 3);
  size.writeUIntLE(height - 1, 7, 3);
  place.writeUIntLE(width - 1, 6, 3);
  place.writeUIntLE(height - 1, 9, 3);
  place[12] = 100;
  const one = chunk("ANMF", Buffer.concat([place, ...frame]));
  return chunk("RIFF", Buffer.concat([Buffer.from("WEBP"), chunk("VP8X", size), chunk("ANIM", Buffer.alloc(6)), one, one]));
}
