import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PASSWORD, close, createGuri, provider, say, until } from "../setup.js";

const NEW = "another password";
const statusOf = (work) => Promise.resolve().then(work).then(() => 200, (error) => error.status);
const login = (guri, name, password = PASSWORD, address = "1.1.1.1") => guri.sessions.open({ name, password, device: "a test" }, address);

/** With @helper, who needs the account of who asks, and emilia logged in with hers connected. */
async function connected() {
  const guri = createGuri();
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  const { token } = await login(guri, "emilia");
  await guri.connect("emilia", "mine", "token-SECRET");
  return { guri, token };
}

test("a session is a token, and the database has nothing that works as one", async () => {
  const guri = createGuri();
  const { token, person } = await login(guri, "emilia");
  expect(person).toBe("emilia");
  expect(guri.sessions.find(token)).toMatchObject({ person: "emilia" });
  const [row] = guri.sql("SELECT * FROM sessions");
  for (const value of Object.values(row)) expect(guri.sessions.find(String(value))).toBeUndefined();
  expect(guri.sessions.list("emilia")).toEqual([{ id: row.id, device: "a test", created: row.created, used: row.used }]);
  expect(guri.sessions.list("ana")).toEqual([]);

  guri.sql("UPDATE sessions SET used = ?", Date.now() - 31 * 24 * 3_600_000);
  expect(guri.sessions.find(token)).toBeUndefined();
  close(guri);
  for (const file of readdirSync(guri.dir).filter((name) => name.includes(".db"))) expect(readFileSync(join(guri.dir, file)).includes(token), file).toBe(false);
});

test("who guesses the password of a person keeps them out neither from the same address nor from another one", async () => {
  const guri = createGuri();
  let stopped = false;
  const guess = async () => { while (!stopped) await statusOf(() => login(guri, "emilia", "no")).then(() => Bun.sleep(5)); };
  const guessing = [guess(), guess()];
  await until(() => guri.sessions.waits.size, "a wrong one");
  expect(await statusOf(() => login(guri, "emilia"))).toBe(200);
  expect(await statusOf(() => login(guri, "emilia", PASSWORD, "2.2.2.2"))).toBe(200);
  stopped = true;
  guri.sessions.waits.clear();
  await Promise.all(guessing);
}, 60_000);

test("guests guess slowly, all of them together, whatever name and address they give, also after a right password", async () => {
  const guri = createGuri();
  const start = Date.now();
  await Promise.all([1, 2, 3].map((i) => statusOf(() => login(guri, `nobody-${i}`, "no", `1.1.1.${i}`))));
  expect(Date.now() - start).toBeGreaterThan(2_950); // 1 s and 2 s
  const { until: before, times } = guri.sessions.waits.get("guests");
  expect(await statusOf(() => login(guri, "ana"))).toBe(200);
  expect([Date.now() >= before, times, guri.sessions.waits.get("guests").times]).toEqual([true, 3, 3]);
}, 20_000);

test("when the line is full, one of the address that fills it goes out", async () => {
  const guri = createGuri();
  guri.sessions.waits.set("guests", { times: 1, until: Date.now() + 500 });
  const other = statusOf(() => login(guri, "ana", PASSWORD, "2.2.2.2"));
  const crowd = Array.from({ length: 25 }, () => statusOf(() => login(guri, "emilia")));
  expect(await other).toBe(200);
  expect((await Promise.all(crowd)).filter((status) => status === 429)).toHaveLength(6);
}, 30_000);

test("a full line refuses a guest who tried once, and chance says which one", async () => {
  const guri = createGuri();
  guri.sessions.waits.set("guests", { times: 1, until: Date.now() + 200 });
  const statuses = await Promise.all(Array.from({ length: 60 }, (_, i) => statusOf(() => guri.sessions.checkInLine(`10.0.0.${i}`, async () => true))));
  expect(statuses.filter((status) => status === 429).length).toBeGreaterThan(0);
  expect(statuses.slice(-20)).toContain(429); // not only the ones that waited longest
});

test("the line counts an IPv6 address by its /64, and an IPv4 written as IPv6 as IPv4", () => {
  const guri = createGuri();
  const lanes = [["2001:db8::1", "2001:DB8:0:0:ffff::2"], ["2001:db8:0:1::1"], ["::ffff:1.2.3.4", "1.2.3.4", "::ffff:102:304"], ["fe80::1%en0", "fe80::2"], ["this computer"], [undefined]];
  guri.sessions.line = lanes.flat().map((address) => ({ address }));
  expect(guri.sessions.lanes().map((lane) => lane.map(({ address }) => address))).toEqual(lanes);
});

