/**
 * The files that an agent shares from its computer: each one as it is, without encryption of ours, in the private bucket, under a folder of the
 * person who asked. It is read with a link that lasts an hour, and whoever has the link can read it.
 */
import { createHmac, randomBytes } from "node:crypto";
import { bucketOf, filesOf, inMachine, listed } from "./files.js";

const LINK_S = 3_600;
const PUT_S = 600; // no longer: whoever has that address could write the file again after its person stopped sharing it
const MOST = 100 * 2 ** 20;
const refused = (text, status = 400) => Object.assign(new Error(text), { status });
const WARNING = "Anyone who has a link can read the file, and a link lasts 1 hour. .env files and logins are not shared";

function sharesOf(who) {
  const { s3, soon, master } = bucketOf(who);
  const folder = `shared/${createHmac("sha256", master).update(`shared/${who.starter ?? who.person}`).digest("hex").slice(0, 32)}/`;
  return { s3, soon, folder, link: (name) => s3.presign(name, { method: "GET", expiresIn: LINK_S }) };
}

/** file/share */
export async function share({ path }, who) {
  // The computer of the gateway has the keys of guri, and is the one of its owner.
  if (!who.host || who.host === "here") throw refused("only a file of a computer of your own can be shared, not one of the computer of the gateway");
  const shares = sharesOf(who);
  const name = String(path).split("/").filter(Boolean).at(-1)?.replace(/\p{C}/gu, "");
  if (!name) throw refused("say which file to share");
  const key = `${shares.folder}${randomBytes(8).toString("hex")}/${who.bot}/${name}`;
  const run = (program) => who.call("program/run", program);
  await run({ command: ["true"], seconds: 60 }); // a new computer gets its files first
  await filesOf(who).check(); // a bucket with files and without what says which key opens it takes no copies
  await inMachine(run, "share", { path: String(path), put: shares.s3.presign(key, { method: "PUT", expiresIn: PUT_S }), limit: MOST });
  await who.call("view/refresh", { path: "GET /files" });
  // Without the link: the agent could post it where others read.
  return { text: `Shared ${name}. The person finds it in the Files tab. ${WARNING}.` };
}

/** GET /files, the view. */
export async function list(_, who) {
  const shares = sharesOf(who);
  const rows = (await listed(shares, shares.folder)).sort((a, b) => String(b.lastModified).localeCompare(String(a.lastModified))).map(({ key, size }) => {
    const [id, bot, ...rest] = key.slice(shares.folder.length).split("/");
    const name = rest.join("/");
    return {
      id, title: name, text: `From @${bot}, ${size < 1024 ? `${size} B` : size < 2 ** 20 ? `${Math.round(size / 1024)} KB` : `${(size / 2 ** 20).toFixed(1)} MB`}`, status: WARNING,
      actions: [
        { title: "open it", path: "POST /files/:id/open", input: { id }, open: true },
        { title: "stop sharing it", path: "DELETE /files/:id", input: { id }, key: "d", confirm: `Stop sharing ${name}? Its links stop working.` },
      ],
    };
  });
  return { rows: rows.length ? rows : [{ id: "none", title: "Nothing is shared yet", text: "Ask an agent to share a file of its computer", status: WARNING }] };
}

/** POST /files/:id/open: the link is made when it is asked for, so it has its whole hour. */
export async function open({ id }, who) {
  const shares = sharesOf(who);
  const found = /^[0-9a-f]{16}$/.test(id) && (await listed(shares, `${shares.folder}${id}/`))[0];
  if (!found) throw refused("there is no file with that id", 404);
  return { open: shares.link(found.key) };
}

/** DELETE /files/:id */
export async function unshare({ id }, who) {
  if (!/^[0-9a-f]{16}$/.test(id)) throw refused("there is no file with that id", 404);
  const shares = sharesOf(who);
  for (const { key } of await listed(shares, `${shares.folder}${id}/`)) await shares.soon(shares.s3.delete(key));
  return {};
}
