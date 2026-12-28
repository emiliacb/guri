/** Many calls at once to what changes the same thing: one wins and the other knows it. */
import { afterAll, expect, test } from "bun:test";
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
  expect(await atOnce([guest, "PUT /agents/dan/password", { code, password: "the password of dan" }], [emilia, "DELETE /agents/dan/password"])).toEqual([403, 200]);
  expect(hasNothing("dan")).toEqual([null, [], false]);
});
