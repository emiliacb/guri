/**
 * The files that an agent shares from its computer. Each one is a message in the channel of the person, and a folder is a channel inside it. The bytes go to the
 * bucket if there is one that people can reach, and if not to the folder of the data. Who reads them is decided there, by the folder of the person, and never by the message.
 */
import { NAMES, isPath } from "guri";
import { bucketFor, inMachine } from "./files.js";
import { folderOf } from "./folder.js";
import { placeOf } from "./owners.js";

const ROOT = "files"; // the channel of its view in plugin.json
const MOST = 100 * 2 ** 20;
const PART = 2 * 2 ** 20; // what comes from the computer each time
const refused = (text, status = 400) => Object.assign(new Error(text), { status });
const NOT_SHARED = ".env files and logins are not shared";
const IN_BUCKET = `Anyone who has a link can read the file, and a link lasts 1 hour. ${NOT_SHARED}`;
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

const sharedBefore = async (who) => [
  ...folderOf(who).list().map((one) => ({ ...one, inBucket: false })),
  ...(await hasLinks(who) ? await inBucket("list", {}, who) : []).map((one) => ({ ...one, inBucket: true })),
];

/** The last change of each person. */
const changes = new Map();

/** A change reads the folders and then writes what it read, so the ones of a person go one after another: a file that is moved while its folder is deleted would be lost. */
function alone(who, run) {
  const person = placeOf(who);
  const mine = Promise.resolve(changes.get(person)).then(run);
  const ended = mine.then(() => {}, () => {}).then(() => { if (changes.get(person) === ended) changes.delete(person); });
  changes.set(person, ended);
  return mine;
}

/** The channel of the person with the ones inside it, which are the folders, and the files of all of them. `isListed` is whether it has what was shared before there were messages. */
async function placesOf(who) {
  const root = `${ROOT}/${placeOf(who)}`;
  const channels = (await who.call("own/read")).filter(({ path, gone }) => !gone && `${path}/`.startsWith(`${root}/`));
  const all = channels.flatMap(({ id: channel, messages }) => messages.flatMap(({ id: message, content: { data } }) => data ? { ...data, channel, message } : []));
  return { root, channels, files: all.filter(({ id }) => id), isListed: all.some((one) => one.isListed) };
}

/** The channel of the person, which gets once the files that were shared before there was one. It says that it has them after the last one, so what stops in the middle goes on the next time. */
async function rootOf(who) {
  const { root, channels, files, isListed } = await placesOf(who);
  if (isListed) return channels.find(({ path }) => path === root).id;
  const before = await sharedBefore(who);
  const { id: channel } = await who.call("own/open", { name: placeOf(who), mine: true });
  for (const { name, ...one } of before) if (!files.some(({ id }) => id === one.id)) await who.call("own/put", { channel, text: name, data: { name, ...one } });
  await who.call("own/put", { channel, text: "What was shared before is here", data: { isListed: true } });
  return channel;
}

/** What a person sees. Who has nothing gets no channel for looking. */
async function seenOf(who) {
  const places = await placesOf(who);
  if (places.isListed || (!places.channels.length && !(await sharedBefore(who)).length)) return places;
  await alone(who, () => rootOf(who));
  return placesOf(who);
}

/** Something that a person does with their files, after what they did before. */
const change = (run) => async (input, who) => {
  await seenOf(who);
  return alone(who, () => run(input, who));
};

/** One of the folders of the person, with the ones inside it and the files of all of them. */
async function folderFor(id, who) {
  const { root, channels, files } = await placesOf(who);
  const folder = channels.find((one) => one.id === Number(id) && one.path !== root);
  if (!folder) throw refused("there is no folder like that", 404);
  const within = channels.filter(({ path }) => `${path}/`.startsWith(`${folder.path}/`));
  return { folder, channels, files: files.filter(({ channel }) => within.some((one) => one.id === channel)) };
}

