/**
 * A picture as the screens get it: made again here and small, so nothing of the file that a site sent goes on, but a GIF that moves,
 * one in SVG, and one in AVIF where the system of the gateway cannot read it.
 */
const PIXELS = 40_000_000;
const MOVING = 4 * 1024 * 1024; // a larger GIF does not move: all of them are kept and sent whole
const WHOLE = 1024 * 1024; // of the others that go as they are

/** One in SVG stays as it is: a screen only draws it as a picture, where no script runs and nothing else is loaded. */
function vectorOf(body) {
  const [root] = body.length > WHOLE ? [] : body.toString("utf8").match(/<svg\b[^<>]*>/i) ?? []; // without < in it, or many that never end would take minutes
  if (!root) throw new Error("it is not a picture");
  const number = (name) => Number(root.match(new RegExp(`\\s${name}=["']\\s*([\\d.]+)(?:px)?\\s*["']`))?.[1]);
  const [, , wide, high] = root.match(/\sviewBox=["']([^"']+)["']/)?.[1].trim().split(/[\s,]+/).map(Number) ?? [];
  const [width, height] = [number("width") || wide, number("height") || high];
  return { type: "image/svg+xml", data: body.toString("base64"), ...(width > 0 && height > 0 && { width, height }) };
}

/** One in AVIF, where nothing here reads it: only a Mac has what does, and every browser. */
function wholeOf(body) {
  const sizes = [...body.toString("latin1").matchAll(/ispe/g)].map(({ index }) => body.readUInt32BE(index + 8) * body.readUInt32BE(index + 12)); // the whole picture and each of its parts say theirs
  if (body.length > WHOLE || !sizes.length || Math.max(...sizes) > PIXELS) throw new Error("it is too large");
  return { type: "image/avif", data: body.toString("base64") };
}

/**
 * @param {boolean} [moves] a GIF goes as it is, with one of its pictures in `still`
 * @returns {Promise<{ type: string, data: string, still?: string, width?: number, height?: number }>} in base64
 */
export async function pictureOf(type, body, largest, moves) {
  if (type.startsWith("image/svg")) return vectorOf(body);
  const image = new Bun.Image(body);
  let read;
  try { read = await image.metadata(); } catch (error) {
    if (error.code === "ERR_IMAGE_FORMAT_UNSUPPORTED" && body.toString("latin1", 4, 12) === "ftypavif") return wholeOf(body);
    throw error;
  }
  const { width, height, format } = read;
  if (width * height > PIXELS) throw new Error("it is too large");
  const scale = Math.min(1, largest / Math.max(width, height));
  const size = [width, height].map((side) => Math.max(1, Math.round(side * scale)));
  const still = Buffer.from(await image.resize(...size).webp({ quality: 82 }).bytes()).toString("base64");
  const sides = { width: size[0], height: size[1] };
  return moves && format === "gif" && body.length <= MOVING ? { type: "image/gif", data: body.toString("base64"), still, ...sides } : { type: "image/webp", data: still, ...sides };
}
