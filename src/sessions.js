/**
 * Who is logged in, and how each person gets their password. A session is a token that only its screen has, and an invitation is
 * a code that works once: schema.sql says what is kept of each one, and why the bots, who can read it, cannot use it.
 */
import { randomBytes } from "node:crypto";
import { isIPv6 } from "node:net";
import { setRole } from "./config.js";
import { Fatal } from "./db.js";
import { emptyState, reduce } from "./turns.js";
import { seal, unseal } from "./vault.js";

export const SESSION_MS = 30 * 24 * 3_600_000; // without being used
const INVITE_MS = 24 * 3_600_000;
const USED_MS = 60_000; // how often a session that is being used says so in the database
const MAX_WAIT_MS = 30_000; // of a session, after many wrong passwords
const MAX_PAUSE_MS = 4_000; // between two guests, after many wrong passwords of any of them
const FORGET_MS = 15 * 60_000; // without another wrong one, and the wait starts short again
const MAX_IN_LINE = 20; // guests that wait for their turn
const GUESTS = "guests";
export const MIN_PASSWORD = 8;

/** The plugin whose paths are all that a token reaches. It is in the token, which is saved whole, so nobody can change it. */
const ONLY = /^(.+)\.[\w-]{43}$/;
const INVITED = /^(guest|admin)-[\w-]{43}$/;

const hashOf = (secret) => new Bun.CryptoHasher("sha256").update(String(secret)).digest("hex");
/** The key that encrypts what a session keeps. It is not the hash of the token: whoever reads the database must not be able to compute it. */
const wrapOf = (token) => new Bun.CryptoHasher("sha256", token).update("the key of a session").digest();
const newSecret = () => randomBytes(32).toString("base64url");
const anyOf = (list) => list[Math.floor(Math.random() * list.length)];

/** What one client has in the line: of IPv6 a whole /64, where it can take any address. */
function laneOf(address) {
  const [ip] = String(address).split("%");
  if (!isIPv6(ip)) return address;
  const [head, tail] = new URL(`http://[${ip}]`).hostname.slice(1, -1).split("::").map((part) => part ? part.split(":").map((group) => parseInt(group, 16)) : []);
  const groups = tail ? [...head, ...Array(8 - head.length - tail.length).fill(0), ...tail] : head;
  const isIPv4 = groups[5] === 0xffff && groups.slice(0, 5).every((group) => group === 0);
  return isIPv4 ? groups.slice(6).flatMap((group) => [group >> 8, group & 255]).join(".") : groups.slice(0, 4).join(":");
}

