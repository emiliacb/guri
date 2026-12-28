/** The images of the messages. The window never talks to the gateway, so they are asked for here. */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * @param {any} app
 * @param {any} window
 * @param {{ url: string, unix?: string }} address of the gateway
 * @param {(path: string) => string} reduce the image of a file, in base64
 */
export function createImages(app, window, { url, unix }, reduce) {
  const asked = new Set();

  async function ask(name) {
    asked.add(name);
    let data = ""; // which cannot be read
    try {
      const response = await fetch(`${url}/images/${name}`, { unix, headers: { authorization: `Bearer ${app.state.token}` } });
      if (response.ok) data = Buffer.from(await response.arrayBuffer()).toString("base64");
    } catch { asked.delete(name); } // the gateway stopped, and the next time that it is drawn it is asked for again
    window.send({ image: name, data });
  }

  const save = async (path) => (await app.call("POST /images", { data: reduce(path) })).text;

  return {
    /** The image of a file, in base64. */
    read: reduce,
    want: (names) => { for (const name of names) if (!asked.has(name)) void ask(name); },
    /** @param {string[]} paths @returns {Promise<string>} the marks that name them in a message */
    async attach(paths) {
      const marks = [];
      for (const path of paths) marks.push(`${await save(path)} `);
      return marks.join("");
    },
    /** One that was copied, in base64. */
    async paste(data) {
      const folder = mkdtempSync(join(tmpdir(), "guri-"));
      const path = join(folder, "image.png");
      try {
        writeFileSync(path, Buffer.from(data, "base64"));
        return `${await save(path)} `;
      } finally { rmSync(folder, { recursive: true }); }
    },
  };
}
