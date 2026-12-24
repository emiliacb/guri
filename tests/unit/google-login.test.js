/** How a person connects and disconnects their account of Google, against a false one. */
import { afterAll, afterEach, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { connect, goThrough, useGoogle, visit, yesIn } from "../gmail.js";
import { client, createGateway } from "../setup.js";

const guri = createGateway();
const fake = useGoogle(guri);
const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
afterEach(() => Object.assign(fake, { email: "emilia@example.com", leaves: [], refuses: false, deaf: false }));
afterAll(() => {
  fake.close();
  guri.close();
});
const optionsOf = async (who) => {
  const { sections } = await who.ask("GET /settings?section=accounts");
  return Object.fromEntries((sections[0].groups.find(({ title }) => title === "Gmail and Calendar")?.options ?? []).map((one) => [one.name.replace("google.", ""), one]));
};
const scopes = () => fake.asked.at(-1).scope.split(" ").map((scope) => scope.split("/").at(-1));

test("a person chooses what to give, accepts in Google, and by default the agents only read", async () => {
  const { connect: option } = await optionsOf(emilia);
  expect(option.fields.map(({ name, value }) => [name, value])).toEqual([["read", true], ["draft", false], ["send", false], ["see", true], ["change", false]]);
  const { copy: link } = await emilia.ask("POST /google/account");
  expect(link).toStartWith(`${guri.url}/google/login/`);
  const asks = await goThrough(link);
  expect(scopes()).toEqual(["openid", "email", "gmail.readonly", "calendar.events.owned.readonly"]);
  expect(asks.text).toContain("Is this guri of emilia yours?");
  expect(asks.policy).toContain("frame-ancestors 'none'");
  expect(fake.grants.size).toBe(0); // nothing is done until they say yes
  expect(await optionsOf(emilia)).not.toHaveProperty("account");

  const done = await visit(yesIn(link, asks));
  expect(done.text).toContain("emilia@example.com now, to read your mail, see your calendar");
  expect(await optionsOf(emilia)).toMatchObject({ account: { value: "emilia@example.com" }, disconnect: { danger: true } });
  expect(await optionsOf(ana)).not.toHaveProperty("account");
  for (const again of [link, yesIn(link, asks)]) expect((await visit(again)).status).toBe(410);
});

test("no token is in a file, in an answer or in what a screen gets", async () => {
  await emilia.listen();
  const secrets = [...fake.grants.keys(), "GOCSPX-THE-SECRET"];
  expect(secrets).toHaveLength(2);
  const answers = JSON.stringify([await emilia.ask("GET /settings"), await emilia.ask("GET /agents"), await emilia.ask("GET /paths"), emilia.events]);
  for (const secret of secrets) expect(answers).not.toContain(secret);
  for (const file of readdirSync(guri.dir).filter((name) => /\.db|\.json/.test(name))) for (const secret of [...secrets, "emilia@example.com"]) expect(readFileSync(join(guri.dir, file)).includes(secret), file).toBe(false);
  emilia.stop();
});

test("what the person left out in Google is not given, and without anything there is no account", async () => {
  fake.email = "ana@example.com";
  fake.leaves = ["gmail.send"];
  expect((await connect(ana, { read: true, send: true })).text).toContain("to read your mail.");
  expect((await optionsOf(ana)).connect.fields.filter(({ value }) => value).map(({ name }) => name)).toEqual(["read"]);
  await ana.ask("DELETE /google/account");
  fake.leaves = ["gmail.readonly"];
  expect((await connect(ana, { read: true })).text).toContain("Nothing was given");
  expect(await optionsOf(ana)).not.toHaveProperty("account");
  expect([...fake.grants.values()].map(({ email }) => email)).toEqual(["emilia@example.com"]);
  fake.refuses = true;
  expect((await goThrough((await ana.ask("POST /google/account")).copy)).text).toContain("Nothing changed");
  await expect(ana.ask("POST /google/account", { read: false })).rejects.toThrow("choose something");
  await expect(visit(`${guri.url}/google/callback?code=x&state=y`)).resolves.toMatchObject({ status: 410 });
});

test("to give nothing to Google when there was an account ends it, and to cancel does not", async () => {
  fake.refuses = true;
  expect((await goThrough((await emilia.ask("POST /google/account")).copy)).text).toContain("Nothing changed");
  expect((await optionsOf(emilia)).account.note).toBeUndefined();
  Object.assign(fake, { refuses: false, leaves: ["gmail.readonly"] });
  expect((await connect(emilia, { read: true })).text).toContain("Nothing was given");
  expect((await optionsOf(emilia)).account.note).toBe("Google ended the access. Connect it again");
  fake.revoked = [];
  fake.leaves = [];
  await connect(emilia);
});

test("to change the calendar is also to see it, and to give other things keeps the account", async () => {
  await connect(emilia, { change: true });
  expect(scopes().slice(2).sort()).toEqual(["calendar.events.owned", "calendar.events.owned.readonly"]);
  expect((await optionsOf(emilia)).account.help).toBe("The agents that you ask can change your calendar, see your calendar");
  expect(fake.revoked).not.toContain("emilia@example.com"); // it would end the new one too
  fake.email = "other@example.com";
  await connect(emilia);
  expect(fake.revoked.at(-1)).toBe("emilia@example.com");
  expect((await optionsOf(emilia)).account.value).toBe("other@example.com");
});

test("to disconnect ends it in Google too, in the settings and with the other way to take a secret away", async () => {
  expect((await emilia.ask("DELETE /google/account")).text).toContain("has no access");
  expect(fake.revoked.at(-1)).toBe("other@example.com");
  expect(guri.agent("emilia").subscriptions).toEqual({});
  await expect(emilia.ask("DELETE /google/account")).rejects.toMatchObject({ status: 404 });

  const secret = "/agents/emilia/accounts/google%2Faccount";
  await connect(emilia);
  await emilia.ask(`DELETE ${secret}`);
  expect([fake.revoked.at(-1), fake.grants.size]).toEqual(["emilia@example.com", 0]);
  await connect(emilia);
  await emilia.ask(`PUT ${secret}`, { secret: "not an account" });
  expect(fake.grants.size).toBe(0);
  expect(await optionsOf(emilia)).not.toHaveProperty("account");

  await connect(emilia);
  fake.deaf = true;
  expect(await emilia.ask("DELETE /google/account")).toMatchObject({ copy: "https://myaccount.google.com/connections" });
  expect(guri.agent("emilia").subscriptions).toEqual({});
});

test("a login that waits ends when its person disconnects or loses their access", async () => {
  const { copy: link } = await emilia.ask("POST /google/account");
  const asks = await goThrough(link);
  await emilia.ask("DELETE /google/account").catch(() => {});
  expect((await visit(yesIn(link, asks))).status).toBe(410);

  const { copy: other } = await ana.ask("POST /google/account");
  const page = await goThrough(other);
  guri.sessions.remove("ana");
  fake.grants.clear();
  expect((await visit(yesIn(other, page))).status).toBe(502);
  expect(fake.grants.size).toBe(0);
});
