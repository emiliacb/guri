/** The statuses that a channel or an agent can have. A name is the same one with other capitals, as the one of a place. */
import { COLUMNS } from "./chats.js";
import { Fatal, WORKING } from "./db.js";
import { sameIn, whole, wrongName } from "./places.js";

const LONGEST = 30;

/** A status as it is written where it is, or in what a chat can be put in. What is archived is only what has exactly that one. @param {import("./guri.js").Guri} guri @param {string} name */
export const statusNamed = (guri, name) => name === "archived" ? name : [guri.statuses().map((one) => one.name), [...COLUMNS, "archived"]].map((names) => sameIn(names, whole(name))).find(Boolean) ?? whole(name);

/**
 * Changes a status, or creates it if there is none with that name.
 * @param {import("./guri.js").Guri} guri
 * @param {string} wanted
 * @param {{ rename?: string, remove?: boolean, before?: string | null }} changes
 */
export function editStatus(guri, wanted, { rename, remove, before }) {
  const name = statusNamed(guri, wanted);
  const to = rename ? whole(rename) : name;
  const isThere = (one) => guri.statuses().some((status) => status.name === one);
  const wrong = [name, to].filter((one) => !isThere(one)).map((one) => one.length > LONGEST ? `a status has up to ${LONGEST} characters` : wrongName(one, "status")).find(Boolean);
  if (wrong) throw new Fatal(wrong);
  if (name === WORKING && (remove || to !== name)) throw new Fatal(`${WORKING} is always there, with that name`);
  const same = statusNamed(guri, to);
  if (same !== name && isThere(same)) throw new Fatal(`there is already a status called ${same}`);
  if (remove) guri.sql("DELETE FROM statuses WHERE name = ?", name);
  else guri.sql("INSERT OR IGNORE INTO statuses (name, position) SELECT ?, coalesce(max(position), 0) + 1 FROM statuses", name);
  if (before !== undefined) guri.place("statuses", name, before && statusNamed(guri, before));
  if (to !== name) guri.sql("UPDATE statuses SET name = ? WHERE name = ?", to, name);
  guri.onChange();
}
