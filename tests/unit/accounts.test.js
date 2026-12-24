import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Fatal } from "../../src/guri.js";
import { PASSWORD, close, createGuri, provider, say, settle } from "../setup.js";

/** With @helper, who needs the account of who asks, and the one of emilia connected. */
async function connected() {
  const guri = createGuri();
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  for (const name of ["emilia", "ana"]) await guri.unlock(name, PASSWORD);
  await guri.connect("emilia", "mine", "token-SECRET\n");
  return guri;
}

test("an account is saved encrypted, and only its person can open it", async () => {
  const guri = await connected();
  const row = (name) => guri.sql("SELECT salt, subscriptions FROM agents WHERE name = ?", name)[0];
  expect(row("emilia").salt).not.toBe(row("ana").salt); // with the same password
  await say(guri, "hello", "helper/emilia");
  expect(provider.requests[0].account).toBe("token-SECRET");

  guri.sql("UPDATE agents SET subscriptions = ?, salt = ? WHERE name = 'ana'", row("emilia").subscriptions, row("emilia").salt);
  guri.unlocked.delete("ana");
  await guri.unlock("ana", PASSWORD);
  await expect(say(guri, "hello", "helper/ana", "ana")).rejects.toThrow("connect your Mine account");
  expect(provider.requests).toHaveLength(1);

  close(guri);
  for (const file of readdirSync(guri.dir).filter((name) => name.includes(".db"))) expect(readFileSync(join(guri.dir, file)).includes("token-SECRET"), file).toBe(false);
});

test("after guri opens again, it waits for the person to log in", async () => {
  const guri = await connected();
  close(guri);
  const again = createGuri(guri.dir);
  again.send("hello", { channel: "helper/emilia", author: "emilia" });
  await Bun.sleep(150);
  expect(provider.requests).toHaveLength(0);
  await again.unlock("emilia", PASSWORD);
  await settle(again);
  expect(provider.requests[0].account).toBe("token-SECRET");
});

test("an account can be changed and removed, and a wrong one is not saved", async () => {
  const guri = await connected();
  await expect(guri.connect("emilia", "mine", "hello")).rejects.toThrow("not a token");
  await expect(guri.connect("emilia", "sonnet", "token-x")).rejects.toThrow("does not use the account");
  await guri.connect("emilia", "mine", "token-other");
  await say(guri, "hello", "helper/emilia");
  expect(provider.requests[0].account).toBe("token-other");
  await guri.connect("emilia", "mine", null);
  await expect(say(guri, "hello", "helper/emilia")).rejects.toThrow("connect your Mine account");
  expect(guri.agent("emilia").subscriptions).toEqual({});
});

test("without the account a message is not sent, and nothing is said in the channel", async () => {
  const guri = await connected();
  const count = () => guri.find("TRUE").length;
  guri.config.channels["/"].bots = ["guri", "helper"];
  guri.saveConfig(guri.config);
  const before = count();
  const error = await say(guri, "@helper hello", "terminal", "ana").catch((thrown) => thrown);
  expect(error.account).toEqual({ bot: "helper", model: "mine", title: "Mine", command: "get a token", connected: false });
  expect(count()).toBe(before);
  expect(await say(guri, "@guri hello", "terminal", "ana")).toBe("ok");
});

test("an account that the provider rejects is asked for again", async () => {
  const guri = await connected();
  provider.answers = [Object.assign(new Fatal("rejected"), { badAccount: true })];
  expect(await say(guri, "hello", "helper/emilia")).toContain("rejected");
  await expect(say(guri, "hello", "helper/emilia")).rejects.toThrow("connect your Mine account");
  await guri.connect("emilia", "mine", "token-other");
  expect(await say(guri, "hello", "helper/emilia")).toBe("ok");
});
