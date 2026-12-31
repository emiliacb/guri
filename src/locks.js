/**
 * Who opens each channel, once the messages are sealed. A key is of a channel that decides who reads it: one of the first level, a
 * private conversation, or one that is fenced. The channels inside use the key of that one.
 *
 * The gateway has a key of its own, which is never in the folder. Where a bot reads, the key of the channel is kept sealed with that
 * one: the bots go on after the gateway opens again with nobody there, and it is the code that says which person reads, as before.
 * Where no bot reads, the key is only in the row of each of its people, sealed to their public key, so it opens when one of them
 * gives their password. Until the first of them does, the gateway keeps it. The channel has a stamp of that key, made with the one of
 * the gateway, and so has each public key: what somebody put in the file is not taken for them.
 */
import { existsSync, rmSync } from "node:fs";
import { Fatal } from "./db.js";
import { codeKey, hide, hideWords, newCode, newKey, newPair, openWith, placeOf, pubOf, sealTo, show, showWords, stampOf } from "./sealed.js";
import { seal, unseal } from "./vault.js";

const PAGE = 1_000; // the messages that are sealed again at a time, so a long channel does not have to fit in memory
const RENEW = "!"; // before the stamp of a key that somebody who lost their access held: it changes when one of the others opens it
const fieldOf = (root) => `$."${root}"`;
const text = (key) => key.toString("base64");
const isWrap = (stored) => Boolean(stored?.includes("."));

/** A row of messages with its content, and what it had before each change, sealed with another key. Without `from` it was in clear, and without `to` it will be. */
function resealed({ content, log, ...row }, from, to) {
  const turn = (stored, when) => {
    const content = from ? show(from, placeOf(row, when), stored) : stored;
    return to ? hide(to, placeOf(row, when), content) : content;
  };
  return [JSON.stringify(turn(JSON.parse(content))), log && JSON.stringify(JSON.parse(log).map((entry) => ({ ...entry, was: turn(entry.was, entry.at) })))];
}
const ROWS = "SELECT m.id, m.channel, m.at, a.id AS writer, c.path, json(m.content) AS content, json(m.log) AS log FROM messages m JOIN channels c ON c.id = m.channel JOIN agents a ON a.name = m.author";

export class Locks {
  /** @type {Map<number, Buffer>} the keys that can be used here now, by the id of their channel */
  open = new Map();
  /** @type {Map<string, { id: number, priv: string }>} the people who gave their password */
  people = new Map();
  /** @type {Map<string, number>} the channel whose key each path uses */
  roots = new Map();

  /**
   * @param {import("./db.js").Db} db
   * @param {Buffer} [key] the one of the gateway, which a sealed database always has
   */
  constructor(db, key) {
    this.db = db;
    this.key = key;
    if (!db.sealed) return;
    try {
      for (const { id, key: kept } of db.sql("SELECT id, key FROM channels WHERE key LIKE '%.%'")) this.open.set(id, Buffer.from(unseal(key, `key ${id}`, kept), "base64"));
    } catch { throw new Fatal("that is not the key of the messages of this folder"); }
  }

  /** The id of the channel whose key a path is sealed with. The file says it, and not config.json, which can change by hand while the keys are closed: move() follows it when they open. */
  rootOf(path) {
    if (!this.roots.has(path)) {
      const [above] = this.db.sql("SELECT id FROM channels WHERE key IS NOT NULL AND (path = $path OR substr($path, 1, length(path) + 1) = path || '/') ORDER BY length(path) DESC LIMIT 1", { path });
      this.roots.set(path, above?.id ?? this.ruleOf(path));
    }
    return this.roots.get(path);
  }

  /** The id of the channel that decides who reads a path, which can be another one until its messages are moved. */
  ruleOf(path) {
    const names = path.split("/");
    const isAgent = (name) => this.db.sql("SELECT 1 FROM agents WHERE name = ?", name).length > 0;
    const least = names.length > 1 && names.slice(0, 2).every(isAgent) ? 2 : 1;
    let level = names.length;
    while (level > least && !this.db.fenced(names.slice(0, level).join("/"))) level--;
    return this.db.channelId(names.slice(0, level).join("/"));
  }

  /** A person with their pair, as it is saved: `pub`, its stamp in `sig`, `priv` sealed with their password and `rec` with their code. */
  rowOf(person) {
    const [row] = this.db.sql("SELECT id, name, key, keys FROM agents WHERE name = ?", person);
    if (!row) throw new Fatal(`there is nobody called ${person}`, 404);
    return { ...JSON.parse(row.key ?? "{}"), id: row.id, name: row.name, keys: JSON.parse(row.keys) };
  }

