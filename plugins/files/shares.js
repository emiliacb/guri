/**
 * The files that an agent shares from its computer. Each one is attached in the conversation where it was asked for, and whoever can read that conversation reads it.
 * The bytes go to the bucket if there is one that people can reach, and if not to the folder of the data, always under who asked. A folder is a channel of each person,
 * with a message for each file that they moved there.
 */
import { fold } from "guri";
import { shownName } from "guri/ui";
import { bucketFor, inMachine } from "./files.js";
import { folderOf } from "./folder.js";
import { placeOf } from "./owners.js";

const ROOT = "shared-files"; // the channel of its view in plugin.json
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

const removeBytes = ({ file, inBucket: isThere }, who) => isThere ? inBucket("remove", { id: file }, who) : folderOf(who).remove(file);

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

/** The channel of the person with the ones inside it, which are the folders, and the files of the conversations that they can read, each in its folder. */
async function placesOf(who) {
  const root = `${ROOT}/${placeOf(who)}`;
  const channels = (await who.call("own/read")).filter(({ path, gone }) => !gone && `${path}/`.startsWith(`${root}/`));
  const moved = new Map(channels.flatMap(({ id: channel, messages }) => messages.flatMap(({ id: message, content: { data } }) => data ? [[data.file, { channel, message }]] : [])));
  const above = channels.find(({ path }) => path === root)?.id;
  const files = (await who.call("attached/list")).map(({ data, ...one }) => ({ ...data, id: one.id, place: one.place, conversation: one.channel, at: one.at, channel: above, ...moved.get(data.file), isMoved: moved.has(data.file) }));
  return { root, above, channels, files };
}

/** The channel of the person. */
const homeOf = async (who) => (await who.call("own/open", { name: placeOf(who), mine: true })).id;

/** Something that a person does with their files, after what they did before. */
const change = (run) => (input, who) => alone(who, () => run(input, who));

/** One of the folders of the person, with the ones inside it and the files of all of them. */
async function folderFor(id, who) {
  const { root, channels } = await placesOf(who);
  const folder = channels.find((one) => one.id === Number(id) && one.path !== root);
  if (!folder) throw refused("there is no folder like that", 404);
  return { folder, channels };
}

function nameOf(given) {
  const name = String(given).trim();
  if (name.includes("/")) throw refused("the name of a folder cannot have /, which separates it from what is inside");
  if (/^deleted-\d+$/i.test(name)) throw refused("a folder that was deleted has that name"); // what is inside one is not seen
  return name;
}

/** One file, if the person can read its conversation now. */
async function fileOf(id, who) {
  return (await who.call("attached/read", { id })).data;
}

/** file/share */
export async function share({ path: given }, who) {
  if (!who.host) throw refused("only a file of a computer of your own can be shared, and you have none now");
  if (who.out) throw refused("who asked for it has no access anymore, so nothing is shared with them"); // it would be of who gets their name later
  const path = String(given);
  const name = path.split("/").filter(Boolean).at(-1)?.replace(/\p{C}/gu, "");
  if (!name) throw refused("say which file to share");
  const goesOut = await hasLinks(who);
  const kept = goesOut ? await inBucket("add", { path, name, limit: MOST }, who) : await folderOf(who).add(partsOf(path, who));
  const file = { file: kept.id, inBucket: goesOut };
  let place;
  try {
    ({ place } = await who.call("attached/put", {
      name, about: sizeOf(kept.size), does: goesOut ? "open" : "save", path: goesOut ? "POST /files/:id/open" : "GET /files/:id/file",
      data: { ...file, name, from: placeOf(who), bot: who.bot, by: who.starter ?? who.person, size: kept.size },
    }));
  } catch (error) {
    await removeBytes(file, who);
    throw error;
  }
  await who.call("view/refresh", { path: "GET /files" });
  // Without the link: the agent could post it where others read.
  return { text: `Shared ${name} in ${place}. Everybody there sees it and takes it from the message, or from the Files tab. ${goesOut ? IN_BUCKET : NOT_SHARED}.` };
}

