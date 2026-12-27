/**
 * The files that an agent shares from its computer: each one as it is, without encryption of ours, in the private bucket, under a folder of the
 * person who asked. It is read with a link that lasts an hour, and whoever has the link can read it.
 */
import { createHmac, randomBytes } from "node:crypto";
import { Fatal } from "guri";
import { bucketOf, inMachine } from "./files.js";

const LINK_S = 3_600;
const MOST = 100 * 2 ** 20;
const WARNING = "Anyone who has a link can read the file, and a link lasts 1 hour. .env files and logins are not shared";

function sharesOf(who) {
  const { s3, soon, master } = bucketOf(who);
  const folder = `shared/${createHmac("sha256", master).update(`shared/${who.starter ?? who.person}`).digest("hex").slice(0, 32)}/`;
  return { s3, soon, folder, link: (name) => s3.presign(name, { method: "GET", expiresIn: LINK_S }) };
}

/** What is under a folder, each with the parts of its name after it. */
async function listed({ s3, soon }, prefix) {
  const found = [];
  for (let startAfter; ;) {
    const { contents = [], isTruncated } = await soon(s3.list({ prefix, startAfter }));
    found.push(...contents);
    if (!isTruncated) return found;
    startAfter = found.at(-1).key;
  }
}

/** file/share */
export async function share({ path }, who) {
  // The computer of the gateway has the keys of guri, and is the one of its owner.
  if (!who.host || who.host === "here") throw new Fatal("only a file of a computer of your own can be shared, not one of the computer of the gateway", 400);
  const shares = sharesOf(who);
  const name = String(path).split("/").filter(Boolean).at(-1)?.replace(/\p{C}/gu, "");
  if (!name) throw new Fatal("say which file to share", 400);
  const key = `${shares.folder}${randomBytes(8).toString("hex")}/${who.bot}/${name}`;
  const run = (program) => who.call("program/run", program);
  await run({ command: ["true"], seconds: 60 }); // a new computer gets its files first
  await inMachine(run, "share", { path: String(path), put: shares.s3.presign(key, { method: "PUT", expiresIn: LINK_S }), limit: MOST });
  await who.call("view/refresh", { path: "GET /files" });
  return { text: `Shared: [${name.replace(/[[\]]/g, "")}](${shares.link(key)})\nGive the person this link, and tell them: ${WARNING}.` };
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
        { title: "open it", open: shares.link(key) },
        { title: "stop sharing it", path: "DELETE /files/:id", input: { id }, key: "d", confirm: `Stop sharing ${name}? Its links stop working.` },
      ],
    };
  });
  return { rows: rows.length ? rows : [{ id: "none", title: "Nothing is shared yet", text: "Ask an agent to share a file of its computer", status: WARNING }] };
}

/** DELETE /files/:id */
export async function unshare({ id }, who) {
  if (!/^[0-9a-f]{16}$/.test(id)) throw new Fatal("there is no file with that id", 404);
  const shares = sharesOf(who);
  for (const { key } of await listed(shares, `${shares.folder}${id}/`)) await shares.soon(shares.s3.delete(key));
  return {};
}