  /** Whether that public key is the one that the gateway saw when the pair was made. */
  isSure = ({ id, pub, sig }) => Boolean(pub) && sig === stampOf(this.key, `pair ${id} ${pub}`);

  savePair({ id }, priv, pass, more) {
    const pub = pubOf(priv);
    this.db.sql("UPDATE agents SET key = ? WHERE id = ?", JSON.stringify({ ...more, pub, sig: stampOf(this.key, `pair ${id} ${pub}`), priv: seal(pass, `pair ${id}`, priv) }), id);
  }

  /**
   * Opens what a person holds. Their pair is made the first time, and again when an invitation gave them another password: what each one
   * before held is put aside in `was`, for their code to bring back. It opens the first of them, and in `next` each one has what opens
   * the one after it.
   * @param {Buffer} pass the key that their password gives, as keyOf() of vault.js makes it
   */
  unlock(person, pass) {
    let row = this.rowOf(person);
    const opened = () => { try { return unseal(pass, `pair ${row.id}`, row.priv); } catch { return undefined; } };
    const priv = opened() ?? newPair().priv;
    if (!opened()) {
      const { rec, gate, was = [], next, held } = row;
      const past = row.pub ? [...was, { next, keys: { ...held, ...row.keys } }] : undefined;
      // Never to a public key that somebody put in the file: they would open the new pair.
      this.savePair(row, priv, pass, { rec, gate, was: past, next: this.isSure(row) ? sealTo(row.pub, `next ${row.id}`, priv) : undefined });
      this.db.sql("UPDATE agents SET keys = '{}' WHERE id = ?", row.id);
      row = this.rowOf(person);
    }
    if (pubOf(priv) !== row.pub || !this.isSure(row)) throw new Fatal(`the public key of ${person} is not the one of their private key: somebody changed it`);
    this.people.set(person, { id: row.id, priv });
    if (row.held) { // they lost their access, and came back with the same password
      row.keys = { ...row.held, ...row.keys };
      this.db.sql("UPDATE agents SET key = json_remove(key, '$.held'), keys = ? WHERE id = ?", JSON.stringify(row.keys), row.id);
    }
    this.take(row, priv, row.keys);
    this.settle();
  }

  /** Opens the keys that were sealed for a pair of a person, and leaves them with the pair that they have now. One that does not open the channel is taken away: it has another key since then, or somebody put this one there. */
  take(row, priv, keys) {
    for (const [root, wrapped] of Object.entries(keys)) {
      const [{ key: kept } = {}] = this.db.sql("SELECT key FROM channels WHERE id = ?", root);
      const now = this.open.get(Number(root));
      let key;
      try { key = Buffer.from(openWith(priv, `key ${root} ${row.id}`, wrapped), "base64"); } catch {}
      if (!key || (now ? !now.equals(key) : kept?.replace(RENEW, "") !== stampOf(this.key, `key ${root} ${text(key)}`))) {
        if (keys === row.keys) this.db.sql("UPDATE agents SET keys = json_remove(keys, ?) WHERE id = ?", fieldOf(root), row.id);
        continue;
      }
      this.open.set(Number(root), key);
      if (keys !== row.keys) this.give(row, root, key);
      if (kept.startsWith(RENEW)) this.tryRenew(Number(root));
    }
  }

  /** A new password seals the same pair again, so nothing is lost. The person has to be open. */
  repass(person, pass) {
    const { id: _, name: _name, keys: _keys, ...saved } = this.rowOf(person);
    this.savePair(this.people.get(person), this.people.get(person).priv, pass, saved);
  }

