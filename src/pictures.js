/**
 * The picture that somebody chose instead of their little animal, or of the icon of a channel. It is one more file of the folder of the images, which the gateway
 * always writes again from its pixels, so nothing else that was in what came is kept.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { EMPTY, Fatal } from "./db.js";
import { IMAGE_SIDE, MAX_IMAGE, saveImage } from "./gateway.js";
import { seenBy } from "./rows.js";
import { MAX_SIDE, imageOf, readPixels, stillOf } from "./stickers.js";
import { viewOf } from "./view.js";

const IMAGE = /^[0-9a-f]{16}\.(jpg|webp)$/;
const SIDE = 256; // pixels
const MOST = 50_000_000; // pixels of a JPEG that a message brings, as the largest photo of a phone. Bun reads one already small, in 50 MB, and the rest whole, so those have MAX_SIDE
const LONGEST = 16; // times longer than wide, at most: all of it is in memory before it is cut

const isJpeg = (bytes) => bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));

/** Paints what is transparent over white, as the page does, because a JPEG would have it in black. */
async function onWhite(image) {
  const { width, height, pixels } = await readPixels(image);
  for (let y = 0, at = 1; y < height; y++, at++) {
    for (let x = 0; x < width; x++, at += 4) {
      const alpha = pixels[at + 3];
      for (let i = at; i < at + 3; i++) pixels[i] = 255 + (pixels[i] - 255) * alpha / 255;
      pixels[at + 3] = 255;
    }
  }
  return imageOf(width, height, pixels);
}

async function reduce(bytes) {
  try {
    const image = new Bun.Image(stillOf(bytes), { maxPixels: isJpeg(bytes) ? MOST : MAX_SIDE ** 2 }).resize(IMAGE_SIDE, IMAGE_SIDE, { fit: "inside", withoutEnlargement: true });
    return await (isJpeg(bytes) ? image : await onWhite(image)).jpeg({ quality: 85 }).bytes();
  } catch ({ message }) { throw new Fatal(`that image cannot be read: ${message}`, 400); }
}

let turn = Promise.resolve(); // one is reduced at a time, because two large ones do not fit in the memory of a small server

/**
 * Saves an image that a request brings. Where it was attached reduces it when it can, and otherwise it is done here.
 * @param {string} folder where the images are
 * @param {string} data in base64
 * @returns {Promise<string>} the mark that names it in a message
 */
export async function keep(folder, data) {
  let bytes = Buffer.from(String(data), "base64");
  if (bytes.length > MAX_IMAGE || !isJpeg(bytes)) {
    const reduced = turn.then(() => reduce(bytes));
    turn = reduced.catch(() => {});
    bytes = await reduced;
  }
  return `[image ${saveImage(folder, bytes, "jpg")}]`;
}

/** The square in the middle. Bun cannot cut an image. */
async function middleOf(image) {
  const { width, height, pixels } = await readPixels(image);
  const [left, top] = [(width - SIDE) >> 1, (height - SIDE) >> 1];
  const square = Buffer.alloc(SIDE * (SIDE * 4 + 1));
  for (let y = 0; y < SIDE; y++) pixels.copy(square, y * (SIDE * 4 + 1) + 1, (top + y) * (width * 4 + 1) + 1 + left * 4, (top + y) * (width * 4 + 1) + 1 + (left + SIDE) * 4);
  return imageOf(SIDE, SIDE, square);
}

/**
 * @param {string} folder of the images
 * @param {string} data any image, in base64
 * @returns {Promise<string>} the name of its file
 */
async function savePicture(folder, data) {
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

/**
 * What is kept of the `picture` that is given for somebody or for a channel: its file, or nothing for the little animal or the icon.
 * @param {string} [picture] the bytes of an image, in base64, or -
 */
export async function pictureFor(guri, picture) {
  if (picture === "") throw new Fatal(EMPTY, 400);
  return picture === "-" ? "" : picture && savePicture(guri.images, picture);
}

/** A channel inside another one is seen without an icon, a private conversation has the face of who it is with, and what a view keeps has the icon of the view. */
export function needPictured(guri, path, person) {
  if (!guri.can({ person }, "member")) throw new Fatal("only a member can change the picture of a channel", 403);
  if (path.includes("/") || viewOf(guri.views(), `#${path}`)) throw new Fatal(`${path} cannot have a picture: only a channel that is not inside another one can`, 400);
}

/** The paths of the images, which createPaths() adds to the others. */
export const picturesPaths = (guri) => ({
  "POST /images": { by: "guest", params: ["data"], help: "save an image, in base64, and get the mark that names it in a message. It is reduced here if it was not where it was attached", run: ({ data }) => keep(guri.images, data) },
  "GET /images/:name": {
    by: "guest", params: ["name"], help: "an image that a message that you can read names, a sticker that it has or that is yours, or the picture of somebody or of a channel that you can read",
    run({ name }, { person }) {
      const its = seenBy(guri, person);
      const seen = () => [...its.rows.agent, ...its.rows.channel].some(({ picture }) => picture === name) || guri.stickers.has(person, name) || its.search(`[image ${name}]`, { most: 1 }).length || its.messages("m.content ->> '$.sticker' IS NOT NULL").some(({ content }) => content.sticker === name);
      if (!IMAGE.test(name) || !existsSync(join(guri.images, name)) || !seen()) throw new Fatal("there is no image with that name", 404);
      return Bun.file(join(guri.images, name));
    },
  },
});
