/**
 * How to read and change what guri keeps in chat.db. The tables are in schema.sql, and the rules about who can do what are in guri.js.
 */
import { Database } from "bun:sqlite";
import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { Locks } from "./locks.js";
import { namesOf, textOfNow, withNamesOfNow, withTextsOfNow } from "./former.js";
import { sameIn } from "./places.js";
import { CLOSED, WORDS, closed, hide, hideWords, placeOf, show, showWords } from "./sealed.js";
import SCHEMA from "./schema.sql" with { type: "text" };

/** What a channel has besides its messages. */
export const FIELDS = ["status", "goal", "description", "deadline"];
/** The status of the channels where a bot is answering. */
export const WORKING = "working";
export const EMPTY = "that file is empty";

/** The name that what a chat is opened with has in its first message, in chat.db. */
export const SAVED = "task";
/** What the first message of a chat has: `from` which channel it was opened, the chats that it `waits` for, and if a person started it `anyway`. Between people, `to` is the one in charge of it, and `offered` the bot that proposed it. The others have nothing. */
export const opens = (message) => message?.content[SAVED];

/** Whether a path is the one that is left of a channel that was deleted: no name is a dot and a number. */
export const isGone = (path) => /\/\.\d+(\/|$)/.test(path);

/** What jsonb_patch() of SQLite does: a null takes a field away, also inside another one. */
function patched(value, fields) {
  const after = { ...value };
  for (const [field, one] of Object.entries(fields)) {
    if (one === null) delete after[field];
    else after[field] = one && typeof one === "object" && !Array.isArray(one) ? patched(after[field], one) : one;
  }
  return after;
}

const FLUSH_MS = 1_000; // until it tries again to empty the file with the last writes

/** What is left of a deleted message, so what came because of it still knows from where. */
const STAYS = ["once", "via", "host", "asked", "routine", "quote"];
/** How a row of each table is named here. */
const KEYS = { messages: "id", channels: "id", agents: "name", statuses: "name" };

// What is deleted is overwritten, and nothing is sorted in a file: a text that was in clear, or sealed with an old key, must not stay behind.
const PRAGMAS = "PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON; PRAGMA temp_store = MEMORY;";

/** The changes that can make another channel decide who reads a path: a channel or an agent that is new or gone, or a path that is another one. */
const NAMES = /^\s*(INSERT INTO|DELETE FROM) (agents|channels)\b|^\s*UPDATE channels SET path\b/i;

/** The changes of the people and the bots. One of a status is also of the agents that have it. */
const PEOPLE = /^\s*(INSERT|UPDATE|DELETE)\b[^]*\b(agents|statuses)\b/i;

const MESSAGES = `
  SELECT m.id, c.id AS channel, c.path, m.author, a.id AS writer, a.model IS NULL AS person, json(m.content) AS content, json(m.log) AS log, m.read, m.at
  FROM messages m JOIN channels c ON c.id = m.channel JOIN agents a ON a.name = m.author`;

/** An error that retrying will not fix. With a `status`, it is the one of the answer to the request that got it. */
const calledIn = ({ former }, name, at) => former.get(name)?.find(({ until }) => until >= at)?.name ?? name;

export class Fatal extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** Throws if the input lacks something that a path needs, or has something else than the text that it takes. */
export function need({ params = [], texts = [], tool }, input, bot = false) {
  const missing = (bot ? tool?.params ?? params : params).find((param) => !param.endsWith("?") && [undefined, null, ""].includes(input[param]));
  if (missing) throw new Fatal(missing === "data" && input.data === "" ? EMPTY : `"${missing}" is missing`, 400);
  const other = texts.find((name) => input[name] != null && typeof input[name] !== "string"); // or String() would save it as something else
  if (other) throw new Fatal(`"${other}" has to be a text`, 400);
}

/** Whether the tables are the ones of before, which had the channels of each agent in a column. With a -wal it is only read, or closing it would change the file. Without one it cannot be only read, and nothing changes. */
function isOld(path) {
  if (!existsSync(path)) return false;
  const db = new Database(path, existsSync(`${path}-wal`) ? { readonly: true } : { readwrite: true });
  try { return db.query("SELECT 1 FROM pragma_table_info('agents') WHERE name = 'channels'").all().length > 0; } finally { db.close(); }
}

