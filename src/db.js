/**
 * How to read and change what guri keeps in chat.db. The tables are in schema.sql, and the rules about who can do what are in guri.js.
 */
import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import SCHEMA from "./schema.sql" with { type: "text" };

/** What a channel has besides its messages. */
export const FIELDS = ["status", "goal", "description", "deadline"];
/** The status of the channels where a bot is answering. */
export const WORKING = "working";

const PRAGMAS = "PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;";

/** An error that retrying will not fix. With a `status`, it is the one of the answer to the request that got it. */
export class Fatal extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function checkDeadline(text) {
  if (!/^\d{4}-\d\d-\d\d( \d\d:\d\d)?$/.test(text) || Number.isNaN(Date.parse(text.replace(" ", "T")))) throw new Fatal("write the deadline like 2027-01-31, or 2027-01-31 18:00");
}

/** Only one process can work on a folder at a time. */
export class Db {
  /** @param {string} dir */
  constructor(dir) {
    mkdirSync(dir, { recursive: true });
    this.lock = new Database(join(dir, "lock.db"), { create: true }); // held open so nobody else takes it
    try {
      this.lock.exec("PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE;");
    } catch { throw new Fatal(`another guri is already using ${dir}`); }

    this.db = new Database(join(dir, "chat.db"), { create: true, strict: true });
    const [{ version }] = this.sql("SELECT sqlite_version() AS version");
    if (Bun.semver.order(version, "3.45.0") < 0) throw new Fatal(`the SQLite of this computer is ${version}, and guri needs 3.45 or later. On a Mac it comes with the system: update macOS`);
    this.db.exec(PRAGMAS);
    this.db.exec(SCHEMA);
    for (const table of ["channels", "agents"]) if (!this.sql("SELECT 1 FROM pragma_table_info(?) WHERE name = 'log'", table).length) this.db.exec(`ALTER TABLE ${table} ADD COLUMN log BLOB`);
  }

  sql = (query, ...values) => this.db.query(query).all(...values);
  /** @returns {Member[]} in their order, with the paths of their channels */
  agents = () => this.sql(`
    SELECT a.name, a.model, a.password, a.profile, a.color, a.salt, a.subscriptions, s.name AS status,
      (SELECT json_group_array(c.path) FROM json_each(a.channels) j JOIN channels c ON c.id = j.value) AS channels
    FROM agents a LEFT JOIN statuses s ON s.id = a.status ORDER BY a.position IS NULL, a.position, a.id`)
    .map((row) => ({ ...row, status: row.status ?? undefined, channels: JSON.parse(row.channels), subscriptions: JSON.parse(row.subscriptions) }));
  /** @returns {Member | undefined} */
  agent = (name) => this.agents().find((agent) => agent.name === name);
  /** Whoever created this guri. */
  owner = () => this.sql("SELECT name FROM agents WHERE password IS NOT NULL ORDER BY id LIMIT 1")[0]?.name;

  /**
   * @param {string} where a condition on messages, as m
   * @param {...any} values
   * @returns {Message[]} oldest first
   */
  find(where, ...values) {
    const rows = this.sql(`
      SELECT m.id, c.id AS channel, c.path, a.name AS author, a.model IS NULL AS person, json(m.content) AS content, m.read, m.at
      FROM messages m JOIN channels c ON c.id = m.channel JOIN agents a ON a.id = m.author WHERE ${where} ORDER BY m.id`, ...values);
    return rows.map((row) => {
      const { log = [], ...content } = JSON.parse(row.content);
      const texts = log.filter(({ was }) => "text" in was);
      const { by: author, at } = texts.at(-1) ?? {};
      return { ...row, person: Boolean(row.person), content, ...(author && { edited: { author, at, versions: texts.length + 1 }, said: texts[0].was.text }) };
    });
  }