export class Sessions {
  #access = new WeakMap();
  /** @type {Map<string, { times: number, until: number }>} the wrong passwords of each open session and of all the guests, and until when they wait */
  waits = new Map();
  /** @type {Map<string, number>} how many times each person lost their access since the gateway opened */
  removals = new Map();
  turn = Promise.resolve();
  /** @type {{ address: string, run: () => Promise<void>, reject: (error: Error) => void }[]} the guests that wait for their turn */
  line = [];
  isServing = false;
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
    const result = this.turn.then(work);
    this.turn = result.catch(() => {});
    return result;
  }

  /** Makes the next try of `key` wait twice as long as the last one, and at most `most`. */
  fail(key, most) {
    const times = (this.waits.get(key)?.times ?? 0) + 1;
    this.waits.set(key, { times, until: Date.now() + Math.min(most, 500 * 2 ** times) });
  }

  /**
   * Throws if that is not the password of that person, and opens their accounts if it is. An open session only waits for its own wrong
   * ones. The wrong ones of somebody else do not refuse a guest, who can have given their name and be behind the same proxy: guests
   * wait in line. It has room for a few, so who fills it from many addresses can get a guest refused.
   */
  async verify(name, password, { screen, address }) {
    const now = Date.now();
    for (const [key, { until }] of this.waits) if (now - until > FORGET_MS) this.waits.delete(key);
    const removals = this.removals.get(name); // one that comes while the password is checked wins
    const isLost = () => this.removals.get(name) !== removals;
    const check = () => this.alone(async () => {
      // Somebody who is not there takes as long as somebody who is, so the time does not say which names exist.
      const hash = this.guri.agent(name)?.password ?? (this.nobody ??= await Bun.password.hash(newSecret()));
      if (!password || !await Bun.password.verify(String(password), hash)) return false;
      await this.guri.unlock(name, String(password), isLost);
      return !isLost();
    });
    if (!await (screen ? this.checkOpen(`session ${screen.id}`, check) : this.checkInLine(address, check))) throw new Fatal("Wrong username or password.", 401);
  }

  async checkOpen(key, check) {
    const left = (this.waits.get(key)?.until ?? 0) - Date.now();
    if (left > 0) throw new Fatal(`too many tries. Wait ${Math.ceil(left / 1_000)} s and try again`, 429);
    this.fail(key, MAX_WAIT_MS); // before the answer is known, so many tries at once are one
    const right = await check();
    if (right) this.waits.delete(key);
    return right;
  }

  /** The guests, one at a time, and slower after each wrong password of any of them. A right one does not end that, or who has an account could guess the others. */
  checkInLine(address, check) {
    return new Promise((resolve, reject) => {
      this.line.push({ address, reject, run: () => check().then((right) => {
        if (!right) this.fail(GUESTS, MAX_PAUSE_MS);
        resolve(right);
      }).catch(reject) });
      if (this.line.length > MAX_IN_LINE) this.take(anyOf(this.longest())).reject(new Fatal("too many people are logging in. Try again in a moment", 429));
      if (!this.isServing) void this.serveLine();
    });
  }

  async serveLine() {
    this.isServing = true;
    while (this.line.length) {
      await Bun.sleep(Math.max(0, (this.waits.get(GUESTS)?.until ?? 0) - Date.now()));
      await this.take(anyOf(this.lanes())).run();
    }
    this.isServing = false;
  }

  /** The line by address, each one with the same chance, so many tries from one address do not leave the others behind. */
  lanes = () => [...Map.groupBy(this.line, ({ address }) => laneOf(address)).values()];

  longest() {
    const lanes = this.lanes();
    const most = Math.max(...lanes.map((lane) => lane.length));
    return lanes.filter((lane) => lane.length === most);
  }

  /** By chance and not in order: who fills the line again and again would always be first. */
  take(lane) {
    const one = anyOf(lane);
    this.line.splice(this.line.indexOf(one), 1);
    return one;
  }

  /** The key of the accounts of a person, which has to be open, as their session keeps it. */
  sealFor = (token, name) => seal(wrapOf(token), this.guri.holderOf(name), this.guri.unlocked.get(name).key.toString("base64"));

  /**
   * Logs a person in.
   * @param {{ name: string, password: string, device?: string }} attempt
   * @param {string} address where it comes from
   * @param {string} [only] the plugin whose paths are all that it reaches
   * @returns {Promise<{ token: string, person: string }>} the token is what says who they are from now on, and it is not saved
   */
  async open({ name, password, device }, address, only) {
    const person = String(name).toLowerCase();
    await this.verify(person, password, { address });
    return this.begin(person, device, true, only);
  }

  /**
   * Opens a session, of somebody who has already said who they are.
   * @param {boolean} [isOpen] whether it opens their accounts, only when they gave their password
   */
  begin(name, device = "", isOpen = false, only = "") {
    const token = only ? `${only}.${newSecret()}` : newSecret();
    const key = isOpen ? this.sealFor(token, name) : "";
    this.guri.sql("INSERT INTO sessions (agent, token, key, device, created, used) VALUES ($name, $token, $key, $device, $now, $now)", { token: hashOf(token), key, device: String(device).slice(0, 80), now: Date.now(), name });
    this.guri.onSettings();
    return { token, person: name };
  }

  /**
   * The session of a token, if it is open. It opens the accounts of its person when the gateway has just opened again.
   * @returns {{ id: number, created: number, person: string, device: string, token: string, only?: string, outside?: string } | undefined} `only` is the plugin that it reaches, and `outside` what writes with it
   */
  find(token) {
    const now = Date.now();
    const [row] = this.guri.sql("SELECT id, agent AS person, key, device, created, used FROM sessions WHERE token = ?", hashOf(token));
    if (!row || now - row.used > SESSION_MS) return undefined;
    if (now - row.used > USED_MS) this.guri.sql("UPDATE sessions SET used = ? WHERE id = ?", now, row.id);
    try {
      if (!this.guri.unlocked.has(row.person)) this.guri.open(row.person, Buffer.from(unseal(wrapOf(token), this.guri.holderOf(row.person), row.key), "base64"));
    } catch {} // the session is good anyway, and its person connects their accounts again
    const only = ONLY.exec(token)?.[1];
    return { id: row.id, created: row.created, person: row.person, device: row.device, token, only, outside: only && row.device };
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
  async openAccounts(password, who) {
    const { person, screen } = who;
    await this.verify(person, password, who);
    this.guri.sql("UPDATE sessions SET key = ? WHERE id = ?", this.sealFor(screen.token, person), screen.id);
  }

  /** @returns {{ id: number, device: string, created: number, used: number }[]} the sessions of a person */
  list = (person) => this.guri.sql("SELECT id, device, created, used FROM sessions WHERE agent = ? ORDER BY id", person);

  /**
   * Closes sessions of a person: the one with that id, or all of them except `keep`.
   * @returns {number} how many
   */
  close(person, { id, keep = 0 } = {}) {
    const closed = (id ? this.guri.sql("DELETE FROM sessions WHERE agent = ? AND id = ? RETURNING id", person, id) : this.guri.sql("DELETE FROM sessions WHERE agent = ? AND id <> ? RETURNING id", person, keep)).map((row) => row.id);
    this.onClose(closed);
    this.guri.onSettings();
    return closed.length;
  }

  /**
   * @param {string} [name] who it is for. Without it, whoever uses it chooses a name that nobody has
   * @param {string} [role] what they will be, if it is not a member. Without a name it goes in the code, which is saved whole, so nobody can change it
   * @returns {{ code: string, expires: number }} the code is not saved, so it cannot be shown again
   */
  invite(name, role = "member") {
    const code = name || role === "member" ? newSecret() : `${role}-${newSecret()}`;
    const expires = Date.now() + INVITE_MS;
    if (name && this.guri.agent(name)?.model) throw new Fatal(`${name} is a bot`, 409);
    if (name && !this.guri.agent(name)) this.guri.saveAgent({ name, model: null, password: null });
    this.guri.sql("DELETE FROM invites WHERE expires < ?", Date.now());
    this.guri.sql("INSERT INTO invites (code, agent, expires) VALUES (?, ?, ?)", hashOf(code), name ?? null, expires);
    return { code, expires };
  }

  /** The invitation of a code. It throws if it is not good, or not for that name. */
  invited(code, name) {
    const [invite] = this.guri.sql("SELECT code, agent AS name FROM invites WHERE code = ? AND expires > ?", hashOf(code), Date.now());
    if (!invite || (name && (invite.name ?? name) !== name)) throw new Fatal("that invitation is not valid anymore. Ask for another one", 403);
    return invite;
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
    const removals = this.removals.get(name);
    const checkAccess = () => {
      if (this.removals.get(name) !== removals) throw new Fatal(`${name} lost their access meanwhile. Ask for an invitation`, 403);
    };
    const current = guri.agent(name)?.password; // an invitation that ends while the old one is checked wins
    const checkInvite = () => {
      const invite = this.invited(code, name);
      if (!invite.name && guri.agent(name)) throw new Fatal("that name already exists", 409);
      return invite;
    };
    if (code) checkInvite();
    else {
      if (who.person !== name) throw new Fatal("a password is chosen with an invitation, or changed by its person", 403);
      await this.verify(name, old, who);
    }
    const mine = who.person === name ? who.screen : undefined;
    await this.alone(async () => {
      if (code) checkInvite(); // many at once with one code would each leave a hash that the logins wait for
      const hash = await Bun.password.hash(String(password));
      checkAccess();
      const invite = code && checkInvite();
      if (!code && guri.agent(name).password !== current) throw new Fatal("your password changed meanwhile. Log in again", 403);
      if (code) { // here and not before the wait, or a request of an old session would open again what the old password did
        this.close(name, { keep: mine?.id });
        if (mine) guri.sql("UPDATE sessions SET key = '' WHERE id = ?", mine.id);
        guri.unlocked.delete(name);
      }
      guri.db.transaction(() => { // a gateway that closes in the middle leaves the invitation as it was
        if (code) {
          if (!invite.name) {
            guri.saveAgent({ name, model: null, password: null });
            setRole(guri, name, String(code).match(INVITED)?.[1] ?? "member"); // after the name is taken, or a refused one would keep it for who has it later
          }
          guri.sql("DELETE FROM invites WHERE code = ? OR agent = ?", invite.code, name);
        }
        if (this.accessOf(name).since === Infinity) guri.editRow("agents", name, { fullname: "" }, name); // it was of who had the name before
        guri.editPassword(name, hash, name);
      })();
      await guri.rekey(name, String(password), checkAccess);
    });
    guri.logins.forget(name); // with the sessions, after the waits: one of them could link an account meanwhile
    this.close(name, { keep: mine?.id });
    if (mine) guri.sql("UPDATE sessions SET key = ? WHERE id = ?", this.sealFor(mine.token, name), mine.id);
  }

  /**
   * When a person lost their access last, and `since` when somebody has their name again, who can be another one. What was asked before is not theirs.
   * @returns {{ removed?: number, since: number }} in milliseconds. `since` is Infinity while nobody has it
   */
  accessOf(name) {
    const everybody = this.guri.everybody(); // another one after any write to agents
    const kept = this.#access.get(everybody) ?? new Map();
    this.#access.set(everybody, kept);
    if (!kept.has(name)) {
      const log = name ? this.guri.logOf("agents", name) : [];
      const lost = log.findLastIndex(({ was }) => was.access);
      kept.set(name, lost < 0 ? { since: 0 } : { removed: log[lost].at, since: log.slice(lost).find(({ was }) => was.access === false)?.at ?? Infinity });
    }
    return kept.get(name);
  }

  /** Since when a name is of who has it now, if it was of somebody else before. */
  nameSince(name) {
    const { since } = this.accessOf(name);
    return since && since < Infinity ? since : undefined;
  }

  /** When the people of a private conversation got their names, or only `reader`: what is older there is of who had a name before. 0 for any other channel. */
  sinceOf(path, reader) {
    const people = (this.guri.pair(path) ?? []).filter(({ name, model }) => !model && (!reader || name === reader));
    return Math.max(0, ...people.map(({ name }) => this.accessOf(name).since));
  }

  /** Whether a chat inside a private conversation began after `name` got theirs. */
  isTheirs(path, name) {
    const since = path.split("/").length > 2 && this.sinceOf(path, name);
    if (!since) return true;
    const [first] = this.guri.sql("SELECT at FROM messages WHERE channel = (SELECT id FROM channels WHERE path = ?) ORDER BY id LIMIT 1", path);
    return !first || first.at >= since;
  }

  /** reduce() of turns.js, without what is of who had a name before, also what a bot already knew when the name changed hands. */
  reduced(state, row) {
    const since = this.sinceOf(row.path);
    if (since === Infinity) return reduce(state, row); // while nobody has the name, what runs still has to end
    if (row.at < since) return state;
    return reduce((state.since ?? 0) === since ? state : { ...emptyState(state.bot, state.channel), since }, row);
  }

  /** Takes away the access of a person. What they wrote and the channels they are in stay, and what the bots do for them stops. */
  remove(name, by) {
    const { guri } = this;
    if (!guri.agent(name) || guri.agent(name).model) throw new Fatal(`there is no person called ${name}`, 404);
    if (name === guri.owner()) throw new Fatal("the owner cannot lose their access", 409);
    this.removals.set(name, (this.removals.get(name) ?? 0) + 1);
    guri.editPassword(name, null, by);
    guri.sql("DELETE FROM invites WHERE agent = ?", name);
    guri.people.leaves(guri.people.givenTo(name));
    guri.bridges.forget(name);
    guri.unlocked.delete(name);
    this.close(name); // first: whatever fails after, they are out
    if (guri.sealed) guri.locks.out(name);
    for (const [path, { only }] of Object.entries(guri.config.channels)) if (only === name) guri.sql("UPDATE seen SET joined = 0 WHERE agent = ?2 AND channel IN (SELECT id FROM channels WHERE path = ?1 OR substr(path, 1, length(?1) + 1) = ?1 || '/')", path, name);
    guri.offers.leave(name);
    guri.people.stopFor(name, by);
    guri.pump(); // what waited ends now, as attend() in work.js says
  }
}