test("an open session waits only for its own wrong passwords", async () => {
  const guri = createGuri();
  const [one, other] = [await login(guri, "emilia"), await login(guri, "emilia")].map(({ token }) => ({ person: "emilia", screen: guri.sessions.find(token), address: "1.1.1.1" }));
  guri.sessions.waits.set("guests", { times: 9, until: Date.now() + 60_000 });
  const verify = (who, password = PASSWORD) => statusOf(() => guri.sessions.verify("emilia", password, who));
  expect(await Promise.all([1, 2, 3].map(() => verify(one, "no")))).toEqual([401, 429, 429]); // at once they are one try
  expect([await verify(one), await verify(other)]).toEqual([429, 200]);
  await Bun.sleep(1_050);
  expect(await verify(one, "no")).toBe(401);
  await Bun.sleep(1_050);
  expect(await verify(one)).toBe(429); // the second wait is longer
  await Bun.sleep(1_000);
  expect(await verify(one)).toBe(200);
});

test("after the gateway opens again, only the token opens the accounts of its person", async () => {
  const { guri, token } = await connected();
  close(guri);
  const again = createGuri(guri.dir);
  expect(again.unlocked.has("emilia")).toBe(false);
  expect(again.sessions.find("another token")).toBeUndefined();
  expect(again.unlocked.has("emilia")).toBe(false);
  again.sessions.find(token);
  expect(await say(again, "hello", "helper/emilia")).toBe("ok");
  expect(provider.requests[0].account).toBe("token-SECRET");
});

test("a new password seals the accounts again and closes the other sessions", async () => {
  const { guri, token } = await connected();
  const other = await login(guri, "emilia");
  const closed = [];
  guri.sessions.onClose = (ids) => closed.push(...ids);
  const who = { person: "emilia", screen: guri.sessions.find(token), address: "1.1.1.1" };
  const before = guri.sql("SELECT password, salt, subscriptions FROM agents WHERE name = 'emilia'")[0];

  expect(await statusOf(() => guri.sessions.setPassword("emilia", { password: NEW, old: "no" }, who))).toBe(401);
  guri.sessions.waits.clear();
  expect(await statusOf(() => guri.sessions.setPassword("emilia", { password: "short", old: PASSWORD }, who))).toBe(400);
  expect(await statusOf(() => guri.sessions.setPassword("ana", { password: NEW, old: PASSWORD }, who))).toBe(403);
  await guri.sessions.setPassword("emilia", { password: NEW, old: PASSWORD }, who);
  const after = guri.sql("SELECT password, salt, subscriptions FROM agents WHERE name = 'emilia'")[0];
  for (const column of ["password", "salt", "subscriptions"]) expect(after[column]).not.toBe(before[column]);
  expect(guri.sessions.find(other.token)).toBeUndefined();
  expect(closed).toEqual([guri.sessions.list("emilia")[0].id + 1]);
  expect(await statusOf(() => login(guri, "emilia"))).toBe(401);

  close(guri);
  const again = createGuri(guri.dir);
  expect(again.sessions.find(token)).toMatchObject({ person: "emilia" });
  expect(await say(again, "hello", "helper/emilia")).toBe("ok");
  expect(provider.requests[0].account).toBe("token-SECRET");
  again.unlocked.clear();
  again.sessions.waits.clear();
  await login(again, "emilia", NEW);
  expect(again.unlocked.get("emilia").accounts).toEqual({ mine: "token-SECRET" });
});

test("an invitation that was half accepted when the gateway closed is good when it opens again", async () => {
  const guri = createGuri();
  const code = guri.sessions.invite().code;
  const accept = (one) => statusOf(() => one.sessions.setPassword("carla", { password: NEW, code }, { address: "1.1.1.1" }));
  const { alone } = guri.sessions;
  guri.sessions.alone = () => new Promise(() => {}); // it closes before the password is saved
  void accept(guri);
  expect(guri.agent("carla")).toBeUndefined();
  guri.sessions.alone = alone;
  close(guri);
  const again = createGuri(guri.dir);
  expect(await Promise.all([accept(again), accept(again)])).toEqual([200, 403]);
  expect(await statusOf(() => login(again, "carla", NEW))).toBe(200);
});

test("a name that is refused gets no role from the invitation, and the ones that are too late make no hash", async () => {
  const guri = createGuri();
  guri.create("sales", "emilia");
  const { code } = guri.sessions.invite(undefined, "admin");
  const accept = (name) => guri.sessions.setPassword(name, { password: NEW, code }, { address: "1.1.1.1" });
  for (const name of ["system", "sales"]) await expect(accept(name)).rejects.toThrow();
  expect(guri.config.roles).toBeUndefined();

  const { hash } = Bun.password;
  let hashes = 0;
  Bun.password.hash = (...given) => { hashes++; return hash(...given); };
  try {
    expect(await Promise.all(["carla", "dana", "elena"].map((name) => statusOf(() => accept(name))))).toEqual([200, 403, 403]);
  } finally { Bun.password.hash = hash; }
  expect([hashes, guri.config.roles]).toEqual([1, { carla: "admin" }]);
});

