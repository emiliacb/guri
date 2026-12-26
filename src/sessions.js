/**
 * Who is logged in, and how each person gets their password. A session is a token that only its screen has, and an invitation is
 * a code that works once: schema.sql says what is kept of each one, and why the bots, who can read it, cannot use it.
 */
import { randomBytes } from "node:crypto";
import { Fatal } from "./db.js";
import { seal, unseal } from "./vault.js";

const SESSION_MS = 30 * 24 * 3_600_000; // without being used
const INVITE_MS = 24 * 3_600_000;
const USED_MS = 60_000; // how often a session that is being used says so in the database
const MAX_WAIT_MS = 30_000; // after many wrong passwords
const FORGET_MS = 15 * 60_000; // without another wrong one, and the wait starts short again
const MAX_IN_LINE = 20; // checks of a password that wait for their turn
const BUSY = "too many people are logging in. Try again in a moment";
export const MIN_PASSWORD = 8;

const hashOf = (secret) => new Bun.CryptoHasher("sha256").update(String(secret)).digest("hex");
/** The key that encrypts what a session keeps. It is not the hash of the token: whoever reads the database must not be able to compute it. */
const wrapOf = (token) => new Bun.CryptoHasher("sha256", token).update("the key of a session").digest();
const newSecret = () => randomBytes(32).toString("base64url");

export class Sessions {
  /** @type {Map<string, { times: number, until: number }>} the wrong passwords of each name and of each address, and until when they wait */
  waits = new Map();
  turn = Promise.resolve();
  inLine = 0;
  /** @type {(ids: number[]) => void} called with the sessions that were closed */
  onClose = () => {};

  /** @param {import("./guri.js").Guri} guri */
  constructor(guri) {
    this.guri = guri;
    guri.sql("DELETE FROM sessions WHERE used < ?", Date.now() - SESSION_MS);
    guri.sql("DELETE FROM invites WHERE expires < ?", Date.now());
  }

  /** One at a time: hashing a password takes 64 MB, and so does making the key of the accounts. */
  alone(work) {
    if (this.inLine >= MAX_IN_LINE) throw new Fatal(BUSY, 429);
    this.inLine++;
    const result = this.turn.then(work).finally(() => { this.inLine--; });
    this.turn = result.catch(() => {});
    return result;
  }

  /**
   * Throws if that is not the password of that person, and opens their accounts if it is. Each wrong one makes that name, from
   * anywhere, and that address, with any name, wait twice as long for the next try. A name waits from before the answer is known,
   * so many tries at once are one. An address does not: several people can be behind one. Without an address only the name waits.
   */
  async verify(name, password, address) {
    const now = Date.now();
    const keys = [`name ${name.slice(0, 80)}`, ...(address ? [`address ${address}`] : [])];
    const fail = (key) => {
      const times = (this.waits.get(key)?.times ?? 0) + 1;
      this.waits.set(key, { times, until: Date.now() + Math.min(MAX_WAIT_MS, 500 * 2 ** times) });
    };
    for (const [key, { until }] of this.waits) if (now - until > FORGET_MS) this.waits.delete(key);
    const until = Math.max(...keys.map((key) => this.waits.get(key)?.until ?? 0));
    if (until > now) throw new Fatal(`too many tries. Wait ${Math.ceil((until - now) / 1_000)} s and try again`, 429);
    if (this.inLine >= MAX_IN_LINE) throw new Fatal(BUSY, 429); // before its name is kept, or a stranger could fill the memory with names
    fail(keys[0]);
    const right = await this.alone(async () => {
      // Somebody who is not there takes as long as somebody who is, so the time does not say which names exist.
      const hash = this.guri.agent(name)?.password ?? (this.nobody ??= await Bun.password.hash(newSecret()));
      if (!password || !await Bun.password.verify(String(password), hash)) return false;
      await this.guri.unlock(name, String(password));
      return true;
    });
    if (!right) {
      keys.slice(1).forEach(fail);
      throw new Fatal("Wrong username or password.", 401);
    }
    for (const key of keys) this.waits.delete(key);
  }

  /**
   * Logs a person in.
   * @param {{ name: string, password: string, device?: string }} attempt
   * @param {string} address where it comes from
   * @returns {Promise<{ token: string, person: string }>} the token is what says who they are from now on, and it is not saved
   */
  async open({ name, password, device }, address) {
    await this.verify(String(name), password, address);
    return this.begin(name, device, this.guri.unlocked.get(name).key);
  }

  /**
   * Opens a session, of somebody who has already said who they are.
   * @param {Buffer} [accounts] the key of their accounts, only when they gave their password
   */
  begin(name, device = "", accounts) {
    const token = newSecret();
    const key = accounts ? seal(wrapOf(token), name, accounts.toString("base64")) : "";
    this.guri.sql("INSERT INTO sessions (agent, token, key, device, created, used) SELECT id, $token, $key, $device, $now, $now FROM agents WHERE name = $name", { token: hashOf(token), key, device: String(device).slice(0, 80), now: Date.now(), name });
    this.guri.onSettings();
    return { token, person: name };
  }

  /**
   * The session of a token, if it is open. It opens the accounts of its person when the gateway has just opened again.
   * @returns {{ id: number, person: string, token: string } | undefined}
   */
  find(token) {
    const now = Date.now();
    const [row] = this.guri.sql("SELECT s.id, a.name AS person, s.key, s.used FROM sessions s JOIN agents a ON a.id = s.agent WHERE s.token = ?", hashOf(token));
    if (!row || now - row.used > SESSION_MS) return undefined;
    if (now - row.used > USED_MS) this.guri.sql("UPDATE sessions SET used = ? WHERE id = ?", now, row.id);
    try {
      if (!this.guri.unlocked.has(row.person)) this.guri.open(row.person, Buffer.from(unseal(wrapOf(token), row.person, row.key), "base64"));
    } catch {} // the session is good anyway, and its person connects their accounts again
    return { id: row.id, person: row.person, token };
  }

