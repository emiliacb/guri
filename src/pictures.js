/**
 * The picture that somebody chose instead of their little animal. It is one more file of the folder of the images, which the gateway
 * always writes again from its pixels, so nothing else that was in what came is kept.
 */
import { Fatal } from "./db.js";
import { MAX_IMAGE, saveImage } from "./gateway.js";
import { MAX_SIDE, imageOf, readPixels, stillOf } from "./stickers.js";

const SIDE = 256; // pixels
const LONGEST = 16; // times longer than wide, at most: all of it is in memory before it is cut

/** The square in the middle. Bun cannot cut an image, and in a PNG each row is written from the one over it, so all of them are read. */
async function middleOf(image) {
  const { width, height, pixels } = await readPixels(image);
  const row = width * 4 + 1;
  const [left, top] = [(width - SIDE) >> 1, (height - SIDE) >> 1];
  const square = Buffer.alloc(SIDE * (SIDE * 4 + 1));
  let over = Buffer.alloc(row);
  for (let y = 0; y < top + SIDE; y++) {
    const line = pixels.subarray(y * row, (y + 1) * row);
    for (let x = 1; x < row; x++) {
      const [a, b, c] = [x > 4 ? line[x - 4] : 0, over[x], x > 4 ? over[x - 4] : 0];
      const [pa, pb, pc] = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)];
      line[x] += [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][line[0]];
    }
    if (y >= top) line.copy(square, (y - top) * (SIDE * 4 + 1) + 1, 1 + left * 4, 1 + (left + SIDE) * 4);
    over = line;
  }
  return imageOf(SIDE, SIDE, square);
}

/**
 * @param {string} folder of the images
 * @param {string} data any image, in base64
 * @returns {Promise<string>} the name of its file
 */
export async function savePicture(folder, data) {
  const wrong = (why) => new Fatal(`that cannot be a picture: ${why}`, 400);
  const given = Buffer.from(String(data), "base64");
  if (given.length > MAX_IMAGE) throw wrong(`it has more than ${MAX_IMAGE / 1024 ** 2} MB`);
  try {
    const image = new Bun.Image(stillOf(given), { maxPixels: MAX_SIDE ** 2 });
    const { width, height } = await image.metadata();
    if (Math.max(width, height) > LONGEST * Math.min(width, height)) throw new Error("it is too long");
    const [w, h] = [width, height].map((side) => Math.max(SIDE, Math.round(side * SIDE / Math.min(width, height))));
    return saveImage(folder, await (await middleOf(image.resize(w, h, { fit: "fill" }))).webp({ quality: 85 }).bytes(), "webp");
  } catch ({ code, message }) { throw wrong(code === "ERR_IMAGE_TOO_MANY_PIXELS" ? `it has more pixels than ${MAX_SIDE} x ${MAX_SIDE}` : message); }
}
