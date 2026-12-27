/** A picture as the screens get it: made again here and small, so nothing of the file that a site sent goes on. */
const PIXELS = 40_000_000;
const VECTOR = 1024 * 1024;

/** One in SVG stays as it is: a screen only draws it as a picture, where no script runs and nothing else is loaded. */
function vectorOf(body) {
  const [root] = body.length > VECTOR ? [] : body.toString("utf8").match(/<svg\b[^<>]*>/i) ?? []; // without < in it, or many that never end would take minutes
  if (!root) throw new Error("it is not a picture");
  const number = (name) => Number(root.match(new RegExp(`\\s${name}=["']\\s*([\\d.]+)(?:px)?\\s*["']`))?.[1]);
  const [, , wide, high] = root.match(/\sviewBox=["']([^"']+)["']/)?.[1].trim().split(/[\s,]+/).map(Number) ?? [];
  const [width, height] = [number("width") || wide, number("height") || high];
  return { type: "image/svg+xml", data: body.toString("base64"), ...(width > 0 && height > 0 && { width, height }) };
}

/** @returns {Promise<{ type: string, data: string, width?: number, height?: number }>} in base64 */
export async function pictureOf(type, body, largest) {
  if (type.startsWith("image/svg")) return vectorOf(body);
  const image = new Bun.Image(body);
  const { width, height } = await image.metadata();
  if (width * height > PIXELS) throw new Error("it is too large");
  const scale = Math.min(1, largest / Math.max(width, height));
  const size = [width, height].map((side) => Math.max(1, Math.round(side * scale)));
  const data = await image.resize(...size).webp({ quality: 82 }).bytes();
  return { type: "image/webp", data: Buffer.from(data).toString("base64"), width: size[0], height: size[1] };
}
