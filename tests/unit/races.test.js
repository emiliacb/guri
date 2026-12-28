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

/** The statuses of requests that are sent at the same time, each one as [who, route, body]. */
const atOnce = (...requests) => Promise.all(requests.map(async ([who, route, body]) => {
  const response = await who.raw(route, body);
  await response.body.cancel();
  return response.status;
}));

async function invite(name, password) {
  const { code } = await emilia.ask("POST /invites", { name });
  await guest.ask(`PUT /agents/${name}/password`, { code, password });
}
const hasNothing = (name) => [guri.agent(name).password, guri.sql("SELECT id FROM sessions WHERE agent = ?", name), guri.unlocked.has(name)];

test("who loses their access while they log in or change their password does not keep it", async () => {
  await invite("bea", "the password of bea");
  expect(await atOnce([guest, "POST /sessions", { name: "bea", password: "the password of bea" }], [emilia, "DELETE /agents/bea/password"])).toEqual([401, 200]);
  expect(hasNothing("bea")).toEqual([null, [], false]);

  guri.sessions.waits.clear();
  await invite("carl", "the password of carl");
  const carl = await client(guri).login("carl", "the password of carl");
  expect(await atOnce([carl, "PUT /agents/carl/password", { old: "the password of carl", password: "another of carl" }], [emilia, "DELETE /agents/carl/password"])).toEqual([401, 200]);
  expect(hasNothing("carl")).toEqual([null, [], false]);

  const { code } = await emilia.ask("POST /invites", { name: "dan" });
  expect((await atOnce([guest, "PUT /agents/dan/password", { code, password: "the password of dan" }], [emilia, "DELETE /agents/dan/password"]))[0]).toBe(403);
  expect(hasNothing("dan")).toEqual([null, [], false]);
});

test("of two removals of the same thing, one is told that it was not there", async () => {
  await invite("eva", "the password of eva");
  await emilia.ask("PUT /statuses/doing", {});
  await emilia.ask("PUT /agents/emilia/accounts/mine", { secret: "token-x" });
  for (const [route, status] of [["DELETE /agents/eva/password", 409], ["DELETE /statuses/doing", 404], ["DELETE /agents/emilia/accounts/mine", 404]]) {
    expect((await atOnce([emilia, route], [emilia, route])).sort(), route).toEqual([200, status]);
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
  expect((await atOnce(add, add)).sort()).toEqual([200, 409]);
  expect((await emilia.ask("GET /mcp/servers")).servers.map(({ name }) => name)).toEqual(["one"]);
  fake.close();
});
