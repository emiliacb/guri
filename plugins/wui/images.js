/** The images that a message has. */
import { element } from "./element.js";

const IMAGE_SIDE = 1568; // pixels, larger ones are reduced

/** An image as POST /images takes it: reduced here when the browser can read it, and whole if not, for the gateway to do it. */
async function imageData(file) {
  let reduced;
  try {
    const picture = await createImageBitmap(file);
    const scale = Math.min(1, IMAGE_SIDE / Math.max(picture.width, picture.height));
    const canvas = Object.assign(element("canvas"), { width: Math.round(picture.width * scale), height: Math.round(picture.height * scale) });
    const context = canvas.getContext("2d");
    context.fillStyle = "#fff"; // a JPEG has nothing transparent
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);
    reduced = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  } catch {}
  return new Uint8Array(await (reduced ?? file).arrayBuffer()).toBase64();
}

/**
 * @param {File[]} files
 * @param {(data: string) => Promise<string>} attach saves one, in base64, and returns its mark
 */
export async function attachImages(files, attach) {
  const marks = [];
  for (const file of files) marks.push(`${await attach(await imageData(file))} `);
  return marks.join("");
}
