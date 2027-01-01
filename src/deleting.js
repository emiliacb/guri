/**
 * Takes away a channel that a view keeps, with all that was said in it, and what was inside goes one level up. Its row stays without a name, and
 * the ones of its messages without what they had: without them the next channel or message could get their ids, which the screens, the computers and the chats keep.
 */
import { setFavorite } from "./arranging.js";
import { renamedSettings, setSidebars, sidebarsOf } from "./config.js";
import { Fatal } from "./db.js";

/** Leaves a message without what it had, but with its row: without one the next message could get its id, and no screen would get that one. */
export function empty(guri, { id, channel, author }) {
  guri.save({ id, channel, author, content: {} });
  guri.sql("UPDATE messages SET log = NULL WHERE id = ?", id);
  guri.onChange({ id, channel });
}

const isInside = (path, above) => path.startsWith(`${above}/`);
const nameIn = (path) => path.slice(path.lastIndexOf("/") + 1);

/** The ones inside have what they got from it as their own, so who could not read one cannot read it in its new place. */
function keepRules(guri, id, path, inside) {
  const { [path]: own } = guri.config.channels;
  for (const one of inside.filter((child) => !guri.fenced(child))) {
    guri.sql(`INSERT INTO seen (agent, channel, joined) SELECT agent, ?, joined FROM seen WHERE channel = ? AND joined <> 0
      ON CONFLICT (agent, channel) DO UPDATE SET joined = excluded.joined WHERE seen.joined = 0`, guri.channelId(one), id);
  }
  if (own) guri.config = { ...guri.config, channels: { ...guri.config.channels, ...Object.fromEntries(inside.map((one) => [one, { ...own, ...guri.config.channels[one] }])) } };
  guri.saveConfig(guri.config);
  if (guri.sealed) for (const one of inside) guri.locks.keyOf(one); // with keys of their own before they move, and it throws if one could not get it
}

/** Where a channel is, and where what it has inside would go. It throws if one of them would have the name of another one there. */
function movesOf(guri, id) {
  const path = guri.channelPath(id);
  const above = path.slice(0, path.lastIndexOf("/"));
  const inside = guri.channels().filter((one) => isInside(one, path) && !one.slice(path.length + 1).includes("/"));
  const placeOf = (one) => `${above}/${nameIn(one)}`;
  const taken = inside.find((one) => guri.placed(placeOf(one)) !== path && guri.exists(placeOf(one)));
  if (taken) throw new Fatal(`there is already a page called ${nameIn(taken)} one level up. Give one of them another name first`, 409);
  return { path, inside, placeOf };
}

/**
 * @param {import("./guri.js").Guri} guri
 * @param {number} id one that is inside another
 * @param {string} by who does it
 */
export async function deleteChannel(guri, id, by) {
  movesOf(guri, id); // before any work is stopped for nothing
  for (let turns = guri.turnsIn(id); turns.length; turns = guri.turnsIn(id)) {
    for (const { stop } of turns) stop(by);
    await Bun.sleep(10);
  }
  guri.readConfig();
  const { path, inside, placeOf } = movesOf(guri, id);
  const [root] = path.split("/");
  if (guri.sealed) guri.locks.keyOf(path); // it throws if it is closed

  const before = guri.config;
  const gone = `${root}/.${id}`;
  const messages = guri.find("c.id = ?", id);
  try {
    keepRules(guri, id, path, inside);
    const kept = guri.config;
    guri.config = { ...kept, channels: Object.fromEntries(Object.entries(kept.channels).filter(([one]) => one !== path)) };
    for (const one of inside) guri.config = { ...guri.config, channels: renamedSettings(guri, one, placeOf(one)) };
    const after = guri.config;
    guri.saveConfig(guri.config = { ...kept, channels: { ...after.channels, ...kept.channels } }); // with both names meanwhile, as in rename()
    guri.db.transaction(() => {
      for (const message of messages) empty(guri, message); // while the settings still say whose key it has
      guri.config = after;
      guri.sql("UPDATE channels SET path = ?, status = NULL, goal = NULL, description = NULL, deadline = NULL, log = NULL, position = NULL WHERE id = ?", gone, id);
      guri.sql("DELETE FROM seen WHERE channel = ?", id);
      for (const one of inside) {
        const [from, to] = [one, placeOf(one)].map((name) => name.slice(root.length + 1));
        guri.change("channels", guri.channelId(one), by, { name: from }, { name: to }, () => guri.moveChannel(one, placeOf(one))); // the links to where it was still find it
      }
    })();
  } catch (error) {
    guri.config = before;
    throw error;
  } finally { guri.saveConfig(guri.config); }
  for (const person of Object.keys(guri.config.sidebars ?? {})) {
    setFavorite(guri, person, id, false);
    if (sidebarsOf(guri.config, person).usual === id) setSidebars(guri, person, { usual: undefined });
  }
  for (const [key, { channel }] of guri.states) if (channel === id) guri.states.delete(key);
  if (guri.sealed) guri.locks.settle();
  guri.attention.forget();
  guri.refreshViewOf(gone);
  guri.onChange();
}