/** The icon of a file, by the end of its name. The rest are a page with lines. */
const KINDS = new Map(Object.entries({
  image: "avif bmp gif heic ico jpeg jpg png svg tiff webp", table: "csv numbers ods parquet tsv xls xlsx", film: "avi m4v mkv mov mp4 webm", sound: "aac flac m4a mp3 ogg opus wav",
  archive: "7z bz2 gz rar tar tgz xz zip", code: "c cpp cs css go h html java js json jsx kt php py rb rs sh sql swift toml ts tsx xml yaml yml",
}).flatMap(([icon, ends]) => ends.split(" ").map((end) => [end, icon])));
const kindOf = (name) => KINDS.get(name.toLowerCase().split(".").at(-1)) ?? "file";
const sizeOf = (size) => size < 1024 ? `${size} B` : size < 2 ** 20 ? `${Math.round(size / 1024)} KB` : `${(size / 2 ** 20).toFixed(1)} MB`;
const stopOf = ({ id, name, inBucket: isThere }) => ({ title: "stop sharing it", path: "DELETE /files/:id", input: { id }, key: "d", confirm: `Stop sharing ${name}? ${isThere ? "Its links stop working" : "It is deleted from guri"}` });

const rowOf = (app, { id, bot, by, from, name, size, at, place, conversation, isMoved, inBucket: isThere }, me) => ({
  id, title: name, icon: kindOf(name), facts: [`${shownName(app, bot, at)} for ${shownName(app, by, at)}`, place.startsWith("@") ? shownName(app, place.slice(1), at) : place, sizeOf(size)], at,
  actions: [
    { ...(isThere ? { title: "open it", path: "POST /files/:id/open", open: true } : { title: "download it", path: "GET /files/:id/file", save: true }), input: { id } },
    { title: "go to its conversation", path: "GET /channels/:channel", input: { channel: conversation }, key: "g" },
    { title: "move to a folder", path: "POST /files/:id/move", input: { id }, key: "f", fields: [{ name: "folder", title: "Folder, like trips/lisbon" }] },
    ...(isMoved ? [{ title: "take out of its folder", path: "POST /files/:id/move", input: { id }, key: "o" }] : []),
    ...(from === me ? [stopOf({ id, name, inBucket: isThere })] : []),
  ],
});

const countOf = (count) => `${count} ${count === 1 ? "file" : "files"}`;
const folderRow = ({ id }, title, inside, count) => ({
  id: `folder ${id}`, title, folds: true, inside, icon: "folder", facts: ["", "", count ? countOf(count) : "Empty"], drop: { path: "POST /files/:id/move", input: { into: id }, as: "id" },
  actions: [
    { title: "new folder inside", path: "POST /files/folders", input: { inside: id }, key: "n", fields: [{ name: "name", title: "New folder" }] },
    { title: "rename", path: "PATCH /files/folders/:id", input: { id }, key: "r", fields: [{ name: "name", title: "Folder", value: title }] },
    { title: "delete", path: "DELETE /files/folders/:id", input: { id }, key: "d", confirm: `Delete the folder ${title}? ${count ? `Its ${countOf(count)} stay in Files` : "There are no files in it"}` },
  ],
});

/** The folders by their name and then the files, the newest first. */
function treeOf({ app, channels, files }, above, me) {
  const inside = channels.filter(({ path }) => path.startsWith(`${above.path}/`) && !path.slice(above.path.length + 1).includes("/"));
  return [
    ...inside.map((one) => {
      const within = channels.filter(({ path }) => `${path}/`.startsWith(`${one.path}/`)).map(({ id }) => id);
      return folderRow(one, one.path.slice(above.path.length + 1), treeOf({ app, channels, files }, one, me), files.filter(({ channel }) => within.includes(channel)).length);
    }),
    ...files.filter(({ channel }) => channel === above.id).sort((a, b) => b.at - a.at).map((one) => rowOf(app, one, me)),
  ];
}

/** A person without folders has no channel, and gets none for looking. */
async function rowsFor(who, goesOut) {
  const { root, channels, files } = await placesOf(who);
  const seen = files.filter((one) => goesOut || !one.inBucket);
  const everybody = seen.length ? await who.call("GET /agents") : []; // only for their names
  const app = { agents: () => everybody };
  return treeOf({ app, channels, files: seen }, channels.find(({ path }) => path === root) ?? { path: root }, placeOf(who));
}

const onlyNames = (rows) => rows.map(({ id, title, folds, inside, actions }) => ({ id, title, folds, actions, ...(inside && { inside: onlyNames(inside) }) }));
/** GET /files/tree, for the sidebars, which have no room for more than the names. */
export const tree = async (_, who) => ({ rows: onlyNames(await rowsFor(who, await hasLinks(who))) });

