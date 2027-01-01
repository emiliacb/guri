/**
 * Start from zero: what was said, and who else was there, goes. The owner stays, with their settings. The gateway opens again right
 * after, so nothing of before stays in memory. A screen knows that it happened by `first` in the hello of its stream.
 */
import { closeSync, copyFileSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { RESET, writeConfig, writeWhole } from "./config.js";
import { Fatal } from "./db.js";
import { forgetErrors } from "./errors.js";
import { BOT } from "./guri.js";
import { needOpens, reopen } from "./restart.js";

const FOLDERS = ["images", "workspace"];
const PLUGIN_MS = 30_000; // for each one to forget. Meanwhile guri is closed

/** The folder of the next copy. None is written over. */
function copyOf(dir) {
  let path = join(dir, "before-reset");
  for (let i = 2; existsSync(path); i++) path = join(dir, `before-reset-${i}`);
  return path;
}

/** So a power cut after the delete does not leave a copy that was only in memory. */
function sync(path) {
  const file = openSync(path, "r");
  try { fsyncSync(file); } finally { closeSync(file); }
}

/** The ones that other services keep, which only their owner can delete. */
function machinesOf(guri) {
  const counts = Object.entries(Object.groupBy(guri.machines, ({ host }) => host)).map(([host, all]) => `${all.length} in ${guri.hosts.titleOf(host)}`);
  return counts.length ? ` Machines in other services, look there for the ones that stay: ${counts.join(", ")}.` : "";
}

/** The option of the settings. */
export function resetOption(guri) {
  const owner = guri.owner();
  return {
    name: "reset", type: "action", title: "Start from zero", label: "Start from zero", danger: true,
    help: "Goes: channels, messages, wiki pages, routines, private conversations, stickers, the other people, and the agents that somebody made. Stays: you, with your password and accounts, the settings, the statuses, the plugins with their keys, and the agents that come with guri",
    confirm: `A copy of the database, the pictures and the files of the agents stays in ${copyOf(guri.dir)}.${machinesOf(guri)}`,
    fields: [{ name: "name", title: `Write ${owner} to confirm`, type: "write" }],
    change: { path: "POST /reset", input: {} },
  };
}

/** Copies the database and the files that are rewritten, takes the folders there, then changes the ones of the core. The database and the folders, all or none. */
function wipe(guri, owner, agents, copy) {
  const { dir } = guri;
  const [last] = guri.sql("SELECT (SELECT coalesce(max(id), 0) FROM messages) AS message, (SELECT coalesce(max(id), 0) FROM channels) AS channel");
  // No id is used again: machines, copies and files of the plugins are named by the one of their channel.
  const [channel, message] = [last.channel + 1, last.message + 1];

  const path = join(dir, "config.json");
  const before = readFileSync(path, "utf8");
  const config = JSON.parse(before);
  let links;
  const moved = [];
  const change = guri.db.transaction(() => {
    for (const table of ["seen", "messages", "channels", "invites"]) guri.sql(`DELETE FROM ${table}`);
    guri.sql("DELETE FROM sessions WHERE agent <> ?", owner);
    guri.sql("DELETE FROM agents WHERE name NOT IN (?, ?)", owner, BOT);
    guri.sql("UPDATE agents SET status = NULL, position = NULL, keys = '{}', key = json_remove(key, '$.was', '$.held'), told = ? WHERE name = ?", message, owner);
    // The row stays, or the channel below would take its name from it.
    guri.sql("UPDATE agents SET model = ?, fullname = NULL, profile = NULL, color = NULL, picture = NULL, creator = NULL, status = NULL, position = NULL, log = NULL, key = NULL, keys = '{}' WHERE name = ?", guri.models[0].name, BOT);
    guri.sql("INSERT INTO channels (id, path) VALUES (?, ?)", channel, `${BOT}/${owner}`);
    guri.sql("INSERT INTO seen (agent, channel, message) VALUES (?, 0, ?)", owner, last.message);

    const places = config.sidebars?.[owner]?.places;
    const keys = config.shortcuts?.people?.[owner];
    const colors = config.colors?.[owner];
    Object.assign(config, { channels: {}, agents: config.agents && Object.fromEntries(Object.entries(config.agents).filter(([name]) => agents.includes(name))), roles: undefined, talks: undefined, sidebars: places && { [owner]: { places } }, colors: colors && { [owner]: colors } });
    if (config.shortcuts) config.shortcuts.people = keys && { [owner]: keys };
    if (config.defaults?.bots) config.defaults.bots = [BOT]; // the ones of the plugins are added again when it opens
    guri.config = config;
    guri.save({ id: message, channel, author: BOT, content: { text: `This guri started from zero. A copy of what was here before is in ${copy}.${machinesOf(guri)}`, system: true } });
    links = existsSync(guri.bridges.path) && guri.bridges.read().links.filter((link) => link.person === owner).map((link) => ({ ...link, channel }));
  });

  mkdirSync(copy, { mode: 0o700 });
  try {
    guri.sql("VACUUM INTO ?", join(copy, "chat.db"));
    for (const file of readdirSync(dir)) if (file.endsWith(".json")) copyFileSync(join(dir, file), join(copy, file)); // the core's, and what plugins keep
    // Before the delete: a gateway that ends in the middle must not leave the files of before to the new agents.
    for (const folder of FOLDERS) {
      if (!existsSync(join(dir, folder))) continue;
      renameSync(join(dir, folder), join(copy, folder));
      moved.push(folder);
    }
    for (const file of readdirSync(copy, { withFileTypes: true })) if (file.isFile()) sync(join(copy, file.name));
    sync(copy);
    sync(dir);
    change();
  } catch (error) {
    for (const folder of moved) renameSync(join(copy, folder), join(dir, folder));
    rmSync(copy, { recursive: true }); // after: if one of them cannot go back, it is only here
    throw error;
  }
  // Only once the database changed: with the old channels back, a config without them would make the private ones public.
  writeConfig(path, config, before);
  const { picture } = guri.agent(owner);
  if (picture && existsSync(join(copy, "images", picture))) {
    mkdirSync(guri.images, { recursive: true });
    copyFileSync(join(copy, "images", picture), join(guri.images, picture));
  }
  forgetErrors(dir);
  if (links) writeWhole(guri.bridges.path, JSON.stringify({ links, sent: {} }, null, 2), 0o600);
}

async function reset(guri, name, person) {
  const owner = guri.owner();
  if (name !== owner) throw new Fatal(`nothing changed. To start from zero, write ${owner}`, 400);
  if (!guri.models.length) throw new Fatal("nothing changed. Turn on a plugin with models first", 409);
  // The one that still opens the messages is in the row of who was the owner before, which goes.
  if (guri.sealed && !guri.locks.rowOf(owner).gate) throw new Fatal("nothing changed. Get a recovery code in your profile first", 409);
  await needOpens(guri, person);
  if (guri.stopped) throw new Fatal("the gateway is closing", 409); // two that asked at once waited for the same check
  guri.people.needOwner({ person });

  const stopped = guri.stop();
  for (const { stop } of guri.turns.values()) stop.abort(person);
  try {
    await stopped;
    const copy = copyOf(guri.dir);
    const agents = [owner, BOT, ...guri.models.flatMap(({ agent }) => agent ?? [])];
    wipe(guri, owner, agents, copy);

    const failed = [];
    for (const path of [...guri.paths.keys()].filter((one) => RESET.test(one))) {
      await Promise.race([guri.call(path, { owner: guri.holderOf(owner), agents, copy }, { person }), Bun.sleep(PLUGIN_MS).then(() => { throw new Error("it did not answer"); })]).catch((error) => failed.push(`${path}: ${error.message}`));
    }
    if (failed.length) console.error(`start from zero: ${failed.join(". ")}`);
    return { text: `Started from zero. The copy is in ${copy}.${machinesOf(guri)}${failed.length ? ` A plugin kept what it had: ${failed.join(". ")}` : ""}` };
  } finally { reopen(guri); } // also after a failure: the gateway has stopped
}

/** @param {import("./guri.js").Guri} guri */
export const resetPaths = (guri) => ({
  "POST /reset": {
    by: "owner", params: ["name"], help: "start from zero: delete the channels, the messages, the other people and the agents that somebody made. name is the one of the owner, to confirm",
    run: ({ name }, { person }) => reset(guri, name, person),
  },
});
