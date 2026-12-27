/** The other ways to log in, with a service that believes whatever it is told. */
import { expect, test } from "bun:test";
import { PASSWORD, addPlugin, client, close, createData, createGateway, createGuri, newPort, provider, settle } from "../setup.js";

const statusOf = (work) => Promise.resolve().then(work).then(() => 200, (error) => error.status);

test("an account is of only one person, also when two link it at once, and each person has one of each service", async () => {
  const guri = createGuri();
  const link = (person, account) => statusOf(() => guri.logins.link({ person }, { way: "moon", account, label: `${account}@moon` }));
  const who = (account) => guri.bridges.linkOf("login/moon", account)?.person;
  expect((await Promise.all(["emilia", "ana"].map((person) => link(person, "7")))).toSorted()).toEqual([200, 409]);
  expect([who("7"), guri.logins.of("ana", "moon")]).toEqual(["emilia", undefined]);
  expect([await link("ana", "8"), await link("emilia", "9"), await link("ana", "7")]).toEqual([200, 200, 200]); // emilia has another one now
  guri.logins.link({ person: "ana" }, { way: "sun", account: "9" });
  expect([who("7"), who("8"), who("9"), who("7@moon")]).toEqual(["ana", undefined, "emilia", undefined]); // the label is nobody

  guri.logins.forget("ana", "moon");
  expect([who("7"), who("9"), guri.logins.of("ana", "sun").from]).toEqual([undefined, "emilia", "9"]);
  expect(await link("emilia", "7")).toBe(200);
  close(guri);
});

test("who loses their access or gets a new password loses their accounts, also when they change it themselves", async () => {
  const guri = createGuri();
  const { sessions, logins, bridges } = guri;
  const ways = [
    [1, () => sessions.setPassword("ana", { password: "another password", old: PASSWORD }, { person: "ana" })],
    [1, () => sessions.setPassword("ana", { password: "a new password", code: sessions.invite("ana").code }, {})],
    [0, () => sessions.remove("ana")],
  ];
  for (const [left, lose] of ways) {
    logins.link({ person: "ana" }, { way: "moon", account: "9" });
    bridges.save({ links: [...bridges.read().links.filter(({ bridge }) => bridge !== "pigeon"), { bridge: "pigeon", from: "9", person: "ana", channel: 1 }] });
    await lose();
    expect(logins.of("ana", "moon")).toBeUndefined();
    expect(bridges.read().links).toHaveLength(left); // a new password leaves the ones of the bridges
  }
  close(guri);
});

/** With a plugin that lets in who says the account that they have in "Moon". */
function withMoon() {
  const dir = createData();
  addPlugin(dir, "moon", `
    export async function login({ account, password }, { person, call }) {
      if (!person) return call("login/open", { way: "moon", account, device: "a moon" });
      await call("login/check", { password });
      return call("login/link", { way: "moon", account, label: account + "@moon" });
    }`, { about: { uses: ["login/check", "login/link", "login/open"] }, "POST /logins/moon": { function: "login", by: "guest person", login: "Moon", params: ["account", "password?"], help: "log in with Moon" } });
  return dir;
}

test("only a linked account comes in, as the person who linked it with their password", async () => {
  const guri = createGateway(withMoon());
  const [guest, emilia, ana] = [client(guri), await client(guri).login("emilia"), await client(guri).login("ana")];
  expect(guri.logins.ways()).toMatchObject([{ name: "moon", title: "Moon" }]);
  expect((await guest.ask("GET /paths")).paths.find(({ login }) => login)).toMatchObject({ path: "POST /logins/moon", login: "Moon" });

  await expect(guest.ask("POST /logins/moon", { account: "7" })).rejects.toMatchObject({ status: 403, message: expect.stringContaining("nobody here has linked") });
  await expect(emilia.ask("POST /logins/moon", { account: "7", password: "no" })).rejects.toMatchObject({ status: 401 });
  guri.sessions.waits.clear();
  await emilia.ask("POST /logins/moon", { account: "7", password: PASSWORD });
  expect([guri.logins.of("emilia", "moon").name, guri.logins.of("ana", "moon")]).toEqual(["7@moon", undefined]);

  const { token, person } = await guest.ask("POST /logins/moon", { account: "7" });
  expect(person).toBe("emilia");
  expect(await client(guri, token).status("GET /channels")).toBe(200);
  await expect(guest.ask("POST /logins/moon", { account: "7@moon" })).rejects.toMatchObject({ status: 403 }); // the label is nobody
  await expect(ana.ask("POST /logins/moon", { account: "7", password: PASSWORD })).rejects.toMatchObject({ status: 409 });
  expect(await guest.status("POST /login/open", { way: "moon", account: "7" })).toBe(404);
  guri.close();
});

test("a new account takes the place of the one before, and that or unlinking closes the other sessions", async () => {
  const guri = createGateway(withMoon());
  const emilia = await client(guri).login("emilia");
  const link = (account) => emilia.ask("POST /logins/moon", { account, password: PASSWORD });
  const openWith = async (account) => client(guri, (await client(guri).ask("POST /logins/moon", { account })).token);
  const areOpen = (...screens) => Promise.all(screens.map((screen) => screen.status("GET /channels")));
  await link("7");
  const old = await openWith("7");
  await link("7");
  expect(await areOpen(emilia, old)).toEqual([200, 200]); // the same one changes nothing
  await link("8");
  expect(await areOpen(emilia, old)).toEqual([200, 401]);
  await expect(openWith("7")).rejects.toMatchObject({ status: 403 });
  const last = await openWith("8");
  await emilia.ask("DELETE /logins/moon");
  expect(await areOpen(emilia, last)).toEqual([200, 401]);
  await expect(openWith("8")).rejects.toMatchObject({ status: 403 });
  await expect(emilia.ask("DELETE /logins/moon")).rejects.toMatchObject({ status: 404 });
  expect(await statusOf(() => client(guri).login("emilia"))).toBe(200);
  guri.close();
});