/** Only one process can work on a folder at a time. */
export class Db {
  /**
   * @param {string} dir
   * @param {Buffer} [key] the one that opens the messages, if they are sealed. It is never in the folder
   */
  constructor(dir, key) {
    mkdirSync(dir, { recursive: true });
    try { chmodSync(dir, 0o700); } catch {} // another user of this computer would read every message. The folder can be of somebody else, like the disk of a server
    this.lock = new Database(join(dir, "lock.db"), { create: true }); // held open so nobody else takes it
    try {
      this.lock.exec("PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE;");
    } catch { throw new Fatal(`another guri is already using ${dir}`); }

    const path = join(dir, "chat.db");
    if (isOld(path)) {
      this.lock.close();
      throw new Fatal(`${path} is from an older guri, and has to be converted before this one opens it`);
    }
    this.db = new Database(path, { create: true, strict: true });
    const [{ version }] = this.sql("SELECT sqlite_version() AS version");
    if (Bun.semver.order(version, "3.45.0") < 0) throw new Fatal(`the SQLite of this computer is ${version}, and guri needs 3.45 or later. On a Mac it comes with the system: update macOS`);
    this.db.exec(PRAGMAS);
    this.db.exec(SCHEMA);
    for (const column of ["fullname", "picture", "creator"]) this.addColumn("agents", column, "TEXT");
    this.addColumn("channels", "picture", "TEXT");
    /** Whether the messages are sealed, as sealed.js says. Only the owner makes them so, with convert() of locks.js. */
    this.sealed = this.sql("PRAGMA user_version")[0].user_version === 1;
    try {
      // Whoever can write the file could say that it is in clear, and everything new would be written so.
      if (!this.sealed && (key || this.sql("SELECT 1 FROM messages WHERE content ->> '$.sealed' IS NOT NULL LIMIT 1").length)) throw new Fatal(`${dir} says that its messages are in clear, and they were encrypted. If you turned the encryption off or put back the copy from before, take their key away first: it is in the keychain, as "messages of ${dir}", or in GURI_KEY`);
      if (this.sealed && !key) throw new Fatal(`the messages of ${dir} are encrypted, and their key is not in the keychain of this computer, as "messages of ${dir}". If you moved the folder, it has the name of before. Open the gateway with it in GURI_KEY, or with the recovery code of the owner in GURI_CODE`);
      this.locks = new Locks(this, key);
    } catch (error) {
      this.db.close();
      this.lock.close();
      throw error;
    }
  }

  /**
   * From now on what is said here is sealed.
   * @param {Buffer} key the one of the gateway
   */
  seal(key) {
    this.db.exec("PRAGMA user_version = 1");
    this.sealed = true;
    this.locks.key = key;
  }

