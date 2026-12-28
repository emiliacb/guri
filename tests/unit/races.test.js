/** Many calls at once to what changes the same thing: one wins and the other knows it. */
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openRemote } from "../mcp-remote.js";
import { client, createData, createGateway } from "../setup.js";

const guri = createGateway(createData());
afterAll(() => guri.close());
const guest = client(guri);
const emilia = await client(guri).login("emilia");

async function invite(name, password) {
  const { code } = await emilia.ask("POST /invites", { name });
  await guest.ask(`PUT /agents/${name}/password`, { code, password });
}
const hasNothing = (name) => [guri.agent(name).password, guri.sql("SELECT id FROM sessions WHERE agent = ?", name), guri.unlocked.has(name)];

/** Does `work` with the owner taking the access of a person away just before a step of it, and says what was opened after that. */
async function losing(name, [of, step], work) {
  const [real, { open }] = [of[step], guri];
  const opened = [];
  of[step] = async (...args) => {
    of[step] = real;
    await emilia.ask(`DELETE /agents/${name}/password`);
    guri.open = (...given) => { opened.push(given[0]); return open.apply(guri, given); };
    return real.apply(of, args);
  };
  try {
    return [await work(), ...opened];
  } finally {
    of[step] = real;
    guri.open = open;
  }
}
const statusOf = async (who, route, body) => {
  const response = await who.raw(route, body);
  await response.body.cancel();
  return response.status;
};

test("an invitation loses the accounts, also when an old session is used while the password is hashed", async () => {
  // Who sends the code is a guest, or that same session.
  for (const [name, isLoggedIn] of [["fay", false], ["gus", true]]) {
    await invite(name, "the old password");
    const old = await client(guri).login(name, "the old password");
    await guri.connect(name, "mine", "token-SECRET");
    const { code } = await emilia.ask("POST /invites", { name });
    const { hash } = Bun.password;
    Bun.password.hash = (...args) => {
      Bun.password.hash = hash;
      guri.sessions.find(old.token);
      return hash.apply(Bun.password, args);
    };
    try {
      await (isLoggedIn ? old : guest).ask(`PUT /agents/${name}/password`, { code, password: "a new password" });
    } finally { Bun.password.hash = hash; }
    expect([guri.agent(name).subscriptions, guri.unlocked.get(name).accounts]).toEqual([{}, {}]);
    expect(await statusOf(old, "GET /sessions")).toBe(isLoggedIn ? 200 : 401);
  }
});

test("a change with the old password does not win over an invitation that ends while it is checked", async () => {
  await invite("hal", "the old password");
  const old = await client(guri).login("hal", "the old password");
  const { code } = await emilia.ask("POST /invites", { name: "hal" });
  const { verify } = Bun.password;
  let invited;
  Bun.password.verify = (...args) => {
    Bun.password.verify = verify;
    invited = guri.sessions.setPassword("hal", { password: "of the invitation", code }, { address: "1.1.1.1" });
    return verify.apply(Bun.password, args);
  };
  try {
    expect(await statusOf(old, "PUT /agents/hal/password", { old: "the old password", password: "of the change" })).toBe(403);
  } finally { Bun.password.verify = verify; }
  await invited;
  expect((await client(guri).login("hal", "of the invitation")).token).toBeString();
});

test("an account that is still being read when an invitation ends is not saved", async () => {
  await invite("ida", "the old password");
  const { call } = guri;
  guri.call = async (...args) => {
    guri.call = call;
    await invite("ida", "a new password");
    return call.apply(guri, args);
  };
  try {
    await expect(guri.connect("ida", "mine", "token-SECRET")).rejects.toMatchObject({ status: 401 });
  } finally { guri.call = call; }
  expect([guri.agent("ida").subscriptions, guri.unlocked.get("ida").accounts]).toEqual([{}, {}]);
});

test("who loses their access while they log in or change their password does not keep it", async () => {
  await invite("bea", "the password of bea");
  guri.unlocked.delete("bea"); // or the login would not have to open it
  expect(await losing("bea", [guri, "unlock"], () => statusOf(guest, "POST /sessions", { name: "bea", password: "the password of bea" }))).toEqual([401]);
  expect(hasNothing("bea")).toEqual([null, [], false]);

  guri.sessions.waits.clear();
  await invite("carl", "the password of carl");
  const carl = await client(guri).login("carl", "the password of carl");
  expect(await losing("carl", [guri, "rekey"], () => statusOf(carl, "PUT /agents/carl/password", { old: "the password of carl", password: "another of carl" }))).toEqual([403]);
  expect(hasNothing("carl")).toEqual([null, [], false]);

  // With a code, while the password is hashed and while its key is made.
  for (const [name, step] of [["dan", [Bun.password, "hash"]], ["eve", [guri, "rekey"]]]) {
    const { code } = await emilia.ask("POST /invites", { name });
    expect(await losing(name, step, () => statusOf(guest, `PUT /agents/${name}/password`, { code, password: "a long password" }))).toEqual([403]);
    expect(hasNothing(name)).toEqual([null, [], false]);
  }
});

test("of two yes to a draft, one puts it to use and the other is told", async () => {
  const draft = join(guri.dir, "drafts", "extra");
  mkdirSync(draft, { recursive: true });
  writeFileSync(join(draft, "extra.js"), "export const a = () => ({});");
  writeFileSync(join(draft, "plugin.json"), JSON.stringify({ "extra/a": { function: "a", help: "does nothing" } }));
  const { sections } = await emilia.ask("GET /settings?section=plugins");
  const { version } = sections[0].groups.flatMap(({ options }) => options).find(({ name }) => name === "draft.extra").change.input;
  const [one, other] = await Promise.allSettled([emilia.ask("PUT /drafts/extra", { version }), emilia.ask("PUT /drafts/extra", { version })]);
  expect([one.value?.text ?? other.value?.text, one.reason?.message ?? other.reason?.message]).toEqual(["extra is on.", "extra has a yes already, which is being done"]);
});

test("of two MCP servers with one name that are added at once, one is kept", async () => {
  const fake = openRemote();
  const add = [emilia, "POST /mcp/servers", { name: "one", url: fake.url }];
  expect((await Promise.all([statusOf(...add), statusOf(...add)])).sort()).toEqual([200, 409]);
  expect((await emilia.ask("GET /mcp/servers")).servers.map(({ name }) => name)).toEqual(["one"]);
  fake.close();
});