test("a session that an invitation closed cannot finish a link that it began", async () => {
  const dir = createData();
  addPlugin(dir, "moon", `
    export async function login({ account, password }, { call }) {
      await call("login/check", { password });
      await globalThis.heldForTests;
      return call("login/link", { way: "moon", account });
    }`, { about: { uses: ["login/check", "login/link", "login/open"] }, "POST /logins/moon": { function: "login", by: "guest person", login: "Moon", params: ["account", "password?"], help: "log in with Moon" } });
  const guri = createGateway(dir);
  const { promise, resolve } = Promise.withResolvers();
  globalThis.heldForTests = promise;
  const ana = await client(guri).login("ana");
  const linking = statusOf(() => ana.ask("POST /logins/moon", { account: "7", password: PASSWORD }));
  await guri.sessions.setPassword("ana", { password: "a new password", code: guri.sessions.invite("ana").code }, {});
  resolve();
  expect([await linking, guri.logins.of("ana", "moon")]).toEqual([401, undefined]);
  guri.close();
});

test("all the screens of a person are told that there is a new way in", async () => {
  const guri = createGuri();
  const told = [];
  guri.onNotice = (_, text, person) => told.push(`${person}: ${text}`);
  guri.logins.link({ person: "emilia" }, { way: "moon", account: "7", label: "emi" });
  expect(told).toEqual(["emilia: emi, of moon, can log in as you now. If it was not you, take it away in Accounts of the settings and change your password"]);
  close(guri);
});

test("a session without the password only opens the accounts with it, once, and nothing is lost", async () => {
  const dir = withMoon();
  const first = createGateway(dir);
  first.saveAgent({ name: "helper", model: "mine", password: null });
  const emilia = await client(first).login("emilia");
  await emilia.ask("PUT /agents/emilia/accounts/mine", { secret: "token-SECRET" });
  await emilia.ask("POST /logins/moon", { account: "7", password: PASSWORD });
  const { token } = await client(first).ask("POST /logins/moon", { account: "7" });
  const kept = () => first.sql("SELECT key FROM sessions ORDER BY id DESC LIMIT 1");
  const moon = client(first, token);
  await moon.ask("POST /messages", { channel: "@helper", text: "hello" }); // the gateway still has them open
  await settle(first);
  expect(provider.requests.at(-1).account).toBe("token-SECRET");
  expect(kept()).toEqual([{ key: "" }]);
  await emilia.ask("DELETE /sessions/current");
  first.close();
  close(first);

  const second = createGateway(dir, newPort());
  const before = second.sql("SELECT salt, subscriptions FROM agents WHERE name = 'emilia'");
  const again = client(second, token);
  const locked = async (...request) => (await again.raw(...request)).json();
  const wanted = { error: "write your password to open the accounts that you connected", account: { bot: "helper", title: "Mine", locked: true }, fatal: true };
  expect(await locked("POST /messages", { channel: "@helper", text: "hello" })).toEqual(wanted);
  expect(await locked(`GET /channels/${encodeURIComponent("@helper")}`)).toEqual(wanted);
  expect(await locked("PUT /agents/emilia/accounts/mine", { secret: "token-other" })).toEqual({ error: wanted.error, account: { locked: true }, fatal: true });
  expect(await again.status("POST /messages", { channel: "terminal", text: "@guri hello" })).toBe(200);
  await expect(again.ask("PUT /sessions/current/password", { password: "no" })).rejects.toMatchObject({ status: 401 });
  second.sessions.waits.clear();
  await again.ask("PUT /sessions/current/password", { password: PASSWORD });
  await again.ask("POST /messages", { channel: "@helper", text: "hello" });
  await settle(second);
  expect(provider.requests.at(-1).account).toBe("token-SECRET");
  expect(second.sql("SELECT salt, subscriptions FROM agents WHERE name = 'emilia'")).toEqual(before);
  second.close();
  close(second);

  const third = createGateway(dir, newPort());
  await client(third, token).ask("POST /messages", { channel: "@helper", text: "hello" });
  await settle(third);
  expect(provider.requests.at(-1).account).toBe("token-SECRET");
  third.unlocked.clear();
  third.sql("UPDATE sessions SET key = ''");
  await client(third, token).ask("DELETE /agents/emilia/accounts/mine"); // taking it away opens nothing
  expect(third.agent("emilia").subscriptions).toEqual({});
  third.close();
});

test("the settings say what is linked, link it and take it away, only for its person", async () => {
  const guri = createGateway(withMoon());
  const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
  const optionsOf = async (me) => (await me.ask("GET /settings?section=accounts")).sections[0].groups.find(({ title }) => title === "Moon").options;
  const [link] = await optionsOf(emilia);
  expect(link).toMatchObject({ name: "login.moon.link", title: "Log in with Moon", change: { path: "POST /logins/moon" }, fields: [{ name: "password", type: "secret" }] });
  await emilia.ask(link.change.path, { account: "7", password: PASSWORD });
  const [who, again, end] = await optionsOf(emilia);
  expect([who.value, again.title, end.change]).toEqual(["7@moon", "Link another one", { path: "DELETE /logins/:way", input: { way: "moon" } }]);
  expect(await optionsOf(ana)).toHaveLength(1);
  await emilia.ask("DELETE /logins/moon");
  expect(await optionsOf(emilia)).toEqual([link]);
  guri.close();
});
