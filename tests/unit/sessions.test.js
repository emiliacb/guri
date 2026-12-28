import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PASSWORD, close, createGuri, provider, say } from "../setup.js";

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

test("a wrong password makes its name and its address wait, and nobody else", async () => {
  const guri = createGuri();
  expect(await statusOf(() => login(guri, "emilia", "no"))).toBe(401);
  expect(await statusOf(() => login(guri, "nobody", PASSWORD, "2.2.2.2"))).toBe(401);
  expect(await statusOf(() => login(guri, "emilia", PASSWORD, "3.3.3.3"))).toBe(429); // the name, from anywhere
  expect(await statusOf(() => login(guri, "ana", PASSWORD))).toBe(429); // the address, with any name
  expect(await statusOf(() => login(guri, "ana", PASSWORD, "3.3.3.3"))).toBe(200);
  await Bun.sleep(1_050);
  expect(await statusOf(() => login(guri, "emilia", "no", "3.3.3.3"))).toBe(401);
  await Bun.sleep(1_050);
  expect(await statusOf(() => login(guri, "emilia", PASSWORD, "3.3.3.3"))).toBe(429); // the second wait is longer
  await Bun.sleep(1_000);
  expect(await statusOf(() => login(guri, "emilia"))).toBe(200);
  expect(await Promise.all([1, 2, 3].map(() => statusOf(() => login(guri, "ana", "no", "4.4.4.4"))))).toEqual([401, 429, 429]); // at once they are one try
  expect(guri.sql("SELECT count(*) AS count FROM sessions")[0].count).toBe(2);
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
