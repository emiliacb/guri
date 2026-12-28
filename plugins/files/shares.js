/**
 * The files that an agent shares from its computer. Each one is a message in the channel of the person, and a folder is a channel inside it. The bytes go to the
 * bucket if there is one that people can reach, and if not to the folder of the data. Who reads them is decided there, by the folder of the person, and never by the message.
 */
import { bucketFor, inMachine } from "./files.js";
import { folderOf, isId } from "./folder.js";
import { placeOf } from "./owners.js";

const ROOT = "files"; // the channel of its view in plugin.json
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

const removeBytes = ({ id, inBucket: isThere }, who) => isThere ? inBucket("remove", { id }, who) : folderOf(who).remove(id);

/** The channel of the person with the ones inside it, which are the folders, and the files of all of them. */
async function placesOf(who) {
  const root = `${ROOT}/${placeOf(who)}`;
  const channels = (await who.call("own/read")).filter(({ path }) => `${path}/`.startsWith(`${root}/`));
  const files = channels.flatMap(({ id: channel, messages }) => messages.flatMap(({ id: message, content: { data } }) => data ? { ...data, channel, message } : []));
  return { root, channels, files };
}

async function fileOf(id, who) {
  const found = (await placesOf(who)).files.find((one) => one.id === id);
  if (!found) throw missing();
  return found;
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
  const { id: channel } = await who.call("own/open", { name: placeOf(who), mine: true }); // first: a closed channel would leave the bytes without their message
  const { id, size } = goesOut ? await inBucket("add", { path, name, limit: MOST }, who) : await folderOf(who).add({ name, bot: who.bot }, partsOf(path, who));
  try {
    await who.call("own/put", { channel, text: name, data: { id, name, size, bot: who.bot, at: Date.now(), inBucket: goesOut } });
  } catch (error) {
    await removeBytes({ id, inBucket: goesOut }, who);
    throw error;
  }
  await who.call("view/refresh", { path: "GET /files" });
  // Without the link: the agent could post it where others read.
  return { text: `Shared ${name}. The person finds it in the Files tab. ${goesOut ? IN_BUCKET : `Only they can open it, from guri. ${NOT_SHARED}`}.` };
}

const sizeOf = (size) => size < 1024 ? `${size} B` : size < 2 ** 20 ? `${Math.round(size / 1024)} KB` : `${(size / 2 ** 20).toFixed(1)} MB`;
const rowOf = ({ id, bot, name, size, inBucket: isThere }) => ({
  id, title: name, text: `From @${bot}, ${sizeOf(size)}`,
  actions: [
    { ...(isThere ? { title: "open it", path: "POST /files/:id/open", open: true } : { title: "download it", path: "GET /files/:id/file", save: true }), input: { id } },
    { title: "move it to a folder", path: "POST /files/:id/move", input: { id }, key: "f", fields: [{ name: "folder", title: "Folder", help: "It is made if it is not there. Empty takes it out of its folder" }] },
    { title: "stop sharing it", path: "DELETE /files/:id", input: { id }, key: "d", confirm: `Stop sharing ${name}? ${isThere ? "Its links stop working" : "It is deleted from guri"}` },
  ],
});

/** The folders by their name and then the files, the newest first. */
function treeOf({ channels, files }, above) {
  const inside = channels.filter(({ path }) => path.startsWith(`${above.path}/`) && !path.slice(above.path.length + 1).includes("/"));
  return [
    ...inside.map((one) => ({ id: `folder ${one.id}`, title: one.path.slice(above.path.length + 1), inside: treeOf({ channels, files }, one) })),
    ...files.filter(({ channel }) => channel === above.id).sort((a, b) => b.at - a.at).map(rowOf),
  ];
}

async function rowsFor(who, goesOut) {
  const { root, channels, files } = await placesOf(who);
  const above = channels.find(({ path }) => path === root);
  return above ? treeOf({ channels, files: files.filter((one) => goesOut || !one.inBucket) }, above) : [];
}

const onlyNames = (rows) => rows.map(({ text: _, inside, ...one }) => ({ ...one, ...(inside && { inside: onlyNames(inside) }) }));
/** GET /files/tree, for the sidebars, which have no room for more than the names. */
export const tree = async (_, who) => ({ rows: onlyNames(await rowsFor(who, await hasLinks(who))) });

/** The page has no room for a tree, so each folder is a group with its whole path. */
const groupsOf = (rows, above = []) => {
  const [folders, files] = [rows.filter(({ inside }) => inside), rows.filter(({ inside }) => !inside)];
  const status = above.join(" / ") || undefined;
  const isEmpty = status && !rows.length;
  return [
    ...(isEmpty ? [{ id: `empty ${status}`, title: "Nothing here yet", status }] : files.map((one) => ({ ...one, status }))),
    ...folders.flatMap(({ title, inside }) => groupsOf(inside, [...above, title])),
  ];
};

/** GET /files, the view. */
export async function list(_, who) {
  const goesOut = await hasLinks(who);
  const rows = groupsOf(await rowsFor(who, goesOut));
  return { rows: [
    ...(rows.length ? [] : [{ id: "none", title: "Nothing is shared yet", text: "Ask an agent to share a file of its computer: \"share the report with me\"" }]),
    { id: "new", title: "New folder", text: goesOut ? "Only you see what is here. A link lasts 1 hour, and opens for anyone who has it" : "Only you can open what is here", actions: [{ title: "make a folder", path: "POST /files/folders", fields: [{ name: "name", title: "Folder" }] }] },
    ...rows,
  ] };
}

/** POST /files/:id/move, to a folder by its path. */
export async function move({ id, folder = "" }, who) {
  const { channel, message } = await fileOf(id, who);
  let to = (await placesOf(who)).channels.find(({ path }) => path === `${ROOT}/${placeOf(who)}`).id;
  for (const name of String(folder).split("/").map((one) => one.trim()).filter(Boolean)) to = (await who.call("own/open", { name, inside: to })).id;
  await who.call("own/move", { channel, id: message, to });
  return {};
}

/** POST /files/folders */
export async function createFolder({ name, inside }, who) {
  const { id: root } = await who.call("own/open", { name: placeOf(who), mine: true });
  if (inside !== undefined && !(await placesOf(who)).channels.some(({ id }) => id === Number(inside))) throw refused("there is no folder like that", 404);
  await who.call("own/open", { name, inside: inside ?? root });
  return {};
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
  const found = isId(id) && (await placesOf(who)).files.find((one) => one.id === id);
  if (!found) return {};
  await removeBytes(found, who);
  await who.call("own/drop", { channel: found.channel, id: found.message });
  return {};
}
