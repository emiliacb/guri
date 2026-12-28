/** The images that a message has. */
import { element } from "./element.js";

const IMAGE_SIDE = 1568; // pixels, larger ones are reduced
const LARGEST = { width: 420, height: 320 }; // of one in a message
const STICKER = 160;
const KEPT = 100; // that are not asked for again

const addresses = new Map(); // of the ones that were asked for, by name

/** An <img> cannot send the token, and in an address it would be seen. */
async function ask(app, name) {
  const response = await fetch(`/images/${name}`, { headers: { authorization: `Bearer ${app.state.token}` } });
  if (!response.ok) throw new Error(`the gateway answered ${response.status}`);
  return URL.createObjectURL(await response.blob());
}

/** What an image has as its address here, until many others are asked for. An element that already loaded it still shows it then. */
export function addressOf(app, name) {
  const address = addresses.get(name) ?? ask(app, name).catch((error) => {
    addresses.delete(name);
    throw error;
  });
  addresses.delete(name); // the last one that was used goes last
  addresses.set(name, address);
  if (addresses.size > KEPT) {
    const [[oldest, old]] = addresses;
    addresses.delete(oldest);
    old.then(URL.revokeObjectURL, () => {});
  }
  return address;
}

const seen = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) continue;
    seen.unobserve(target);
    target.load();
  }
});

/** One of a message, which has its place before it arrives, and is only asked for when it comes into view. Without it there is its name. */
export function pictureNode(app, name, [width, height], { alt = "An image", instead = `[image ${name}]`, largest = LARGEST } = {}) {
  const image = Object.assign(element("img"), { alt, draggable: false }); // a drag selects the text
  const node = element("div", "picture", image);

  function fail() {
    addresses.delete(name);
    node.replaceWith(element("p", "", instead));
  }
  node.style.width = `${width * Math.min(1, largest.width / width, largest.height / height)}px`;
  node.style.aspectRatio = `${width} / ${height}`;
  image.onerror = fail;
  node.load = async () => {
    try { image.src = await addressOf(app, name); } catch { fail(); }
  };
  seen.observe(node);
  return node;
}

/** @param {string} text its name between colons */
export function stickerNode(app, text, file, side = STICKER) {
  const node = pictureNode(app, file, [side, side], { alt: `Sticker ${text}`, instead: text });
  node.className = "sticker";
  return node;
}

/** An image as POST /images takes it: reduced here when the browser can read it, and whole if not, for the gateway to do it. */
export async function imageData(file) {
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
