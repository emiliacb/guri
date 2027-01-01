/** How a file of what hears is kept, in the computer of guri and in the one of a person. */
import { Fatal } from "guri";
import { mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname } from "node:path";

/**
 * It gets its name only when it is the right one.
 * @param {{ name: string, size: number }} one of files.js
 * @param {string} path
 * @param {() => Promise<Response>} get asks for it, or throws what to do
 */
export async function keep({ name, size }, path, get) {
  const { body } = await get();
  const part = `${path}.${crypto.randomUUID()}`;
  mkdirSync(dirname(path), { recursive: true });
  try {
    const file = Bun.file(part).writer();
    const hash = new Bun.CryptoHasher("sha256");
    let got = 0;
    for await (const bytes of body) {
      if ((got += bytes.length) > size) break;
      hash.update(bytes);
      file.write(bytes);
      await file.flush();
    }
    await file.end();
    if (got !== size || hash.digest("hex") !== name) throw new Error("it is another one");
    renameSync(part, path);
  } catch {
    rmSync(part, { force: true });
    throw new Fatal("what hears the voice came cut, or is not what guri expected, so it was not kept. Try again later", 502);
  }
}