/** The ones that the person asked for where they are not anymore: they do not read them, and can only stop sharing them. */
async function leftRows(who, goesOut) {
  const left = (await who.call("attached/asked")).filter(({ data }) => goesOut || !data.inBucket);
  return left.sort((a, b) => b.at - a.at).map(({ id, at, data: { name, size, inBucket: isThere } }) => ({
    id, title: name, icon: kindOf(name), facts: ["", "", sizeOf(size)], at, status: "Where you are not anymore", stays: true,
    actions: [stopOf({ id, name, inBucket: isThere })],
  }));
}

/** GET /files, the view. */
export async function list(_, who) {
  const goesOut = await hasLinks(who);
  const rows = [...await rowsFor(who, goesOut), ...await leftRows(who, goesOut)];
  return {
    about: goesOut ? "Shared in your conversations. A link lasts 1 hour, and opens for anyone who has it" : "Shared in your conversations",
    rows: rows.length ? rows : [{ id: "none", title: "Nothing is shared yet", text: "Ask an agent to share a file of its computer: \"share the report with me\"" }],
  };
}

/** POST /files/:id/move, to a folder by its path, or `into` one by its id. It moves only for who moves it. */
export const move = change(async ({ id, folder = "", into }, who) => {
  const found = (await placesOf(who)).files.find((one) => one.id === Number(id));
  if (!found) throw missing();
  const names = String(folder).split("/").filter((one) => one.trim()).map(nameOf);
  if (into === undefined && !names.length) {
    if (found.isMoved) await who.call("own/drop", { channel: found.channel, id: found.message });
    return {};
  }
  let to = into === undefined ? await homeOf(who) : (await folderFor(into, who)).folder.id;
  if (into === undefined) for (const name of names) to = (await who.call("own/open", { name, inside: to })).id;
  if (found.isMoved) await who.call("own/move", { channel: found.channel, id: found.message, to });
  else await who.call("own/put", { channel: to, text: found.name, data: { file: found.file } });
  return {};
});

/** POST /files/folders */
export const createFolder = change(async ({ name: given, inside }, who) => {
  const name = nameOf(given);
  const above = inside === undefined ? await homeOf(who) : (await folderFor(inside, who)).folder.id;
  await who.call("own/open", { name, inside: above });
  return {};
});

/** PATCH /files/folders/:id */
export const renameFolder = change(async ({ id, name: given }, who) => {
  const name = nameOf(given);
  const { folder, channels } = await folderFor(id, who);
  const path = `${folder.path.slice(0, folder.path.lastIndexOf("/"))}/${name}`;
  if (path === folder.path) return {};
  if (channels.some((one) => one !== folder && fold(one.path) === fold(path))) throw refused("there is already a folder with that name", 409);
  await who.call("PATCH /channels/:channel", { channel: folder.id, name });
  return {};
});

/** DELETE /files/folders/:id. Its files are of their conversations, and stay. The channel stays, archived and with another name, because what is said is never without its channel. */
export const deleteFolder = change(async ({ id }, who) => {
  const { folder } = await folderFor(id, who);
  await who.call("PATCH /channels/:channel", { channel: folder.id, name: `deleted-${folder.id}`, status: "archived" });
  return {};
});

/** POST /files/:id/open, for one of the bucket. */
export async function open({ id }, who) {
  const found = await fileOf(id, who);
  const { open: link } = found.inBucket && await hasLinks(who) ? await inBucket("open", { id: found.file, from: found.from }, who) : {};
  if (!link) throw missing();
  return { open: link };
}

/** GET /files/:id/file, for one of the folder. An agent wrote it, so no browser may show it as a page of guri. */
export async function download({ id }, who) {
  const found = await fileOf(id, who);
  const path = !found.inBucket && folderOf(who, found.from).find(found.file);
  if (!path) throw missing();
  return new Response(Bun.file(path), { headers: {
    "content-type": "application/octet-stream",
    "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(found.name).replace(/['()*]/g, (one) => `%${one.charCodeAt(0).toString(16)}`)}`,
    "content-security-policy": "default-src 'none'; sandbox",
    "x-content-type-options": "nosniff",
    "cache-control": "no-store",
  } });
}

/** DELETE /files/:id */
export const unshare = change(async ({ id }, who) => {
  const { data: found } = await who.call("attached/own", { id }); // not its bytes: they can have left the conversation
  await removeBytes(found, who);
  await who.call("attached/drop", { id, text: `${found.name} is not shared anymore` });
  return {};
});