  /**
   * Changes a row and says it in its log, in one step: who did it, when, and what the fields that changed had before.
   * @param {"messages" | "channels" | "agents"} table a message has its log inside its content
   * @param {number | string} id the name, for an agent
   * @param {string} by
   * @param {Record<string, any>} before what it has
   * @param {Record<string, any>} after the fields to change. Never one that is a secret
   * @param {() => void} save
   * @returns {boolean} whether something was not the same
   */
  change(table, id, by, before, after, save) {
    const changed = Object.keys(after).filter((field) => after[field] !== undefined && (after[field] ?? null) !== (before[field] ?? null));
    if (!changed.length) return false;
    const entry = { at: Date.now(), by, was: Object.fromEntries(changed.map((field) => [field, before[field] ?? null])) };
    const add = (log) => `jsonb_insert(coalesce(${log}, '[]'), '$[#]', jsonb(?))`;
    this.db.transaction(() => {
      save();
      this.sql(table === "messages" ? `UPDATE messages SET content = jsonb_set(content, '$.log', ${add("content -> '$.log'")}) WHERE id = ?` : `UPDATE ${table} SET log = ${add("log")} WHERE ${table === "agents" ? "name" : "id"} = ?`, JSON.stringify(entry), id);
    })();
    return true;
  }

  /** @returns {{ at: number, by: string, was: Record<string, any> }[]} oldest first */
  logOf = (table, id) => JSON.parse(this.sql(`SELECT json(${table === "messages" ? "content -> '$.log'" : "log"}) AS log FROM ${table} WHERE ${table === "agents" ? "name" : "id"} = ?`, id)[0]?.log ?? "[]");

  /** Changes fields of the content of a message. */
  amend = ({ id, content }, by, fields) => this.change("messages", id, by, content, fields, () => this.sql("UPDATE messages SET content = jsonb_patch(content, jsonb(?)) WHERE id = ?", JSON.stringify(fields), id));

  /** @returns {{ author: string, at: number, text: string }[]} the texts that a message had, oldest first, and the one of now */
  versions({ id, author, at, content }) {
    const changes = this.logOf("messages", id).filter(({ was }) => "text" in was);
    return [{ author, at }, ...changes.map((one) => ({ author: one.by, at: one.at }))].map((one, i) => ({ ...one, text: changes[i]?.was.text ?? content.text }));
  }

  /**
   * @param {Draft} draft
   * @returns {Message}
   */
  save({ id = null, channel, author, content, read = null }) {
    const [saved] = this.sql(`
      INSERT INTO messages (id, channel, author, content, read, at)
      SELECT $id, $channel, a.id, jsonb($content), $read, $at FROM agents a WHERE a.name = $author
      ON CONFLICT (id) DO UPDATE SET content = excluded.content RETURNING id`, { id, channel, author, content: JSON.stringify(content), read, at: Date.now() });
    return this.find("m.id = ?", saved.id)[0];
  }

  // The channels, and the statuses that they and the agents have

  /** The id of a channel, which this creates if there is none with that path. */
  channelId(path) {
    const find = () => this.sql("SELECT id FROM channels WHERE path = ?", path)[0]?.id;
    return find() ?? (this.sql("INSERT INTO channels (path) VALUES (?)", path), find());
  }
  channelPath = (id) => this.sql("SELECT path FROM channels WHERE id = ?", id)[0]?.path;
  /** Changes the path of a channel, and of the ones inside. */
  moveChannel = (from, to) => this.sql("UPDATE channels SET path = $to || substr(path, length($from) + 1) WHERE path = $from OR substr(path, 1, length($from) + 1) = $from || '/'", { from, to });