  /**
   * What a person keeps outside to open their pair without the password. It is shown once and never kept, and the one before stops
   * working. The one of the owner also opens the key of the gateway, for when the computer that keeps it is lost. Until who got
   * guri from another person has one, the one of that person goes on opening it.
   * @param {{ code?: string, giveUp?: boolean }} [how] with `giveUp` what only the one before opens is lost
   * @returns {string}
   */
  code(person, { code = newCode(), giveUp } = {}) {
    const { id, priv } = this.people.get(person);
    if (!giveUp && this.needsCode(person)) throw new Fatal("use the recovery code that you have first: it still opens what you held before your last password, and a new one would not", 409);
    const isOwner = person === this.db.owner();
    const hasOther = this.db.sql("SELECT 1 FROM agents WHERE id <> ? AND key ->> '$.gate' IS NOT NULL", id).length > 0;
    const gate = isOwner || !hasOther ? seal(codeKey(code), "gateway", text(this.key)) : null;
    this.db.db.transaction(() => {
      this.db.sql("UPDATE agents SET key = json_remove(json_set(key, '$.rec', ?, '$.gate', ?), '$.was', '$.next') WHERE id = ?", seal(codeKey(code), `pair ${id}`, priv), gate, id);
      if (isOwner) this.db.sql("UPDATE agents SET key = json_remove(key, '$.gate') WHERE id <> ?", id);
    })();
    return code;
  }

  /**
   * For when somebody else can know the password of a person: another pair, another key for each channel that they hold, and another
   * code. A copy of the file from before still opens with that password, and nothing of what the file has from now on.
   * @param {Buffer} pass
   * @returns {string} the code
   */
  fresh(person, pass) {
    if (this.needsCode(person)) throw new Fatal("use your recovery code first, or say that you lost it: what only it opens would be lost", 409);
    const [open, mine] = [new Map(this.open), this.people.get(person)];
    try {
      return this.db.db.transaction(() => {
        const row = this.rowOf(person);
        const { priv } = newPair();
        this.savePair(row, priv, pass);
        this.people.set(person, { id: row.id, priv });
        for (const root of Object.keys(row.keys).map(Number)) {
          try { this.renew(root); } catch (error) { throw new Fatal(`nothing changed, because something in #${this.db.channelPath(root)} does not open with its key: ${error.message}`, 409); }
        }
        return this.code(person);
      })();
    } catch (error) {
      this.open = open;
      this.people.set(person, mine);
      throw error;
    }
  }

  /** Whether something that a person held before another password opens only with their code. */
  needsCode(person) {
    const { rec, was = [], keys } = this.rowOf(person);
    return Boolean(rec) && was.some((one) => Object.keys(one.keys).some((root) => !(root in keys) && this.hasKey(root)));
  }

  /** Brings back what a person held with the passwords from before, which their code opens. The code goes on working. */
  recover(person, code, pass) {
    const { rec } = this.rowOf(person);
    let priv;
    try { priv = unseal(codeKey(code), `pair ${this.rowOf(person).id}`, rec); } catch { throw new Fatal("that is not your recovery code", 403); }
    this.unlock(person, pass);
    const row = this.rowOf(person);
    for (const { next, keys } of row.was ?? []) {
      if (next) priv = openWith(priv, `next ${row.id}`, next);
      this.take(row, priv, keys);
    }
    this.code(person, { code, giveUp: true });
    this.settle();
  }

  /** Whether a person holds the key of that channel, also when it is not open here. */
  held = (root) => this.db.sql("SELECT 1 FROM agents WHERE keys ->> ? IS NOT NULL LIMIT 1", fieldOf(root)).length > 0;

  /** Whether a bot reads what a key opens: in its channel, or in one inside that uses it. */
  byItself = (root) => this.db.channels().some((path) => this.db.byItself(path) && this.rootOf(path) === root);

  /** Keeps the key of a channel where it has to be: sealed with the one of the gateway where a bot reads, and where none of its people holds it yet. In the rest, only its stamp. */
  keep(root, key) {
    const own = this.byItself(root) || !this.held(root);
    this.roots.clear();
    this.db.sql("UPDATE channels SET key = ? WHERE id = ?", own ? seal(this.key, `key ${root}`, text(key)) : stampOf(this.key, `key ${root} ${text(key)}`), root);
    this.open.set(root, key);
  }

  give({ id, pub }, root, key) {
    this.db.sql("UPDATE agents SET keys = json_set(keys, ?, ?) WHERE id = ?", fieldOf(root), sealTo(pub, `key ${root} ${id}`, text(key)), id);
  }

