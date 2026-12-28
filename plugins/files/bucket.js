/**
 * The files that agents share while there is a bucket that people can reach: each one as it is, without encryption of ours, under a folder of the person who asked.
 * It is read with a link that lasts an hour, and whoever has the link can read it.
 */
import { randomBytes } from "node:crypto";
import { FULL, bucketFor, bucketOf, filesOf, inMachine, listed } from "./files.js";
import { isId } from "./folder.js";
import { placeOf } from "./owners.js";

const LINK_S = 3_600;
const PUT_S = 600; // no longer: whoever has that address could write the file again after its person stopped sharing it

async function sharesOf(who) {
  const found = await bucketFor(who);
  const { s3, far, soon } = bucketOf({ ...found, dir: who.dir });
  return { found, s3, far, soon, folder: `shared/${placeOf(who)}/` };
}

const DOES = {
  async add({ path, name, limit }, who) {
    const { found, s3, far, soon, folder } = await sharesOf(who);
    if (found.full) throw new Error(FULL);
    const id = randomBytes(8).toString("hex");
    const key = `${folder}${id}/${who.bot}/${name}`;
    const run = (program) => who.call("program/run", program);
    await run({ command: ["true"], seconds: 60 }); // a new computer gets its files first
    await filesOf({ ...found, dir: who.dir, run }).check(); // a bucket with files and without what says which key opens it takes no copies
    try {
      await inMachine(run, "share", { path, put: far.presign(key, { method: "PUT", expiresIn: PUT_S }), limit });
      return { id, size: (await soon(s3.stat(key))).size };
    } catch (error) { // it can be there already, and nobody would see it to delete it
      await soon(s3.delete(key)).catch(() => {});
      throw error;
    }
  },
  async list(_, who) {
    const shares = await sharesOf(who);
    return (await listed(shares, shares.folder)).map(({ key, size, lastModified }) => {
      const [id, bot, ...rest] = key.slice(shares.folder.length).split("/");
      return { id, bot, name: rest.join("/"), size, at: Date.parse(lastModified) || 0 };
    });
  },
  /** The link is made when it is asked for, so it has its whole hour. */
  async open({ id }, who) {
    const shares = await sharesOf(who);
    const found = isId(id) && (await listed(shares, `${shares.folder}${id}/`))[0];
    return found ? { open: shares.far.presign(found.key, { method: "GET", expiresIn: LINK_S }) } : {};
  },
  async remove({ id }, who) {
    const shares = await sharesOf(who);
    if (isId(id)) for (const { key } of await listed(shares, `${shares.folder}${id}/`)) await shares.soon(shares.s3.delete(key));
  },
};

/** files/bucket, which only shares.js asks for, with a bucket: it is the one that gets its key. */
export const bucket = async ({ does, ...input }, who) => await DOES[does](input, who) ?? {};