  /** @returns {{ id: number, path: string, status?: string, goal?: string, description?: string, deadline?: string }[]} in their order, with what each one has */
  channelRows = () => this.sql(`
    SELECT c.id, c.path, s.name AS status, c.goal, c.description, c.deadline FROM channels c LEFT JOIN statuses s ON s.id = c.status
    ORDER BY c.position IS NULL, c.position, c.path`).map((row) => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null)));
  channels = () => this.sql("SELECT path FROM channels ORDER BY path").map(({ path }) => path);
  /** @returns {{ name: string, key: string | null, pinned: number, collapsed: number }[]} in their order */
  statuses = () => this.sql("SELECT name, key, pinned, collapsed FROM statuses ORDER BY pinned DESC, position");

  /** Puts one before another, or at the end, and numbers them all again. */
  place(table, column, names, name, before) {
    const others = names.filter((other) => other !== name);
    const at = others.indexOf(before);
    others.splice(at < 0 ? others.length : at, 0, name);
    this.db.transaction(() => others.forEach((other, i) => this.sql(`UPDATE ${table} SET position = ? WHERE ${column} = ?`, i, other)))();
  }

  /** @returns {number | null} the id of a status, or nothing without a name */
  statusId(name) {
    if (!name) return null;
    if (name === WORKING) throw new Fatal(`a channel is ${WORKING} only while a bot answers in it`);
    const [status] = this.sql("SELECT id FROM statuses WHERE name = ?", name);
    if (!status) throw new Fatal(`there is no status called ${name}. Create it first`);
    return status.id;
  }

  /**
   * @param {string} name of an agent
   * @param {{ status?: string, model?: string, color?: string, profile?: string, before?: string | null }} changes as in editChannel(), but `before` is the name of another agent
   * @param {string} by who does it
   */
  editAgent(name, { status, model, color, profile, before }, by) {
    const after = Object.fromEntries(Object.entries({ status, model, color, profile }).filter(([, value]) => value !== undefined).map(([field, value]) => [field, value || null]));
    const values = { ...after, ...("status" in after && { status: this.statusId(after.status) }) };
    this.change("agents", name, by, this.agent(name), after, () => {
      for (const [field, value] of Object.entries(values)) this.sql(`UPDATE agents SET ${field} = ? WHERE name = ?`, value, name);
    });
    if (before !== undefined) this.place("agents", "name", this.agents().map((agent) => agent.name), name, before);
  }

  /** @param {string | null} hash of the password of a person, or nothing to take their access away. The log only says whether they had it */
  editPassword(name, hash, by) {
    const save = () => this.sql("UPDATE agents SET password = ? WHERE name = ?", hash, name);
    if (!this.change("agents", name, by, { access: Boolean(this.agent(name).password) }, { access: Boolean(hash) }, save)) save();
  }

  /**
   * @param {number} id of a channel
   * @param {Record<string, any>} changes the FIELDS to change, empty to remove one, and `before`, the id of another channel to put it there, or null for the end
   * @param {string} by who does it
   */
  editChannel(id, { before, ...changes }, by) {
    const after = Object.fromEntries(FIELDS.filter((field) => changes[field] !== undefined).map((field) => [field, String(changes[field] ?? "").trim() || null]));
    if (after.deadline) checkDeadline(after.deadline);
    const values = { ...after, ...("status" in after && { status: this.statusId(after.status) }) };
    this.change("channels", id, by, this.channelRows().find((row) => row.id === id), after, () => {
      for (const [field, value] of Object.entries(values)) this.sql(`UPDATE channels SET ${field} = ? WHERE id = ?`, value, id);
    });
    if (before !== undefined) this.place("channels", "id", this.channelRows().map((row) => row.id), id, before);
  }

  /**
   * Changes a status, or creates it if there is none with that name.
   * @param {string} name
   * @param {{ pinned?: boolean, collapsed?: boolean, key?: string, rename?: string, remove?: boolean, before?: string | null }} changes
   */
  editStatus(name, { pinned, collapsed, key, rename, remove, before }) {
    if (![name, rename ?? name].every((one) => /^[^\s/@#][^\n/]{0,29}$/.test(one))) throw new Fatal("a status needs a name, of up to 30 characters and without /");
    if (name === WORKING && (remove || (rename && rename !== name))) throw new Fatal(`${WORKING} is always there, with that name`);
    if (key && [...key].length !== 1) throw new Fatal("the key of a status is one character");
    if (rename && rename !== name && this.statuses().some((one) => one.name === rename)) throw new Fatal(`there is already a status called ${rename}`);
    if (remove) this.sql("DELETE FROM statuses WHERE name = ?", name);
    else this.sql("INSERT OR IGNORE INTO statuses (name, position) SELECT ?, coalesce(max(position), 0) + 1 FROM statuses", name);

    const set = (column, value) => this.sql(`UPDATE statuses SET ${column} = ? WHERE name = ?`, value, name);
    if (pinned !== undefined) set("pinned", pinned ? 1 : 0);
    if (collapsed !== undefined) set("collapsed", collapsed ? 1 : 0);
    if (key) this.sql("UPDATE statuses SET key = NULL WHERE key = ?", key);
    if (key !== undefined) set("key", key || null);
    if (before !== undefined) this.place("statuses", "name", this.statuses().map((status) => status.name), name, before);
    if (rename) set("name", rename);
  }
}