test("an invitation works once, only for who it says, and for a day", async () => {
  const guri = createGuri();
  const accept = (name, code, password = NEW) => statusOf(() => guri.sessions.setPassword(name, { password, code }, { address: "1.1.1.1" }));
  const { code, expires } = guri.sessions.invite("carla");
  expect(guri.agent("carla")).toMatchObject({ model: null, password: null });
  expect(expires - Date.now()).toBeGreaterThan(23 * 3_600_000);
  expect(JSON.stringify(guri.sql("SELECT * FROM invites"))).not.toContain(code);
  expect(await accept("ana", code)).toBe(403);
  expect(await accept("carla", "another code")).toBe(403);
  expect(await accept("carla", code, "short")).toBe(400);
  expect(await accept("carla", code)).toBe(200);
  expect(await accept("carla", code)).toBe(403);
  expect(await statusOf(() => login(guri, "carla", NEW))).toBe(200);

  const open = guri.sessions.invite().code;
  expect(await accept("emilia", open)).toBe(409); // never the place of somebody who is there
  expect(await accept("guri", open)).toBe(409);
  expect(await accept("Not A Name", open)).toBe(undefined);
  expect(await accept("dana", open)).toBe(200);
  expect(await accept("elena", open)).toBe(403);
  expect(guri.agent("elena")).toBeUndefined();

  const late = guri.sessions.invite("ana").code;
  guri.sql("UPDATE invites SET expires = ?", Date.now() - 1);
  expect(await accept("ana", late)).toBe(403);
  expect(() => guri.sessions.invite("guri")).toThrow("is a bot");
});

test("an invitation for somebody who is there gives them a new password, without the accounts of the old one", async () => {
  const { guri, token } = await connected();
  await guri.sessions.setPassword("emilia", { password: NEW, code: guri.sessions.invite("emilia").code }, { address: "1.1.1.1" });
  expect(guri.sessions.find(token)).toBeUndefined();
  expect(guri.agent("emilia").subscriptions).toEqual({});
  await login(guri, "emilia", NEW);
  expect(guri.unlocked.get("emilia").accounts).toEqual({});
});

test("who loses their access is out also when the keys of what they read cannot be changed", async () => {
  const guri = createGuri();
  const { token } = await login(guri, "ana");
  guri.sealed = true;
  guri.locks.out = () => { throw new Error("the disk is full"); };
  expect(() => guri.sessions.remove("ana")).toThrow("the disk is full");
  expect(guri.sessions.find(token)).toBeUndefined();
});

test("the owner takes the access of a person away, and nobody the one of the owner", async () => {
  const guri = createGuri();
  const { token } = await login(guri, "ana");
  const late = guri.sessions.invite("ana").code;
  guri.sessions.remove("ana");
  expect(guri.sessions.find(token)).toBeUndefined();
  expect(guri.unlocked.has("ana")).toBe(false);
  expect(await statusOf(() => login(guri, "ana", PASSWORD, "2.2.2.2"))).toBe(401);
  expect(await statusOf(() => guri.sessions.setPassword("ana", { password: NEW, code: late }, {}))).toBe(403);
  expect(guri.isIn("ana", "terminal")).toBe(true);
  expect(await statusOf(() => guri.sessions.remove("emilia"))).toBe(409);
  expect(await statusOf(() => guri.sessions.remove("guri"))).toBe(404);
  expect(guri.owner()).toBe("emilia");
});

test("a new password that was on its way does not give back the access that somebody took away", async () => {
  for (const given of [() => ({ old: PASSWORD }), (guri) => ({ code: guri.sessions.invite("ana").code })]) {
    const guri = createGuri();
    const { hash } = Bun.password;
    const [reached, wait] = [Promise.withResolvers(), Promise.withResolvers()];
    Bun.password.hash = async (...args) => { reached.resolve(); await wait.promise; return hash(...args); };
    try {
      const changing = statusOf(() => guri.sessions.setPassword("ana", { password: NEW, ...given(guri) }, { person: "ana", address: "1.1.1.1" }));
      await reached.promise;
      guri.sessions.remove("ana", "emilia");
      wait.resolve();
      expect(await changing).toBe(403);
      expect(guri.agent("ana").password).toBeNull();
    } finally { Bun.password.hash = hash; }
  }
});
