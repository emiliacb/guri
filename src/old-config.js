/**
 * Gives a config.json of before 2027 the names of now, the first time that the gateway opens with it. To stop doing it, delete this file and its two
 * uses, in guri.js and gateway.js, with tests/unit/old-config.test.js.
 */
import { constants, copyFileSync, existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { writeConfig } from "./config.js";

/** The same settings with the names of now. Any other name at the first level but `talks` was of a plugin, also if it is not there today. */
export function renamed(old) {
  if (["server", "defaults", "plugins", "shortcuts"].some((name) => Object.hasOwn(old, name))) return old;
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
  console.log(`config.json has clearer names now, with the same settings. The one of before is in ${basename(copy)}: put it back before you open an older guri, which would turn on the plugins that are off`);
}