  /**
   * Leaves each key that is open where it has to be now: with the gateway where a bot reads, and with each of its people where none
   * does. Who had it with a pair from before is said in the channel, because an invitation of the owner is all it takes.
   */
  settle() {
    const { db } = this;
    this.late = db.db.inTransaction; // if that one is undone, the keys of here would not be the ones of the file: it is done with the next message
    if (this.late) return;
    this.move();
    const people = db.sql("SELECT name FROM agents WHERE key IS NOT NULL AND password IS NOT NULL").map(({ name }) => this.rowOf(name)).filter(this.isSure);
    for (const { id, path, key: kept } of db.sql("SELECT id, path, key FROM channels")) {
      const key = this.open.get(id);
      if (!key || this.rootOf(path) !== id) continue;
      if (this.byItself(id)) {
        if (!isWrap(kept)) this.keep(id, key);
        continue;
      }
      const hadBefore = ({ was = [] }) => was.some(({ keys }) => id in keys);
      // Who lost their pair gets the key again only where somebody else holds it and reads that they did: what was only theirs comes back with their code.
      for (const one of people.filter((one) => !(id in one.keys) && db.isIn(one.name, path) && (!hadBefore(one) || this.held(id)))) {
        this.give(one, id, key);
        if (hadBefore(one) && this.ruleOf(path) === id) db.save({ channel: id, author: one.name, content: { text: "has a new key to read this: an invitation gave them another password", system: true } });
      }
      if (isWrap(kept) && this.held(id)) this.tryRenew(id);
    }
  }

  hasKey = (root) => this.db.sql("SELECT 1 FROM channels WHERE id = ? AND key IS NOT NULL", root).length > 0;

  /** The key to seal with in a channel. One that has none gets it here, also when a change that was undone had made it one. */
  keyOf(path) {
    if (this.late) {
      this.roots.clear();
      this.settle();
    }
    const root = this.ruleOf(path);
    if (this.rootOf(path) !== root || !this.hasKey(root)) {
      const inside = this.db.sql("SELECT id, path FROM channels").filter((one) => this.ruleOf(one.path) === root).map(({ id }) => id);
      if (!this.hasKey(root) && !this.hasSealed(inside)) this.keep(root, newKey());
      this.settle();
    }
    // Never with the key of before: who reads the channel above could open what is said in one that became private.
    if (this.rootOf(path) !== root || !this.open.has(root)) throw new Fatal(`#${path} is closed until one of its people logs in with their password`, 423);
    return this.open.get(root);
  }

  /**
   * Seals again the words and the messages of some channels, and what each one had before. The messages go some at a time.
   * @param {number[]} [channels] all of them without it
   * @param {Buffer} [from] the key that they have. Without it they are in clear
   * @param {(path: string) => Buffer | undefined} keyFor without a key they stay in clear
   */
  reseal(channels, from, keyFor) {
    for (const { id, path, log, ...words } of this.db.sql("SELECT id, path, goal, description, json(log) AS log FROM channels WHERE coalesce(goal, description, log) IS NOT NULL")) {
      if (channels && !channels.includes(id)) continue;
      const to = keyFor(path);
      const turn = (stored, when) => {
        const clear = from ? showWords(from, id, stored, when) : stored;
        return to ? hideWords(to, id, clear, when) : clear;
      };
      const { goal, description } = turn(words);
      this.db.sql("UPDATE channels SET goal = ?, description = ?, log = jsonb(?) WHERE id = ?", goal, description, log && JSON.stringify(JSON.parse(log).map((entry) => ({ ...entry, was: turn(entry.was, entry.at) }))), id);
    }
    const page = (after) => this.db.sql(`${ROWS} WHERE m.id > $after AND ($channels IS NULL OR m.channel IN (SELECT value FROM json_each($channels))) ORDER BY m.id LIMIT ${PAGE}`, { after, channels: channels ? JSON.stringify(channels) : null });
    for (let rows = page(0); rows.length; rows = page(rows.at(-1).id)) {
      for (const { path, ...row } of rows) this.db.sql("UPDATE messages SET content = jsonb(?), log = jsonb(?) WHERE id = ?", ...resealed(row, from, keyFor(path)), row.id);
    }
  }

  /**
   * Gives a channel a new key: everything in it and inside it is sealed again, and who holds it gets the new one. What somebody read
   * before cannot be taken back, and a copy of the file from before still opens with the key of then.
   * @param {number} root
   */
  renew(root) {
    const { db } = this;
    const [from, to] = [this.open.get(root), newKey()];
    const channels = db.sql("SELECT id, path FROM channels").filter(({ path }) => this.rootOf(path) === root).map(({ id }) => id);
    db.db.transaction(() => {
      this.reseal(channels, from, () => to);
      for (const one of db.sql("SELECT name FROM agents WHERE keys ->> ? IS NOT NULL", fieldOf(root)).map(({ name }) => this.rowOf(name)).filter(this.isSure)) this.give(one, root, to);
      this.keep(root, to);
    })();
  }

