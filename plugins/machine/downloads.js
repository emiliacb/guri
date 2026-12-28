/** All that the machine is made of, each one with its hash: nothing else is ever run in it as guri. `packages.json` has the ones of Debian that its image lacks. */
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { RELEASE } from "guri";
import PACKAGES from "./packages.json";

const IMAGE = "20261217-2695";
const NODE = "v24.24.0";
const DAY = "20261227T000000Z"; // Debian takes the packages of before out of its mirrors, and here they stay

/** @typedef {{ url: string, size: number, sha256?: string, sha512?: string, name: string }} Wanted */
/** @returns {{ image: Wanted, node: Wanted, nono: Wanted, packages: Wanted[], programs: Wanted[] }} `programs` are the ones of programsOf() in guri */
export const downloads = (programs) => ({
  image: { name: "image.tar.xz", url: `https://cloud.debian.org/images/cloud/trixie/${IMAGE}/debian-13-genericcloud-arm64-${IMAGE}.tar.xz`, size: 215_169_452, sha512: "01c43b2d68fdf077706b2bb8fff92a47937314d2f862cecfd1d7eab9cba7fe40d58c2bcc80cbe04bb77c2d0876b6448cc5ba23384ea2749af40c1b632c1ef094" },
  node: { name: "node.tar.xz", url: `https://nodejs.org/dist/${NODE}/node-${NODE}-linux-arm64.tar.xz`, size: 31_173_808, sha256: "1d72b6c0f94bed300f455af7a57c373b1b899cf6768c51176b336a200db5de31" },
  nono: { name: RELEASE.files["linux-arm64"][0], url: RELEASE.url + RELEASE.files["linux-arm64"][0], size: 13_845_672, sha256: RELEASE.files["linux-arm64"][1] },
  packages: PACKAGES.map(({ path, size, sha256 }) => ({ name: basename(path), url: `https://snapshot.debian.org/archive/${path.replace("/", `/${DAY}/`)}`, size, sha256 })),
  programs: programs.map(({ url, size, sha512 }) => ({ name: basename(url), url, size, sha512 })),
});
export const allOf = ({ image, node, nono, packages, programs }) => [image, node, nono, ...packages, ...programs];

async function hashOf(path, { sha512 }) {
  const hash = createHash(sha512 ? "sha512" : "sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}

/** Gets one if it is not there. It is only given its name once its hash was the expected. @param {(bytes: number) => void} heard */
async function get(one, folder, heard) {
  const path = join(folder, one.name);
  const wanted = one.sha512 ?? one.sha256;
  if (existsSync(path) && statSync(path).size === one.size && await hashOf(path, one) === wanted) return heard(one.size);
  const partial = `${path}.new`;
  const hash = createHash(one.sha512 ? "sha512" : "sha256");
  let size = 0;
  try {
    const response = await fetch(one.url).catch(({ message }) => { throw Object.assign(new Error(`${one.name} could not be downloaded: ${message}`), { passing: true }); });
    if (!response.ok) throw Object.assign(new Error(`${one.name} could not be downloaded: ${response.status}`), { passing: response.status >= 500 || response.status === 429 });
    const check = new Transform({ transform(chunk, _, done) {
      size += chunk.length;
      heard(chunk.length);
      hash.update(chunk);
      done(size > one.size ? new Error(`${one.name} is not what was expected`) : null, chunk);
    } });
    await pipeline(Readable.fromWeb(response.body), check, createWriteStream(partial, { mode: 0o600 }));
    if (size !== one.size || hash.digest("hex") !== wanted) throw new Error(`${one.name} is not what was expected`);
    renameSync(partial, path);
  } finally { rmSync(partial, { force: true }); }
}

const AT_ONCE = 4;
/** Gets all of them in a folder. @param {(part: number) => void} [heard] how much of it is there, from 0 to 1 */
export async function getAll(wanted, folder, heard = () => {}) {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const left = allOf(wanted);
  const total = left.reduce((sum, { size }) => sum + size, 0);
  let got = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let one; (one = left.shift());) await get(one, folder, (bytes) => heard((got += bytes) / total)).catch((error) => { left.length = 0; throw error; });
  }));
}