  /**
   * Stops a request that needs what its person connected, when nobody has opened it since the gateway did: a session that began without the
   * password cannot. The `account` of the error is what their screen asks for.
   * @param {string[]} [bots] the ones that would use an account. Without them it needs the password anyway, like to save one
   */
  needOpen({ person, screen }, bots) {
    if (!screen || this.guri.unlocked.has(person)) return;
    const account = this.guri.accountsFor(person).find(({ bot }) => bots?.includes(bot));
    if (account || !bots) throw Object.assign(new Fatal("write your password to open the accounts that you connected", 403), { account: { bot: account?.bot, title: account?.title, locked: true } });
  }

  /** Opens what a person connected, in a session that began without the password. From then on that session opens it, like any other one. */
  async openAccounts(password, { person, screen, address }) {
    await this.verify(person, password, address);
    this.guri.sql("UPDATE sessions SET key = ? WHERE id = ?", seal(wrapOf(screen.token), person, this.guri.unlocked.get(person).key.toString("base64")), screen.id);
  }

  /** @returns {{ id: number, device: string, created: number, used: number }[]} the sessions of a person */
  list = (person) => this.guri.sql("SELECT s.id, s.device, s.created, s.used FROM sessions s JOIN agents a ON a.id = s.agent WHERE a.name = ? ORDER BY s.id", person);

  /**
   * Closes sessions of a person: the one with that id, or all of them except `keep`.
   * @returns {number} how many
   */
  close(person, { id, keep = 0 } = {}) {
    const mine = "agent = (SELECT id FROM agents WHERE name = ?)";
    const closed = (id ? this.guri.sql(`DELETE FROM sessions WHERE ${mine} AND id = ? RETURNING id`, person, id) : this.guri.sql(`DELETE FROM sessions WHERE ${mine} AND id <> ? RETURNING id`, person, keep)).map((row) => row.id);
    this.onClose(closed);
    this.guri.onSettings();
    return closed.length;
  }

  /**
   * @param {string} [name] who it is for. Without it, whoever uses it chooses a name that nobody has
   * @returns {{ code: string, expires: number }} the code is not saved, so it cannot be shown again
   */
  invite(name) {
    const code = newSecret();
    const expires = Date.now() + INVITE_MS;
    if (name && this.guri.agent(name)?.model) throw new Fatal(`${name} is a bot`, 409);
    if (name && !this.guri.agent(name)) this.guri.saveAgent({ name, model: null, password: null });
    this.guri.sql("DELETE FROM invites WHERE expires < ?", Date.now());
    this.guri.sql("INSERT INTO invites (code, agent, expires) VALUES (?, (SELECT id FROM agents WHERE name = ?), ?)", hashOf(code), name ?? null, expires);
    return { code, expires };
  }

  /**
   * Gives a person their password: with the code of an invitation, or with the password that they have. Their other sessions close, and the accounts of other
   * services that they log in with go away, because somebody who knew the old one could have linked theirs. With a code also the accounts that they had connected,
   * because only the old password could open them.
   * @param {string} name
   * @param {{ password: string, code?: string, old?: string }} given
   * @param {import("./guri.js").Who} who the session that asks, if there is one, and its address
   */
  async setPassword(name, { password, code, old }, who) {
    const { guri } = this;
    if (String(password ?? "").length < MIN_PASSWORD) throw new Fatal(`a password needs ${MIN_PASSWORD} characters or more`, 400);
    if (code) {
      const [invite] = guri.sql("SELECT i.code, a.name FROM invites i LEFT JOIN agents a ON a.id = i.agent WHERE i.code = ? AND i.expires > ?", hashOf(code), Date.now());
      if (!invite || (invite.name ?? name) !== name) throw new Fatal("that invitation is not valid anymore. Ask for another one", 403);
      if (!invite.name && guri.agent(name)) throw new Fatal("that name already exists", 409);
      if (!invite.name) guri.saveAgent({ name, model: null, password: null });
      guri.sql("DELETE FROM invites WHERE code = ?", invite.code);
      guri.unlocked.delete(name);
    } else {
      if (who.person !== name) throw new Fatal("a password is chosen with an invitation, or changed by its person", 403);
      await this.verify(name, old, who.address);
    }
    await this.alone(async () => {
      guri.editPassword(name, await Bun.password.hash(String(password)), name);
      await guri.rekey(name, String(password));
    });
    const mine = who.person === name ? who.screen : undefined;
    guri.logins.forget(name); // with the sessions, after the waits: one of them could link an account meanwhile
    this.close(name, { keep: mine?.id });
    if (mine) guri.sql("UPDATE sessions SET key = ? WHERE id = ?", seal(wrapOf(mine.token), name, guri.unlocked.get(name).key.toString("base64")), mine.id);
  }

  /** Takes away the access of a person. What they wrote and the channels they are in stay. */
  remove(name, by) {
    const { guri } = this;
    if (!guri.agent(name) || guri.agent(name).model) throw new Fatal(`there is no person called ${name}`, 404);
    if (name === guri.owner()) throw new Fatal("the owner cannot lose their access", 409);
    guri.editPassword(name, null, by);
    guri.sql("DELETE FROM invites WHERE agent = (SELECT id FROM agents WHERE name = ?)", name);
    guri.bridges.forget(name);
    guri.unlocked.delete(name);
    this.close(name);
  }
}
