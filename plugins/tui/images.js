/** The images that are pasted, or dropped on the terminal. */
import { existsSync } from "node:fs";
import { homedir } from "node:os";

/** The images in a paste that is only paths, as a terminal writes the files dropped on it. Otherwise none. */
function imagePaths(text) {
  const isImage = (path) => /^\/.*\.(png|jpe?g|gif|webp|heic|tiff?|bmp)$/i.test(path) && existsSync(path);
  const full = (path) => {
    try { return path.startsWith("file://") ? decodeURIComponent(path.slice(7)) : path.replace(/^~(?=\/)/, homedir()); } catch { return path; }
  };
  const whole = full(text.trim());
  if (isImage(whole)) return [whole];

  // Only a plain space separates: the names of the screenshots of macOS have other kinds.
  const words = [...text.matchAll(/'([^']*)'|"([^"]*)"|((?:\\.|[^ \n\uE000\\])+)/g)];
  const paths = words.map(([, single, double, bare]) => full(single ?? double ?? bare.replace(/\\(.)/g, "$1")));
  return paths.every(isImage) ? paths : [];
}

/**
 * The marks of the images in a paste, or its text. An empty one is what a terminal sends when the clipboard has no text.
 * @param {string} text
 * @param {(path?: string) => Promise<string>} attach saves the image of a file, or the one in the clipboard, and returns its mark
 */
export async function attachImages(text, attach) {
  const marks = [];
  for (const path of text ? imagePaths(text) : [undefined]) marks.push(`${await attach(path)} `);
  return marks.join("") || text;
}
