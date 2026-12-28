/**
 * Another user name for a person, with all that is theirs. What is in the database and in the files of the core changes when the gateway
 * opens, before anything reads it: until then renaming.json says what has to be done. So it is all or nothing, also if it is cut in the
 * middle, because what is left there is done again from the start, and doing it twice changes nothing more.
 *
 * What a plugin keeps of a person, and what is sealed for them, has their holder and not their user name, as former.js says, so it does not change.
 */
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { writeConfig, writeWhole } from "./config.js";
import { Fatal } from "./db.js";
import { nameOf } from "./named.js";
import { fold } from "./places.js";
import { ANSWER_MS } from "./reset.js";
import { userName } from "./who.js";

const STEPS_MS = 10_000; // for the steps on their way to end. One that does not is done again when the gateway opens
const orderOf = (dir) => join(dir, "renaming.json");
const PEOPLE = [(config) => config.roles, (config) => config.talks, (config) => config.sidebars, (config) => config.colors, (config) => config.shortcuts?.people];

/** Throws if somebody new cannot have a user name. */
export function checkUserName(db, name) {
  if (!/^[a-z0-9_-]+$/.test(name)) throw new Fatal("a user name can only have lowercase letters, numbers, - and _");
  if (name === "system") throw new Fatal("system is how guri signs what it says itself: choose another name", 400);
  if (db.agent(name)) throw new Fatal(`there is already somebody called ${name}`, 409);
  if (db.channels().some((path) => fold(path.split("/")[0]) === name)) throw new Fatal(`there is already a channel called ${name}`, 409);
}

/** The path of a channel when `from` is called `to`: only the two of a private conversation are names of somebody. */
function pathOf(path, from, to, agents) {
  const [first, second, ...inside] = path.split("/");
  if (second === undefined || !agents.includes(first)) return path;
  return [first, second].map((name) => name === from ? to : name).concat(inside).join("/");
}

/** Without what config.json has for a name that nobody has, which would be of who gets it. */
function forget(config, name, agents) {
  for (const of of PEOPLE) delete of(config)?.[name];
  config.channels = Object.fromEntries(Object.entries(config.channels ?? {}).filter(([path]) => pathOf(path, name, "", agents) === path).map(([path, own]) => {
    const { only, ...rest } = own ?? {};
    return [path, only === name ? rest : own]; // it stays private, and nobody's
  }));
}

function renameIn(config, from, to, agents) {
  for (const of of PEOPLE) {
    const all = of(config);
    if (!all || !(from in all)) continue;
    all[to] = all[from];
    delete all[from];
  }
  config.channels = Object.fromEntries(Object.entries(config.channels ?? {}).map(([path, own]) => [pathOf(path, from, to, agents), own?.only === from ? { ...own, only: to } : own]));
}

function renameRows(db, from, to, agents) {
  const [{ channels }] = db.sql("SELECT coalesce(max(id), 0) AS channels FROM channels"); // a goal that a channel was made with has no time
  const entry = JSON.stringify({ at: Date.now(), by: from, was: { name: from }, channels });
  db.sql("UPDATE agents SET name = ?, log = jsonb_insert(coalesce(log, '[]'), '$[#]', jsonb(?)) WHERE name = ?", to, entry, from); // the messages, the sessions and what they have seen follow it
  db.sql("UPDATE agents SET creator = ? WHERE creator = ?", to, from);
  for (const { id, path } of db.sql("SELECT id, path FROM channels")) {
    const now = pathOf(path, from, to, agents);
    if (now !== path) db.sql("UPDATE channels SET path = ? WHERE id = ?", now, id);
  }
  db.sql("UPDATE messages SET content = jsonb_set(content, '$.by', ?1) WHERE content ->> '$.by' = ?2", to, from);
  for (const table of ["messages", "channels", "agents"]) {
    db.sql(`UPDATE ${table} SET log = (SELECT jsonb_group_array(CASE WHEN value ->> '$.by' = ?2 THEN jsonb_set(value, '$.by', ?1) ELSE jsonb(value) END ORDER BY key) FROM json_each(${table}.log))
      WHERE EXISTS (SELECT 1 FROM json_each(${table}.log) WHERE value ->> '$.by' = ?2)`, to, from);
  }
}

/**
 * Does what renaming.json asks for, if it is there. It is the first thing that a gateway does.
 * @param {import("./db.js").Db} db
 * @param {string} dir
 * @returns {{ person: string, text: string } | undefined} why it could not, and then nothing changed
 * @throws {Fatal} when the database has the new name since before, and a file cannot be written
 */
export function finishRenaming(db, dir) {
  if (!existsSync(orderOf(dir))) return undefined;
  const order = JSON.parse(readFileSync(orderOf(dir), "utf8"));
  const { from, to, files = ["config.json", "bridges.json"].filter((name) => existsSync(join(dir, name))).map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") })) } = order;
  if (!order.files) writeWhole(orderOf(dir), JSON.stringify({ from, to, files }), 0o600); // as they were, also if this is cut and then cannot be done
  const agents = [...db.agents().map(({ name }) => name), from, to];
  const write = (name, text) => writeWhole(join(dir, name), text, name === "bridges.json" ? 0o600 : undefined);
  const done = () => rmSync(orderOf(dir));
  let file;
  try {
    db.db.transaction(() => {
      if (db.agent(from)) {
        checkUserName(db, to);
        renameRows(db, from, to, agents);
      }
      // Last, so when one fails the database is as it was too.
      for (const { name, text } of files) {
        file = join(dir, name);
        const all = JSON.parse(text);
        if (name === "bridges.json") write(name, JSON.stringify({ ...all, links: all.links?.map((link) => link.person === from ? { ...link, person: to } : link) }, null, 2));
        else {
          forget(all, to, agents);
          renameIn(all, from, to, agents);
          writeConfig(join(dir, name), all, text);
        }
      }
    })();
  } catch (error) {
    // An opening that was cut left the new name in the database: with the files of before, the roles and settings would be nobody's.
    if (!db.agent(from)) {
      db.db.close();
      db.lock.close();
      throw new Fatal(`${file} could not be written. ${userName(from)} is ${userName(to)} already, and guri does not open until that file says it too: ${error.message}`);
    }
    for (const { name, text } of files) if (readFileSync(join(dir, name), "utf8") !== text) write(name, text);
    done();
    return { person: from, text: `You are still ${userName(from)}, and nothing changed: ${error.message}` };
  }
  done();
  return undefined;
}

/** @param {import("./guri.js").Guri} guri */
export const usernamePaths = (guri) => ({
  "PUT /username": {
    by: "guest", params: ["name"], texts: ["name"], help: "change your user name. What you wrote, your mentions, your private conversations, your sessions and your settings follow it, and who gets the old one gets nothing of yours. The gateway opens again to do it",
    run({ name: written }, { person }) {
      if (guri.stopped) throw new Fatal("the gateway is closing", 409);
      const name = nameOf(written);
      if (name === person) throw new Fatal(`you are ${userName(name)} already`, 409);
      checkUserName(guri, name);
      writeWhole(orderOf(guri.dir), JSON.stringify({ from: person, to: name }), 0o600);
      void Promise.all([Promise.race([guri.stop(), Bun.sleep(STEPS_MS)]), Bun.sleep(ANSWER_MS)]).then(() => guri.restart());
      return { text: `You are ${userName(name)} as soon as guri opens again, in a moment.` };
    },
  },
});