  /** Adds a column that a table of before does not have. */
  addColumn(table, column, type) {
    if (!this.sql(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = ?`, column).length) this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }

  /** Whether a channel decides who reads it apart from the one above, as a private one does. */
  fenced() { return false; }
  /** Whether the gateway opens a channel with nobody there, as it does where a bot reads. */
  byItself() { return true; }
  /** Whether a person is in a channel. */
  isIn() { return false; }

  sql = (query, ...values) => {
    if (NAMES.test(query)) this.locks?.roots.clear();
    if (PEOPLE.test(query)) this.kept = undefined;
    return this.db.query(query).all(...values);
  };
  /** The people and the bots, which each message asks for many times. They are kept until sql() writes one, and frozen because everybody gets the same ones. */
  everybody() {
    if (this.kept) return this.kept;
    const people = this.sql(`SELECT id, name, (SELECT json_group_array(json_object('at', value ->> '$.at', 'was', value ->> '$.was.name', 'channels', value ->> '$.channels')) FROM json_each(log) WHERE json_type(value, '$.was.name') IS NOT NULL) AS names FROM agents WHERE model IS NULL`);
    const names = namesOf(people.map((one) => ({ ...one, names: JSON.parse(one.names) })));
    const list = Object.freeze(this.sql("SELECT name, fullname, model, password, profile, color, picture, creator, salt, subscriptions, status FROM agents ORDER BY position IS NULL, position, id")
      .map((row) => Object.freeze({ ...row, ...(names.former.size && row.profile && withTextsOfNow({ profile: row.profile }, this.savedLogOf("agents", row.name), (name, at) => calledIn(names, name, at), 0)), status: row.status ?? undefined, subscriptions: JSON.parse(row.subscriptions, (_, value) => Object.freeze(value)) })));
    // Who got it from another one has in their log, as the last thing that says it, that they were not the owner. If nobody has, it is the first person.
    const [first] = this.sql("SELECT name FROM agents WHERE password IS NOT NULL ORDER BY (SELECT value ->> '$.was.owner' FROM json_each(log) WHERE json_type(value, '$.was.owner') IS NOT NULL ORDER BY key DESC LIMIT 1) = 0 DESC, id LIMIT 1");
    const all = { list, byName: new Map(list.map((agent) => [agent.name, agent])), owner: first?.name, ...names };
    if (!this.db.inTransaction) this.kept = all; // or what a transaction that fails wrote would stay
    return all;
  }
  /** @returns {readonly Member[]} in their order */
  agents = () => this.everybody().list;
  /** @returns {Member | undefined} */
  agent = (name) => this.everybody().byName.get(name);
  /** Whoever created this guri, or got it with PUT /owner. */
  owner = () => this.everybody().owner;
  /** What names a person outside the database, which another user name does not change, and nobody who gets their old one has. */
  holderOf = (name) => this.everybody().holders.get(name) ?? name;
  /** The user name of now of who that is. */
  heldBy = (holder) => this.everybody().held.get(holder) ?? holder;
  /** When somebody changed their user name last, or 0. */
  renamedAt = () => Math.max(0, ...[...this.everybody().former.values()].flat().map(({ until }) => until));
  /** The user name of now of who had one at some time. */
  calledNow = (name, at) => calledIn(this.everybody(), name, at);
  /** When a channel was made, as far as the user names that changed can tell: only the ones that changed before it count. */
  bornAt = (channel) => Math.max(0, ...[...this.everybody().former.values()].flat().filter(({ channels }) => channels < channel).map(({ until }) => until + 1));

  /**
   * @param {string} where a condition on messages, as m
   * @param {...any} values
   * @returns {Message[]} oldest first
   */
  find(where, ...values) { return [...this.each(where, ...values)]; }

  /** The same, one at a time, so they do not have to be all in memory. Nothing else can ask for the same ones until it ends. */
  *each(where, ...values) { for (const row of this.db.query(`${MESSAGES} WHERE ${where} ORDER BY m.id`).iterate(...values)) yield this.messageOf(row); }

  /** A row as a message, with the user names of now. In a sealed database, one whose key is not open, or that is not where it was sealed, has only what is in clear, and says that it is `closed`. */
  messageOf(row) {
    const message = this.savedOf(row);
    if (!this.everybody().former.size) return message;
    const { at, content, edited, said } = message;
    return { ...message, content: withNamesOfNow(content, this.calledNow, at, edited?.at), ...(said && { said: textOfNow(said, this.calledNow, at) }) };
  }

  /** The same with what is saved, which is what a change of it starts from. */
  savedOf({ id, channel, path, author, writer, person, content, log, read, at }) {
    const key = this.sealed && this.locks.open.get(this.locks.rootOf(path));
    const open = (stored, when) => {
      if (!this.sealed) return stored;
      try { return show(key, placeOf({ channel, id, writer, at }, when), stored); } catch { return closed(stored); }
    };
    const message = { id, channel, path, author, person: Boolean(person), content: open(JSON.parse(content)), read, at };
    const texts = log ? JSON.parse(log).filter(({ was }) => "text" in was) : [];
    const last = texts.at(-1);
    return last ? { ...message, edited: { author: last.by, at: last.at, versions: texts.length + 1 }, said: open(texts[0].was, texts[0].at).text } : message;
  }

  /**
   * The messages of some channels whose text is one that is looked for. Each one is opened in memory, the newest first, until there
   * are enough: there is no index of words, and nothing of what they say is written anywhere.
   * @param {string | ((content: Record<string, any>) => boolean)} wanted some words, or what says whether it is one
   * @param {number[]} channels
   * @param {{ after?: number, before?: number, most?: number }} [which]
   * @returns {Message[]} oldest first
   */
  search(wanted, channels, { after = 0, before = Number.MAX_SAFE_INTEGER, most = 50, test } = {}) {
    const words = String(wanted).toLowerCase();
    const isFound = typeof wanted === "function" ? wanted : ({ text }) => text.toLowerCase().includes(words);
    const found = [];
    for (const row of this.db.query(`${MESSAGES} WHERE m.channel IN (SELECT value FROM json_each(?)) AND m.id > ? AND m.id < ? AND m.content ->> '$.text' <> '' ORDER BY m.id DESC`).iterate(JSON.stringify(channels), after, before)) {
      const message = this.messageOf(row);
      if (!message.content.closed && isFound(message.content) && (!test || test(message)) && found.push(message) === most) break;
    }
    return found.reverse();
  }

  /**
   * Changes a row and says it in its log, in one step: who did it, when, and what the fields that changed had before.
   * @param {"messages" | "channels" | "agents"} table
   * @param {number | string} id the name, for an agent
   * @param {string} by
   * @param {Record<string, any>} before what it has
   * @param {Record<string, any>} after the fields to change. Never one that is a secret
   * @param {() => void} save
   * @param {(entry: object) => object} [kept] what the log keeps of the entry, if not all of it as it is
   * @param {Record<string, any>} [shown] what it has with the user names of now: the same @name can be somebody else
   * @returns {boolean} whether something was not the same
   */
  change(table, id, by, before, after, save, kept = (entry) => entry, shown = before) {
    const changed = Object.keys(after).filter((field) => after[field] !== undefined && (after[field] ?? null) !== (shown[field] ?? null));
    if (!changed.length) return false;
    const entry = { at: Date.now(), by, was: Object.fromEntries(changed.map((field) => [field, before[field] ?? null])) };
    this.db.transaction(() => {
      save();
      this.sql(`UPDATE ${table} SET log = jsonb_insert(coalesce(log, '[]'), '$[#]', jsonb(?)) WHERE ${KEYS[table]} = ?`, JSON.stringify(kept(entry)), id);
    })();
    return true;
  }

  /** With the user names of now. @returns {{ at: number, by: string, was: Record<string, any> }[]} oldest first */
  logOf(table, id) {
    const log = this.savedLogOf(table, id);
    if (!log.length || !this.everybody().former.size) return log;
    const born = table === "messages" ? this.sql("SELECT at FROM messages WHERE id = ?", id)[0].at : table === "channels" ? this.bornAt(id) : 0;
    return log.map((entry, i) => ({ ...entry, was: withTextsOfNow(entry.was, log.slice(0, i), this.calledNow, born) }));
  }

  /** The same with what is saved. */
  savedLogOf(table, id) {
    const log = JSON.parse(this.sql(`SELECT json(log) AS log FROM ${table} WHERE ${KEYS[table]} = ?`, id)[0]?.log ?? "[]");
    if (table === "channels") return log.map((entry) => ({ ...entry, was: this.wordsOf(id, this.channelPath(id), entry.was, entry.at) }));
    if (table !== "messages" || !this.sealed || !log.length) return log;
    const [{ path, ...row }] = this.sql("SELECT m.id, m.channel, m.at, a.id AS writer, c.path FROM messages m JOIN channels c ON c.id = m.channel JOIN agents a ON a.name = m.author WHERE m.id = ?", id);
    return log.map((entry) => ({ ...entry, was: show(this.locks.keyOf(path), placeOf(row, entry.at), entry.was) }));
  }

  writerOf = (author) => this.sql("SELECT id FROM agents WHERE name = ?", author)[0].id;

  /** Changes fields of the content of a message. */
  amend({ id }, by, changes) {
    const [saved] = this.sql(`${MESSAGES} WHERE m.id = ?`, id);
    const { channel, path, author, at, content } = this.savedOf(saved);
    const { content: shown } = this.messageOf(saved);
    const { text, ...others } = changes;
    const fields = text === shown.text ? others : changes;
    if (!this.sealed) return this.change("messages", id, by, content, fields, () => this.sql("UPDATE messages SET content = jsonb_patch(content, jsonb(?)) WHERE id = ?", JSON.stringify(fields), id), undefined, shown);
    if (content.closed) throw new Fatal("that message is closed", 423);
    const key = this.locks.keyOf(path);
    const row = { channel, id, at, writer: this.writerOf(author) };
    const save = () => this.sql("UPDATE messages SET content = jsonb(?) WHERE id = ?", JSON.stringify(hide(key, placeOf(row), patched(content, fields))), id);
    return this.change("messages", id, by, content, fields, save, (entry) => ({ ...entry, was: hide(key, placeOf(row, entry.at), entry.was) }), shown);
  }

  /** Changes fields of the content of a message, and nothing says what they were. The ones that are null go away. */
  alter(id, fields) {
    const message = this.savedOf(this.sql(`${MESSAGES} WHERE m.id = ?`, id)[0]);
    if (message.content.closed) throw new Fatal("that message is closed", 423); // what is sealed in it would be lost
    this.save({ ...message, content: patched(message.content, fields) });
  }

  /** Takes out of a message all that it says, also what it said before. */
  blank({ id, content }) {
    this.alter(id, { ...Object.fromEntries(Object.keys(content).filter((field) => !STAYS.includes(field)).map((field) => [field, null])), deleted: true });
    this.sql("UPDATE messages SET log = NULL WHERE id = ?", id);
  }

  /** Whether any message has a name in it, now or in what it said before. One that is closed here could have it. */
  isNamed(name) {
    if (!this.sealed) return this.sql("SELECT 1 FROM messages WHERE instr(json(content), ?1) OR instr(json(log), ?1) LIMIT 1", name).length > 0;
    return this.each("1").some(({ id, content }) => content.closed || JSON.stringify([content, this.logOf("messages", id)]).includes(name));
  }

  /** Empties the file with the last writes, where what was deleted still is. While another program reads the database, like a bot, it cannot, and it tries again later without stopping anybody. */
  flush() {
    clearTimeout(this.flushing);
    let isBusy = true;
    try {
      this.db.exec("PRAGMA busy_timeout = 0");
      isBusy = Boolean(this.sql("PRAGMA wal_checkpoint(TRUNCATE)")[0].busy);
    } catch {} finally { if (!this.stopped) this.db.exec("PRAGMA busy_timeout = 5000"); }
    if (isBusy && !this.stopped) this.flushing = setTimeout(() => this.flush(), FLUSH_MS).unref();
  }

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
    const put = (as, kept, at = Date.now()) => this.sql(`
      INSERT INTO messages (id, channel, author, content, read, at)
      VALUES ($id, $channel, $author, jsonb($content), $read, $at)
      ON CONFLICT (id) DO UPDATE SET content = excluded.content RETURNING id`, { id: as, channel, author, content: JSON.stringify(kept), read, at })[0].id;
    if (!this.sealed) return this.find("m.id = ?", put(id, content))[0];
    const key = this.locks.keyOf(this.channelPath(channel));
    // Where a sealed message is has its id, its author and its date, so they are known before. Only this process writes here.
    const saved = this.db.transaction(() => {
      const [{ channel: where, ...old } = {}] = this.sql("SELECT m.id, m.channel, m.at, a.id AS writer FROM messages m JOIN agents a ON a.name = m.author WHERE m.id = ?", id);
      if (where && where !== channel) throw new Fatal("that message is of another channel", 409);
      const row = where ? old : { id: id ?? this.sql("SELECT coalesce(max(id), 0) + 1 AS id FROM messages")[0].id, at: Date.now(), writer: this.writerOf(author) };
      return put(row.id, hide(key, placeOf({ channel, ...row }), content), row.at);
    })();
    return this.find("m.id = ?", saved)[0];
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

  /** @returns {{ id: number, path: string, status?: string, goal?: string, description?: string, deadline?: string, position?: number, picture?: string }[]} in their order, with what each one has */
  channelRows = () => {
    const rows = this.savedRows();
    if (!this.everybody().former.size) return rows;
    return rows.map((row) => WORDS.some((field) => row[field]?.includes("@")) ? withTextsOfNow(row, this.savedLogOf("channels", row.id), this.calledNow, this.bornAt(row.id)) : row);
  };
  /** The same with what is saved. */
  savedRows = () => this.sql(`
    SELECT id, path, status, goal, description, deadline, position, picture FROM channels ORDER BY position IS NULL, position, path COLLATE NOCASE, path`).filter(({ path }) => !isGone(path)).map((row) => Object.fromEntries(Object.entries(this.wordsOf(row.id, row.path, row)).filter(([, value]) => value !== null)));

  /** The fields of a channel with its goal and its description opened. The ones that are not open here say so, and nobody can change them. */
  wordsOf(id, path, fields, when) {
    if (!this.sealed || !WORDS.some((field) => fields[field])) return fields;
    try { return showWords(this.locks.open.get(this.locks.rootOf(path)), id, fields, when); } catch { return { ...fields, ...Object.fromEntries(WORDS.filter((field) => fields[field]).map((field) => [field, CLOSED])) }; }
  }

  /** The goal that a channel is born with, which is not a change. */
  startGoal(id, goal) {
    const { goal: kept } = this.sealed ? hideWords(this.locks.keyOf(this.channelPath(id)), id, { goal }) : { goal };
    this.sql("UPDATE channels SET goal = ? WHERE id = ?", kept, id);
  }
  channels = () => this.sql("SELECT path FROM channels ORDER BY path COLLATE NOCASE, path").map(({ path }) => path).filter((path) => !isGone(path));
  /** @returns {{ name: string }[]} in their order */
  statuses = () => this.sql("SELECT name FROM statuses ORDER BY name = ? DESC, position", WORKING);

  /** Puts one before another, or at the end, and numbers them all again. */
  place(table, key, before, rows = { channels: this.channelRows, agents: this.agents, statuses: this.statuses }[table]()) {
    const others = rows.map((row) => row[KEYS[table]]).filter((other) => other !== key);
    const at = others.indexOf(before);
    others.splice(at < 0 ? others.length : at, 0, key);
    this.db.transaction(() => others.forEach((other, i) => this.sql(`UPDATE ${table} SET position = ? WHERE ${KEYS[table]} = ?`, i, other)))();
  }

  /**
   * @param {"channels" | "agents"} table
   * @param {number | string} key the id of a channel, or the name of an agent
   * @param {Record<string, any>} changes the fields to change, empty to remove one, and `before`, the key of another one to put it there, or null for the end
   * @param {string} by who does it
   */
  editRow(table, key, { before, ...changes }, by) {
    const after = Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined).map(([field, value]) => [field, value || null]));
    if (after.status) after.status = sameIn(this.statuses().map(({ name }) => name), after.status) ?? after.status;
    if (after.status === WORKING) throw new Fatal(`a channel is ${WORKING} only while a bot answers in it`);
    if (after.status && !this.statuses().some(({ name }) => name === after.status)) throw new Fatal(`there is no status called ${after.status}. Create it first`);
    const shown = table === "agents" ? this.agent(key) : this.channelRows().find((row) => row.id === key);
    const old = table === "agents" ? { ...shown, profile: this.sql("SELECT profile FROM agents WHERE name = ?", key)[0].profile } : this.savedRows().find((row) => row.id === key);
    for (const field of Object.keys(after)) if (after[field] && after[field] === shown[field]) delete after[field]; // or it would be kept with the user names of now and the time of before
    const sealing = this.sealed && table === "channels" && WORDS.some((field) => field in after) && this.locks.keyOf(old.path); // it throws if it is closed, or what it says would be lost
    const kept = sealing ? hideWords(sealing, key, after) : after;
    this.change(table, key, by, old, after, () => {
      for (const [field, value] of Object.entries(kept)) this.sql(`UPDATE ${table} SET ${field} = ? WHERE ${KEYS[table]} = ?`, value, key);
    }, (entry) => sealing ? { ...entry, was: hideWords(sealing, key, entry.was, entry.at) } : entry, shown);
    if (before !== undefined) this.place(table, key, before);
  }

  /** @param {string | null} hash of the password of a person, or nothing to take their access away. The log only says whether they had it */
  editPassword(name, hash, by) {
    const save = () => this.sql("UPDATE agents SET password = ? WHERE name = ?", hash, name);
    const had = Boolean(this.agent(name).password);
    // A new password gives the access anew, so it is written down also for who had it, and not as access, which in the log means that it was lost.
    const renewed = had && Boolean(hash);
    const kept = renewed ? (entry) => ({ ...entry, was: { password: true } }) : undefined;
    if (!this.change("agents", name, by, { access: had, renewed: false }, { access: Boolean(hash), renewed }, save, kept)) save();
  }

  /** When a person was last given their access, with an invitation or a new password, or 0 if it was not written down. */
  accessSince = (name) => this.logOf("agents", name).findLast(({ was }) => "access" in was || "password" in was)?.at ?? 0;
}