  /** A message that somebody changed in the file does not open, and that cannot stop a login: the key stays, and the next time tries again. */
  tryRenew(root) {
    try { this.renew(root); } catch (error) { console.error(`#${this.db.channelPath(root)} stays with the key that it had: ${error.message}`); }
  }

  /**
   * Somebody lost their access: what they held gets a new key, now if it is open here, and if not when one of the others opens it.
   * What only they read closes, and nobody who gets an invitation with their name opens it: that needs their code, which finds what they
   * held.
   */
  out(person) {
    const { id, keys, held, pub } = this.rowOf(person);
    if (pub) this.db.sql("UPDATE agents SET key = json_set(key, '$.held', json(?)), keys = '{}' WHERE id = ?", JSON.stringify({ ...held, ...keys }), id);
    this.people.delete(person);
    const others = this.db.sql("SELECT name FROM agents WHERE model IS NULL AND id <> ?", id);
    for (const root of Object.keys(keys).map(Number)) {
      const path = this.db.channelPath(root);
      if (!this.byItself(root) && !others.some(({ name }) => this.db.isIn(name, path))) this.open.delete(root);
      else if (this.open.has(root)) this.renew(root);
      else this.db.sql("UPDATE channels SET key = ? || key WHERE id = ? AND key NOT LIKE ?", RENEW, root, `${RENEW}%`);
    }
  }

  /** A person is not in some channels anymore: the ones that they held get a new key, as in out(). Somebody else has to be in each one. A guest keeps the ones of their private conversations, for when they are a member again. */
  leave(person) {
    const { id, keys } = this.rowOf(person);
    for (const root of Object.keys(keys).map(Number).filter((one) => !this.db.pair(this.db.channelPath(one)) && !this.db.isIn(person, this.db.channelPath(one)))) {
      this.db.sql("UPDATE agents SET keys = json_remove(keys, ?) WHERE id = ?", fieldOf(root), id);
      if (this.open.has(root)) this.renew(root);
      else this.db.sql("UPDATE channels SET key = ? || key WHERE id = ? AND key NOT LIKE ?", RENEW, root, `${RENEW}%`);
    }
  }

  /** All or nothing, also with the keys that are open here. */
  together(run) {
    const open = new Map(this.open);
    try {
      return this.db.db.transaction(run)();
    } catch (error) {
      this.open = open;
      throw error;
    }
  }

  forget() {
    for (const kept of [this.open, this.people, this.roots]) kept.clear();
    this.late = false;
    this.key = undefined;
  }

  /** Whether some channels have something sealed. */
  hasSealed = (channels) => this.db.sql(`SELECT 1 FROM json_each(?) JOIN channels c ON c.id = value
    WHERE coalesce(c.goal, c.description) IS NOT NULL
      OR EXISTS (SELECT 1 FROM json_each(c.log) e WHERE coalesce(e.value ->> '$.was.goal', e.value ->> '$.was.description') IS NOT NULL)
      OR EXISTS (SELECT 1 FROM messages WHERE channel = c.id) LIMIT 1`, JSON.stringify(channels)).length > 0;

  /**
   * Channels became private, or stopped being so: what is in them goes to the key of the channel that decides now. What one key opens
   * goes at once, to as many as it has to, or stays with that key: while one of the others is closed the next settle() tries again.
   */
  move() {
    const { db } = this;
    const stay = new Set();
    for (;;) {
      this.roots.clear();
      const all = db.sql("SELECT id, path FROM channels").map(({ id, path }) => ({ id, path, from: this.rootOf(path), to: this.ruleOf(path) }));
      const next = all.find(({ from, to }) => from !== to && !stay.has(from));
      if (!next) return;
      const { from } = next;
      const parts = Map.groupBy(all.filter((one) => one.from === from && one.to !== from), ({ to }) => to).entries().map(([to, channels]) => ({ to, ids: channels.map(({ id }) => id) })).toArray();
      const isReady = ({ to }) => !this.hasKey(to) || this.open.has(to);
      const [open, held] = [new Map(this.open), this.open.get(from)];
      stay.add(from);
      if (!parts.every(isReady) || (!held && this.hasSealed(parts.flatMap(({ ids }) => ids)))) continue;
      try {
        db.db.transaction(() => {
          for (const { to, ids } of parts) {
            const key = this.open.get(to) ?? newKey();
            if (this.hasSealed(ids)) this.reseal(ids, held, () => key);
            this.keep(to, key);
          }
          if (this.ruleOf(db.channelPath(from)) !== from) {
            db.sql("UPDATE channels SET key = NULL WHERE id = ?", from);
            db.sql("UPDATE agents SET keys = json_remove(keys, ?)", fieldOf(from));
            this.open.delete(from);
          }
          // Each path uses the nearest key over it, so one that comes or goes changes others too: that has to wait until they can go.
          this.roots.clear();
          const isRight = (one) => this.rootOf(one.path) === (one.from === from ? one.to : one.from) || !this.hasSealed([one.id]);
          if (!all.every(isRight)) throw new Fatal("another channel has to go first");
        })();
        stay.clear();
      } catch (error) {
        this.open = open;
        if (!(error instanceof Fatal)) console.error(`#${db.channelPath(from)} stays with the key that it had: ${error.message}`);
      }
    }
  }
}

