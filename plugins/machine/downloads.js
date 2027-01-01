/** All that the machine is made of, each one with its hash: nothing else is ever run in it as guri. `packages.json` has the ones of Debian that its image lacks. */
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { RELEASE } from "guri";
import { release } from "./firecracker.js";
import PACKAGES from "./packages.json";

const IMAGE = "20261217-2695";
const NODE = "v24.24.0";
const DAY = "20261227T000000Z"; // Debian takes the packages of before out of its mirrors, and here they stay

/** @typedef {{ url: string, size: number, sha256?: string, sha512?: string, name: string }} Wanted */

// `boot` is where the files of its /boot are in the disk of the image, for Firecracker, which does not look in it. Each one is in one piece. For another image: `debugfs -R "ex /boot/<file>"` on its first partition,
// which begins in the sector 262144, says its first block, of 4096 bytes.
const CPUS = {
  arm64: {
    debian: "arm64", size: 339_214_336, sha512: "d9edec26f04bb196caa6d49e351be5b2b1e34db01cfb954b4a70da605b4c64e2128b7520c8ca25e226da2c504ca56c35df186c3ee62368aa62b5a615c283135c",
    node: { size: 31_173_808, sha256: "1d72b6c0f94bed300f455af7a57c373b1b899cf6768c51176b336a200db5de31" }, nonoSize: 13_845_672,
    boot: {
      kernel: { block: 296_960, size: 30_959_552, sha256: "9a2e391bedc400db518c981af74177c59afb6698bb64a9f4e4d6e6e4db0ca87d" },
      initrd: { block: 415_744, size: 18_009_909, sha256: "0429ad5873c0b8c93303eb0340c190ecd6b995dfe028d99ebc583168198dce48" },
    },
  },
  x64: {
    debian: "amd64", size: 341_835_776, sha512: "95353a3ba8480eb3560ccbb6cff82738d9d0fb066cc30fff9ce8d6978468f8cb82d5b935b8f150d3f481f33dba62be6b2236e7a79111e33569762269867a2e42",
    node: { size: 32_331_820, sha256: "e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17" }, nonoSize: 15_226_861,
    boot: {
      kernel: { block: 151_552, size: 11_769_792, sha256: "bedb91c1e9d46402fd5fff6831533429c4861b66918eb201eb2bd9c63bba47b4" },
      initrd: { block: 352_256, size: 18_307_442, sha256: "e14dfeb7e16857e7a567b24445470a4877e6370e589ec5b9c174d6ff0ba948b9" },
    },
  },
};
const PARTITION_AT = 262_144 * 512;
/** Where its kernel and its initrd are in the disk of the system, by the name of each one. */
export const boot = () => Object.entries(CPUS[process.arch].boot).map(([name, { block, ...one }]) => ({ name, at: PARTITION_AT + block * 4_096, ...one }));

/**
 * @param {any[]} programs the ones of programsOf() in guri
 * @returns {{ image: Wanted, node: Wanted, nono: Wanted, tools: Wanted[], packages: Wanted[], programs: Wanted[] }} `tools` are for this computer, and the rest for the machine
 */
export function downloads(programs, { platform, arch } = process) {
  const { debian, size, sha512, node, nonoSize } = CPUS[arch];
  const [nono, sha256] = RELEASE.files[`linux-${arch}`];
  return {
    image: { name: "image.qcow2", url: `https://cloud.debian.org/images/cloud/trixie/${IMAGE}/debian-13-genericcloud-${debian}-${IMAGE}.qcow2`, size, sha512 },
    node: { name: "node.tar.xz", url: `https://nodejs.org/dist/${NODE}/node-${NODE}-linux-${arch}.tar.xz`, ...node },
    nono: { name: nono, url: RELEASE.url + nono, size: nonoSize, sha256 },
    tools: platform === "linux" ? [release(arch)] : [],
    packages: PACKAGES.filter(({ path }) => path.endsWith(`_${debian}.deb`) || path.endsWith("_all.deb")).map(({ path, size, sha256 }) => ({ name: basename(path), url: `https://snapshot.debian.org/archive/${path.replace("/", `/${DAY}/`)}`, size, sha256 })),
    programs: programs.map(({ url, size, sha512 }) => ({ name: basename(url), url, size, sha512 })),
  };
}
export const allOf = (wanted) => Object.values(wanted).flat();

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
