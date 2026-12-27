/**
 * Gives a config.json of before 2027 the names of now, the first time that the gateway opens with it. To stop doing it, delete this file and its two
 * uses, in guri.js and gateway.js, with tests/unit/old-config.test.js.
 */
import { constants, copyFileSync, existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { writeConfig } from "./config.js";

/** The same settings with the names of now, and with the conversations that were pinned in the favorites. */
export const renamed = (old) => favored(named(old));

function favored(config) {
  const talks = Object.entries(config.talks ?? {}).map(([person, all]) => [person, Object.entries(all ?? {})]);
  const isPinned = ([, one]) => one?.pinned === true;
  if (!talks.some(([, all]) => all.some(([, one]) => one?.pinned !== undefined))) return config;
  const { talks: _, ...rest } = config;
  const sidebars = { ...rest.sidebars };
  for (const [person, all] of talks) {
    const pinned = all.filter(isPinned).sort(([, a], [, b]) => (b.at ?? 0) - (a.at ?? 0)).map(([id]) => Number(id));
    if (pinned.length) sidebars[person] = { ...sidebars[person], favorites: [...new Set([...[sidebars[person]?.favorites ?? []].flat(), ...pinned])] };
  }
  const moved = talks.map(([person, all]) => [person, Object.fromEntries(all.filter((one) => !isPinned(one)).map(([id, one]) => [id, { at: one?.at }]))]).filter(([, all]) => Object.keys(all).length);
  return { ...rest, ...(moved.length && { talks: Object.fromEntries(moved) }), ...(Object.keys(sidebars).length && { sidebars }) };
}

/** Any other name at the first level but `talks` was of a plugin, also if it is not there today. */
function named(old) {
  if (["server", "defaults", "plugins", "shortcuts", "sidebars"].some((name) => Object.hasOwn(old, name))) return old;
  const { listen, url, proxies, web, master_key: move_key, keys: people, off, talks, channels: { "/": defaults, ...channels } = {}, ...plugins } = old;
  for (const name of [off ?? []].flat()) plugins[name] = { ...plugins[name], enabled: false };
  const config = JSON.parse(JSON.stringify({ server: { listen, url, proxies, web }, defaults, channels, plugins, shortcuts: { move_key, people }, talks }));
  return Object.fromEntries(Object.entries(config).filter(([, section]) => Object.keys(section ?? {}).length));
}

/** Renames what the file of a folder has, with a copy of the one of before next to it. One that cannot be read stays as it is. */
export function renameConfig(dir) {
  const path = join(dir, "config.json");
  const text = readFileSync(path, "utf8");
  let old;
  try { old = JSON.parse(text); } catch { return; }
  const config = renamed(old);
  if (JSON.stringify(config) === JSON.stringify(old)) return;
  let copy = join(dir, "config.old.json");
  for (let i = 2; existsSync(copy); i++) copy = join(dir, `config.old-${i}.json`);
  copyFileSync(path, copy, constants.COPYFILE_EXCL);
  writeConfig(path, config, text);
  console.log(`config.json has the names of now, with the same settings, and what was pinned is in Favorites. The one of before is in ${basename(copy)}: put it back before you open an older guri, which would turn on the plugins that are off`);
}