/**
 * Seals a database that was in clear. First it leaves a copy of it as it was, and then it seals every message, and what each one had
 * before, with the key of its channel. revert() is the way back.
 * @param {import("./db.js").Db} db
 * @param {Buffer} key the one of the gateway, which keeps every key until the people of the channels without a bot have theirs
 * @param {string} copy where the copy goes, which is in clear. It fails if there is one, so no copy is ever lost, and if nothing is sealed in the end it takes away the one that it made
 * @param {() => void} [then] what has to be done with it, or not at all
 */
export function convert(db, key, copy, then = () => {}) {
  if (db.sealed) throw new Fatal("the messages are encrypted already", 409);
  if (existsSync(copy)) throw new Fatal(`there is a copy from another time in ${copy}. Take it away first`, 409);
  try {
    db.sql("VACUUM INTO ?", copy);
    for (const [table, column, type] of [["agents", "key", "TEXT"], ["agents", "keys", "TEXT NOT NULL DEFAULT '{}'"], ["channels", "key", "TEXT"]]) {
      db.addColumn(table, column, type);
    }
    db.db.transaction(() => {
      db.seal(key);
      for (const root of new Set(db.channels().map((path) => db.locks.ruleOf(path)))) db.locks.keep(root, newKey());
      db.locks.reseal(undefined, undefined, (path) => db.locks.keyOf(path));
      then();
    })();
  } catch (error) {
    db.sealed = false;
    db.locks.forget();
    rmSync(copy, { force: true }); // or the next try would stop at it
    throw error;
  }
  // It is sealed now, and whoever asked has to get the key to keep it: what fails here cannot stop that.
  try {
    db.locks.settle();
    db.db.exec("PRAGMA wal_checkpoint(TRUNCATE); VACUUM; PRAGMA wal_checkpoint(TRUNCATE);"); // the pages that had the text go away
  } catch (error) { console.error(`the messages are encrypted, but the file can still have some old text: ${error.message}`); }
}

/**
 * Leaves everything in clear again, with nothing lost: all of it, or none if something is closed or does not open. The keys and the
 * recovery codes of everybody end. After it the one of the gateway has to go from where it is kept, or the next gateway does not open.
 * @param {import("./db.js").Db} db
 */
export function revert(db) {
  if (!db.sealed) throw new Fatal("the messages are not encrypted", 409);
  const { locks } = db;
  const inside = Map.groupBy(db.sql("SELECT id, path FROM channels ORDER BY path"), ({ path }) => locks.rootOf(path));
  const parts = inside.entries().map(([root, channels]) => ({ root, ids: channels.map(({ id }) => id) })).filter(({ ids }) => locks.hasSealed(ids)).toArray();
  const shut = parts.filter(({ root }) => !locks.open.has(root)).map(({ root }) => `#${db.channelPath(root)}`);
  if (shut.length) throw new Fatal(`nothing changed, because some channels are closed: ${shut.join(", ")}. One of the people of each one has to log in with their password first, or bring it back with their recovery code`, 423);
  db.db.transaction(() => {
    for (const { root, ids } of parts) {
      try { locks.reseal(ids, locks.open.get(root), () => undefined); } catch (error) { throw new Fatal(`nothing changed, because something in #${db.channelPath(root)} does not open with its key: ${error.message}`, 409); }
    }
    db.sql("UPDATE agents SET key = NULL, keys = '{}'");
    db.sql("UPDATE channels SET key = NULL");
    db.db.exec("PRAGMA user_version = 0");
  })();
  db.sealed = false;
  locks.forget();
}
