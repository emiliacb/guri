/** The folder of a person, in the bucket or in the data of the gateway: a name that nobody can guess, and that nobody who gets the name of another person later has. */
import { createHmac, randomBytes } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { masterOf } from "./files.js";
import { FOLDER } from "./folder.js";

const startFile = (dir) => join(dir, "files.json"); // what is new in the names since guri started from zero
const startOf = (dir) => existsSync(startFile(dir)) ? JSON.parse(readFileSync(startFile(dir), "utf8")).start : undefined;

/** `removed` is when the person lost their access last: who has that name after is somebody else. */
export const placeOf = ({ dir, starter, person, removed }) =>
  createHmac("sha256", masterOf(dir)).update(["shared", starter ?? person, removed && `removed ${removed}`, startOf(dir)].filter(Boolean).join("/")).digest("hex").slice(0, 32);

/** files/reset: what was shared goes to the copy, and what is in the bucket stays there, where nobody reaches it from guri. */
export function reset({ copy }, { dir }) {
  writeFileSync(startFile(dir), JSON.stringify({ start: randomBytes(16).toString("hex") }), { mode: 0o600 }); // first: if the folder does not move, nobody reaches it either
  if (existsSync(join(dir, FOLDER))) renameSync(join(dir, FOLDER), join(copy, FOLDER));
  return {};
}
