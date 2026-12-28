/** The pixels of a picture, and how far two of its shapes are along a corner. */
import { inflateSync } from "node:zlib";

/** The pixels of a PNG of 8 bits. */
export function pixelsOf(png) {
  const parts = [];
  let [width, height, size] = [0, 0, 0];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    const type = png.toString("latin1", at + 4, at + 8);
    const data = png.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") [width, height, size] = [data.readUInt32BE(0), data.readUInt32BE(4), data[9] === 6 ? 4 : 3];
    if (type === "IDAT") parts.push(data);
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const line = width * size;
  const out = Buffer.alloc(line * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < line; x++) {
    const [left, up, both] = [x < size ? 0 : out[y * line + x - size], y ? out[(y - 1) * line + x] : 0, y && x >= size ? out[(y - 1) * line + x - size] : 0];
    const [toLeft, toUp, toBoth] = [left, up, both].map((one) => Math.abs(left + up - both - one));
    const guess = [0, left, up, (left + up) >> 1, toLeft <= toUp && toLeft <= toBoth ? left : toUp <= toBoth ? up : both][raw[y * (line + 1)]];
    out[y * line + x] = raw[y * (line + 1) + 1 + x] + guess;
  }
  return { width, height, at: (x, y) => out.subarray(y * line + x * size, y * line + x * size + 3) };
}

/**
 * The least and the most that there is from the edge of the red shape to the green one, in points, in the corner that the picture has.
 * @param {Buffer} png
 * @param {number} scale how many pixels a point has
 */
export function gapOf(png, scale) {
  const { width, height, at } = pixelsOf(png);
  const isRed = (x, y) => { const [r, g] = at(x, y); return r > 127 && g < 128; };
  const isGreen = (x, y) => { const [r, g] = at(x, y); return g > 127 && r < 128; };
  const [reds, greens] = [[], []];
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const near = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]];
    if (isRed(x, y) && near.some(([a, b]) => !isRed(a, b))) reds.push([x, y]);
    if (isGreen(x, y) && near.some(([a, b]) => !isGreen(a, b))) greens.push([x, y]);
  }
  const gaps = reds.map(([x, y]) => (Math.min(...greens.map(([a, b]) => Math.hypot(a - x, b - y))) - 1) / scale);
  return [Math.min(...gaps), Math.max(...gaps)];
}