function nameOf(given) {
  const name = String(given).trim().toLowerCase();
  if (!isPath(name) || name.includes("/")) throw refused(`the name of a folder can only have ${NAMES}`);
  return name;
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
  const channel = await alone(who, () => rootOf(who)); // first: a closed channel would leave the bytes without their message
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

/** The icon of a file, by the end of its name. The rest are a page with lines. */
const KINDS = new Map(Object.entries({
  image: "avif bmp gif heic ico jpeg jpg png svg tiff webp", table: "csv numbers ods parquet tsv xls xlsx", film: "avi m4v mkv mov mp4 webm", sound: "aac flac m4a mp3 ogg opus wav",
  archive: "7z bz2 gz rar tar tgz xz zip", code: "c cpp cs css go h html java js json jsx kt php py rb rs sh sql swift toml ts tsx xml yaml yml",
}).flatMap(([icon, ends]) => ends.split(" ").map((end) => [end, icon])));
const kindOf = (name) => KINDS.get(name.toLowerCase().split(".").at(-1)) ?? "file";
const sizeOf = (size) => size < 1024 ? `${size} B` : size < 2 ** 20 ? `${Math.round(size / 1024)} KB` : `${(size / 2 ** 20).toFixed(1)} MB`;
const rowOf = ({ id, bot, name, size, at, inBucket: isThere }, isInside) => ({
  id, title: name, icon: kindOf(name), facts: [`@${bot}`, sizeOf(size)], at,
  actions: [
    { ...(isThere ? { title: "open it", path: "POST /files/:id/open", open: true } : { title: "download it", path: "GET /files/:id/file", save: true }), input: { id } },
    { title: "move to a folder", path: "POST /files/:id/move", input: { id }, key: "f", fields: [{ name: "folder", title: "Folder, like trips/lisbon" }] },
    ...(isInside ? [{ title: "take out of its folder", path: "POST /files/:id/move", input: { id }, key: "o" }] : []),
    { title: "stop sharing it", path: "DELETE /files/:id", input: { id }, key: "d", confirm: `Stop sharing ${name}? ${isThere ? "Its links stop working" : "It is deleted from guri"}` },
  ],
});

const countOf = (count) => `${count} ${count === 1 ? "file" : "files"}`;
const folderRow = ({ id }, title, inside, count) => ({
  id: `folder ${id}`, title, folds: true, inside, icon: "folder", facts: ["", count ? countOf(count) : "Empty"],
  actions: [
    { title: "new folder inside", path: "POST /files/folders", input: { inside: id }, key: "n", fields: [{ name: "name", title: "New folder" }] },
    { title: "rename", path: "PATCH /files/folders/:id", input: { id }, key: "r", fields: [{ name: "name", title: "Folder", value: title }] },
    { title: "delete", path: "DELETE /files/folders/:id", input: { id, files: count }, key: "d", confirm: count ? `Delete ${title}? ${countOf(count)} in it will be deleted too, and cannot be brought back` : `Delete ${title}? There are no files in it` },
  ],
});

/** The folders by their name and then the files, the newest first. */
function treeOf({ channels, files }, above, isInside = false) {
  const inside = channels.filter(({ path }) => path.startsWith(`${above.path}/`) && !path.slice(above.path.length + 1).includes("/"));
  return [
    ...inside.map((one) => {
      const within = channels.filter(({ path }) => `${path}/`.startsWith(`${one.path}/`)).map(({ id }) => id);
      return folderRow(one, one.path.slice(above.path.length + 1), treeOf({ channels, files }, one, true), files.filter(({ channel }) => within.includes(channel)).length);
    }),
    ...files.filter(({ channel, isAway }) => channel === above.id && !isAway).sort((a, b) => b.at - a.at).map((one) => rowOf(one, isInside)),
  ];
}

async function rowsFor(who, goesOut) {
  const { root, channels, files } = await seenOf(who);
  const above = channels.find(({ path }) => path === root);
  return above ? treeOf({ channels, files: files.map((one) => ({ ...one, isAway: one.inBucket && !goesOut })) }, above) : [];
}

const onlyNames = (rows) => rows.map(({ id, title, folds, inside, actions }) => ({ id, title, folds, actions, ...(inside && { inside: onlyNames(inside) }) }));
/** GET /files/tree, for the sidebars, which have no room for more than the names. */
export const tree = async (_, who) => ({ rows: onlyNames(await rowsFor(who, await hasLinks(who))) });

/** GET /files, the view. */
export async function list(_, who) {
  const goesOut = await hasLinks(who);
  const rows = await rowsFor(who, goesOut);
  return {
    about: goesOut ? "Only you see what is here. A link lasts 1 hour, and opens for anyone who has it" : "Only you can open what is here",
    rows: rows.length ? rows : [{ id: "none", title: "Nothing is shared yet", text: "Ask an agent to share a file of its computer: \"share the report with me\"" }],
  };
}

/** POST /files/:id/move, to a folder by its path. */
export const move = change(async ({ id, folder = "" }, who) => {
  const { channel, message } = await fileOf(id, who);
  const names = String(folder).split("/").filter((one) => one.trim()).map(nameOf);
  let to = await rootOf(who);
  for (const name of names) to = (await who.call("own/open", { name, inside: to })).id;
  await who.call("own/move", { channel, id: message, to });
  return {};
});

/** POST /files/folders */
export const createFolder = change(async ({ name: given, inside }, who) => {
  const name = nameOf(given);
  const above = inside === undefined ? await rootOf(who) : (await folderFor(inside, who)).folder.id;
  await who.call("own/open", { name, inside: above });
  return {};
});

/** PATCH /files/folders/:id */
export const renameFolder = change(async ({ id, name: given }, who) => {
  const name = nameOf(given);
  const { folder, channels } = await folderFor(id, who);
  const path = `${folder.path.slice(0, folder.path.lastIndexOf("/"))}/${name}`;
  if (path === folder.path) return {};
  if (channels.some((one) => one.path === path)) throw refused("there is already a folder with that name", 409);
  await who.call("PATCH /channels/:channel", { channel: folder.id, name });
  return {};
});

/** DELETE /files/folders/:id, with the number of `files` that the person was told that go. The channel stays, archived and with another name, because what is said is never without its channel. */
export const deleteFolder = change(async ({ id, files: told }, who) => {
  const { folder, files } = await folderFor(id, who);
  if (files.length !== Number(told)) throw refused(`it has ${countOf(files.length)} now. Look at it again before you delete it`, 409);
  if (files.some((one) => one.inBucket) && !await hasLinks(who)) throw refused("some of its files are in a bucket that cannot be reached now", 409);
  for (const one of files) await drop(one, who);
  await who.call("PATCH /channels/:channel", { channel: folder.id, name: `deleted-${folder.id}`, status: "archived" });
  return {};
});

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

async function drop(file, who) {
  await removeBytes(file, who);
  await who.call("own/drop", { channel: file.channel, id: file.message });
}

/** DELETE /files/:id */
export const unshare = change(async ({ id }, who) => {
  const found = (await placesOf(who)).files.find((one) => one.id === id);
  if (found) await drop(found, who);
  return {};
});
