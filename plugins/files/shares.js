/** The files that an agent shares from its computer. New ones go to the bucket if there is one that people can reach, and if not to the folder of the data. What is in either is listed. */
import { bucketFor, inMachine } from "./files.js";
import { folderOf, isId } from "./folder.js";

const MOST = 100 * 2 ** 20;
const PART = 2 * 2 ** 20; // what comes from the computer each time
const refused = (text, status = 400) => Object.assign(new Error(text), { status });
const NOT_SHARED = ".env files and logins are not shared";
const IN_BUCKET = `Anyone who has a link can read the file, and a link lasts 1 hour. ${NOT_SHARED}`;
const IN_FOLDER = `Only you can open it, from guri. ${NOT_SHARED}`;
const missing = () => refused("there is no file with that id", 404);
const hasLinks = async (who) => Boolean((await bucketFor(who))?.url); // a link to a bucket that only the gateway reaches opens nothing
const inBucket = (does, input, who) => who.call("files/bucket", { does, ...input });

/** Its bytes, a part each time. The computer is of the agent, so nothing that it says of the file is believed: what comes is counted here. */
async function* partsOf(path, who) {
  const run = (program) => who.call("program/run", { ...program, maxChars: 2 * PART });
  let size;
  for (let at = 0; size === undefined || at < size; at += PART) {
    const part = await inMachine(run, "read", { path, at, length: PART, limit: MOST });
    if (!Number.isInteger(part.size) || part.size > MOST) throw refused(`a file of more than ${MOST / 2 ** 20} MB is not shared`);
    const bytes = Buffer.from(String(part.data), "base64");
    size ??= part.size;
    if (part.size !== size || bytes.length !== Math.min(PART, size - at)) throw refused("the file changed while it was read. Share it again");
    yield bytes;
  }
}

/** file/share */
export async function share({ path: given }, who) {
  // The computer of the gateway has the keys of guri, and is the one of its owner.
  if (!who.host || who.host === "here") throw refused("only a file of a computer of your own can be shared, not one of the computer of the gateway");
  if (who.out) throw refused("who asked for it has no access anymore, so nothing is shared with them"); // it would be of who gets their name later
  const path = String(given);
  const name = path.split("/").filter(Boolean).at(-1)?.replace(/\p{C}/gu, "");
  if (!name) throw refused("say which file to share");
  const goesOut = await hasLinks(who);
  if (goesOut) await inBucket("add", { path, name, limit: MOST }, who);
  else await folderOf(who).add({ name, bot: who.bot }, partsOf(path, who));
  await who.call("view/refresh", { path: "GET /files" });
  // Without the link: the agent could post it where others read.
  return { text: `Shared ${name}. The person finds it in the Files tab. ${goesOut ? IN_BUCKET : `Only they can open it, from guri. ${NOT_SHARED}`}.` };
}

const sizeOf = (size) => size < 1024 ? `${size} B` : size < 2 ** 20 ? `${Math.round(size / 1024)} KB` : `${(size / 2 ** 20).toFixed(1)} MB`;
const rowOf = ({ id, bot, name, size }, status, first, ends) => ({
  id, title: name, text: `From @${bot}, ${sizeOf(size)}`, status,
  actions: [{ ...first, input: { id } }, { title: "stop sharing it", path: "DELETE /files/:id", input: { id }, key: "d", confirm: `Stop sharing ${name}? ${ends}` }],
});

/** GET /files, the view. */
export async function list(_, who) {
  const rows = [
    ...(await hasLinks(who) ? await inBucket("list", {}, who) : []).map((one) => rowOf(one, IN_BUCKET, { title: "open it", path: "POST /files/:id/open", open: true }, "Its links stop working")),
    ...folderOf(who).list().map((one) => rowOf(one, IN_FOLDER, { title: "download it", path: "GET /files/:id/file", save: true }, "It is deleted from guri")),
  ];
  return { rows: rows.length ? rows : [{ id: "none", title: "Nothing is shared yet", text: "Ask an agent to share a file of its computer: \"share the report with me\"", status: await hasLinks(who) ? IN_BUCKET : IN_FOLDER }] };
}

/** POST /files/:id/open, for one of the bucket. */
export async function open({ id }, who) {
  const { open: link } = await hasLinks(who) ? await inBucket("open", { id }, who) : {};
  if (!link) throw missing();
  return { open: link };
}

/** GET /files/:id/file, for one of the folder. An agent wrote it, so no browser may show it as a page of guri. */
export function download({ id }, who) {
  const found = folderOf(who).find(id);
  if (!found) throw missing();
  return new Response(Bun.file(found.path), { headers: {
    "content-type": "application/octet-stream",
    "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(found.name).replace(/['()*]/g, (one) => `%${one.charCodeAt(0).toString(16)}`)}`,
    "content-security-policy": "default-src 'none'; sandbox",
    "x-content-type-options": "nosniff",
    "cache-control": "no-store",
  } });
}

/** DELETE /files/:id */
export async function unshare({ id }, who) {
  if (!isId(id)) throw missing();
  folderOf(who).remove(id);
  if (await hasLinks(who)) await inBucket("remove", { id }, who);
  return {};
}
