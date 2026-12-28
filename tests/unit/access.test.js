/**
 * Who each route of the API answers, all of them against what is only of emilia: a private channel, her conversation with guri and a routine.
 * A new route needs its line here. The paths without a method are not routes, and server.test.js says that no request reaches them.
 */
import { afterAll, expect, test } from "bun:test";
import { request } from "../../src/agent-api.js";
import { client, createData, createGateway, settle } from "../setup.js";

const guri = createGateway(createData());
afterAll(() => guri.close());
const emilia = await client(guri).login("emilia");
const ana = await client(guri).login("ana");
const guest = client(guri);

/** What each route gets in its address and, if it takes something, in its body or query. `:secret` is a message of the private channel. */
const IDS = { channel: "vault", name: "guri", id: "999999", bridge: "nothing", screen: "999999", agent: "guri", person: "ana", server: "nothing", tool: "echo", computer: "x", issue: "X-1", step: "x", way: "nothing", model: "mine", event: "x" };
const BODIES = { "POST /messages": { channel: "vault", text: "intrude" }, "GET /messages": { channel: "vault" }, "PATCH /messages/:id": { text: "changed", from: 1 }, "PATCH /channels/:channel": { goal: "mine now" }, "PUT /channels/:channel/subscription": { level: "all" }, "POST /channels": { channel: "vault/inside", goal: "g" }, "POST /links": { bridge: "telegram", channel: "vault" }, "POST /stickers": { message: ":secret" }, "POST /wiki/pages": { name: "p", inside: "vault" }, "PATCH /wiki/pages": { channel: "vault", text: "x" }, "POST /wiki/pages/mark": { channel: "vault", source: "a", id: "a1" }, "POST /wiki/pages/verify": { channel: "vault", from: "1.0" }, "POST /channels/:channel/questions": { text: "x" }, "POST /channels/:channel/answers": { id: 1, answers: ["x"] }, "POST /channels/:channel/progress": { is: "done" }, "PUT /screens/:screen": { channel: "vault" }, "PATCH /sidebars": { favorite: "vault" }, "GET /config": { channel: "vault" }, "GET /search": { q: "SECRET" }, "PATCH /routines/:id": { paused: true }, "GET /wiki/pages": { of: "vault" }, "GET /wiki": { channel: "vault" }, "GET /wiki/search": { q: "SECRET" }, "PUT /agents/:name/password": { password: "a long password" }, "DELETE /agents/:name/password": {}, "PUT /agents/:name/away": { bridge: "" }, "PUT /agents/:name/accounts/:model": { secret: "token-x" } };

/** The status for: nobody logged in, ana, who is not in the channel, guri working for ana in #terminal, and emilia, who is the owner. Somebody who lost their access gets 401 in all of them. */
const ROUTES = {
  "GET /paths": [200, 200, 200, 200],
  "GET /health": [200, 200, 404, 200],
  "POST /sessions": [400, 400, 404, 400],
  "GET /sessions": [401, 200, 404, 200],
  "DELETE /sessions/:id": [401, 404, 404, 404],
  "PUT /sessions/current/password": [401, 400, 404, 400],
  "DELETE /logins/:way": [401, 404, 404, 404],
  "POST /invites": [401, 403, 404, 200],
  "PUT /agents/:name/password": [403, 403, 404, 401],
  "DELETE /agents/:name/password": [401, 403, 404, 409],
  "GET /events": [401, 200, 404, 200],
  "PUT /screens/:screen": [401, 403, 404, 404],
  "GET /messages": [401, 403, 400, 200],
  "GET /preview": [401, 400, 404, 400],
  "GET /search": [401, 200, 404, 200],
  "POST /messages": [401, 403, 400, 200],
  "PATCH /messages/:id": [401, 403, 400, 200],
  "GET /messages/:id/log": [401, 403, 400, 200],
  "DELETE /messages/:id": [401, 409, 404, 409],
  "DELETE /channels/:channel/turn": [401, 403, 403, 200],
  "POST /images": [401, 400, 404, 400],
  "GET /images/:name": [401, 404, 404, 404],
  "GET /stickers": [401, 200, 200, 200],
  "POST /stickers": [401, 403, 404, 400],
  "DELETE /stickers/:name": [401, 404, 404, 404],
  "GET /agents": [401, 200, 404, 200],
  "POST /agents": [401, 400, 400, 400],
  "PATCH /agents/:name": [401, 200, 200, 200],
  "GET /agents/:name/log": [401, 200, 200, 200],
  "PUT /agents/:name/accounts/:model": [401, 403, 404, 200],
  "DELETE /agents/:name/accounts/:model": [401, 403, 404, 200],
  "PUT /agents/:name/away": [401, 403, 403, 200],
  "GET /config": [401, 403, 200, 200],
  "PATCH /sidebars": [401, 403, 404, 200],
  "PUT /sidebars": [401, 200, 404, 200],
  "GET /settings": [401, 200, 404, 200],
  "PATCH /config": [401, 403, 404, 400],
  "PUT /keys": [401, 200, 404, 200],
  "PUT /plugins/:name": [401, 403, 404, 400],
  "PUT /drafts/:name": [401, 403, 404, 400],
  "DELETE /plugins/:name": [401, 403, 404, 404],
  "POST /links": [401, 403, 404, 404],
  "POST /encryption": [401, 403, 404, 400],
  "PUT /encryption": [401, 403, 404, 400],
  "DELETE /encryption": [401, 403, 404, 400],
  "POST /code": [401, 400, 404, 400],
  "PUT /code": [401, 400, 404, 400],
  "DELETE /links/:bridge": [401, 200, 404, 200],
  "POST /reset": [401, 403, 404, 400],
  "GET /guides/:name": [401, 404, 404, 404],
  "GET /drafts/:name/files": [401, 404, 403, 404],
  "PATCH /drafts/:name/files": [401, 404, 403, 404],
  "POST /channels/:channel/questions": [401, 404, 403, 404],
  "POST /channels/:channel/answers": [401, 403, 404, 400],
  "POST /channels/:channel/progress": [401, 403, 404, 400],
  "POST /channels/:channel/archive": [401, 403, 400, 400],
  "GET /channels": [401, 200, 200, 200],
  "GET /channels/:channel": [401, 403, 404, 200],
  "PUT /channels/:channel/members/:name": [401, 403, 400, 403],
  "POST /channels": [401, 403, 403, 200],
  "PATCH /channels/:channel": [401, 403, 400, 200],
  "GET /channels/:channel/log": [401, 403, 400, 200],
  "PUT /channels/:channel/subscription": [401, 403, 400, 200],
  "GET /statuses": [401, 200, 404, 200],
  "PUT /statuses/:name": [401, 200, 200, 200],
  "DELETE /statuses/:name": [401, 200, 404, 200],
  "GET /board": [401, 200, 404, 200],
  "GET /board/short": [401, 200, 404, 200],
  "PUT /board/filters": [401, 200, 404, 200],
  "GET /board/settings": [401, 403, 404, 200],
  "PATCH /board/settings": [401, 403, 404, 400],
  "GET /files": [401, 200, 404, 200],
  "POST /files/:id/open": [401, 404, 404, 404],
  "GET /files/:id/file": [401, 404, 404, 404],
  "DELETE /files/:id": [401, 404, 404, 404],
  "GET /files/settings": [401, 403, 404, 200],
  "GET /github/apps/:agent": [401, 403, 404, 200],
  "POST /github/apps/:agent": [401, 403, 404, 200],
  "DELETE /github/apps/:agent": [401, 403, 404, 404],
  "PUT /github/apps/:agent/people/:person": [401, 403, 404, 400],
  "GET /github/connect/:id": [410, 410, 404, 410],
  "GET /github/callback": [410, 410, 404, 410],
  "GET /github/installed": [200, 200, 404, 200],
  "GET /github": [401, 404, 400, 404],
  "PUT /github/repositories": [401, 404, 400, 404],
  "GET /google/setup": [401, 403, 404, 200],
  "GET /google/setup/:step": [401, 403, 404, 404],
  "PUT /google/client": [401, 403, 404, 200],
  "GET /google/account": [401, 200, 404, 200],
  "PATCH /google/account": [401, 400, 404, 400],
  "DELETE /google/account": [401, 404, 404, 404],
  "GET /mcp/servers": [401, 200, 200, 200],
  "POST /mcp/servers": [401, 400, 400, 400],
  "DELETE /mcp/servers/:server": [401, 404, 404, 404],
  "GET /mcp/keys": [401, 200, 404, 200],
  "GET /mcp/servers/:server/tools": [401, 404, 404, 404],
  "POST /mcp/servers/:server/tools/:tool": [401, 404, 404, 404],
  "GET /mcp/login/:id": [410, 410, 404, 410],
  "GET /mcp/callback": [410, 410, 404, 410],
  "GET /logins/google/setup": [401, 403, 404, 200],
  "GET /logins/google/setup/:step": [401, 403, 404, 404],
  "PUT /logins/google/client": [401, 403, 404, 200],
  "GET /routines": [401, 200, 404, 200],
  "POST /routines": [401, 200, 200, 200],
  "PATCH /routines/:id": [401, 404, 404, 200],
  "POST /routines/:id/runs": [401, 404, 404, 200],
  "DELETE /routines/:id": [401, 404, 404, 200],
  "GET /wiki": [401, 200, 404, 200],
  "GET /wiki/pages": [401, 404, 404, 404],
  "GET /wiki/search": [401, 200, 404, 200],
  "POST /wiki/pages": [401, 400, 400, 400],
  "PATCH /wiki/pages": [401, 404, 404, 404],
  "POST /wiki/pages/mark": [401, 404, 404, 404],
  "POST /wiki/pages/verify": [401, 404, 404, 404],
  "GET /wiki/settings": [401, 403, 404, 200],
  "PUT /wiki/settings": [401, 403, 404, 400],
  "GET /wiki/mode": [401, 200, 404, 200],
  "PUT /wiki/mode": [401, 400, 404, 400],
};

test("each route answers each one only what they can", async () => {
  const { code } = await emilia.ask("POST /invites", { name: "bea" });
  await guest.ask("PUT /agents/bea/password", { code, password: "the password of bea" });
  const bea = await client(guri).login("bea", "the password of bea");
  guri.join("terminal", "bea");
  await emilia.ask("DELETE /agents/bea/password");
  guri.config.channels.vault = { private: true };
  guri.saveConfig(guri.config);
  guri.create("vault", "emilia");
  const { id: secret } = await emilia.ask("POST /messages", { channel: "vault", text: "SECRET-1" });
  await emilia.ask("POST /messages", { channel: "guri/emilia", text: "SECRET-2" });
  await emilia.ask("POST /routines", { first: "2099-01-01T09:00", every: "1d", text: "SECRET-3" });
  await settle(guri);
  const [{ id: routine }] = (await emilia.ask("GET /routines")).rows;
  const terminal = guri.channelId("terminal");
  const who = { tool: true, bot: "guri", channel: terminal, person: "ana", starter: "ana", asked: "person", host: "here", owner: "emilia", work: { channel: terminal, rows: [{ id: guri.lastId(), author: "ana", person: true, asks: true, channel: terminal, content: { text: "x" } }] } };

  /** The address and the body of the request of a route. */
  function requestOf(path) {
    const [method, route] = path.split(" ");
    const own = { id: /messages/.test(route) ? secret : /routines/.test(route) ? routine : undefined, name: /password|accounts|away/.test(route) ? "emilia" : /members/.test(route) ? "ana" : undefined };
    const address = route.replace(/:(\w+)/g, (_, name) => own[name] ?? IDS[name] ?? "nothing");
    const input = BODIES[path] && Object.fromEntries(Object.entries(BODIES[path]).map(([key, value]) => [key, value === ":secret" ? secret : value]));
    return { method, path: method === "GET" && input ? `${address}?${new URLSearchParams(input)}` : address, body: method !== "GET" && input ? JSON.stringify(input) : undefined };
  }
  /** What that answers to a person, or to nobody. The stream of events does not end, so only its status is read. */
  async function send(who, path) {
    const one = requestOf(path);
    guri.sessions.waits.clear(); // or a wrong password would make the next ones wait
    const response = await who.raw(`${one.method} ${one.path}`, one.body);
    const text = path === "GET /events" && response.ok ? "" : await response.text();
    if (!text) await response.body?.cancel();
    return { status: response.status, text };
  }

  const paths = guri.routes.map(([, path]) => path);
  expect(Object.keys(ROUTES).sort()).toEqual([...paths].sort());
  const got = Object.fromEntries(paths.map((path) => [path, []]));
  const told = [];
  for (const path of paths) {
    const [nobody, removed, outsider] = [await send(guest, path), await send(bea, path), await send(ana, path)];
    const agent = await request(guri, requestOf(path), who);
    got[path].push(nobody.status, outsider.status, agent.status);
    expect(removed.status, path).toBe(401);
    for (const text of [nobody.text, outsider.text, agent.body]) if (/SECRET-\d/.test(text)) told.push(path);
    await settle(guri);
  }
  expect(told).toEqual([]);
  expect((await emilia.ask("GET /messages?channel=vault")).map(({ content, edited }) => [content.text, edited])[0]).toEqual(["SECRET-1", undefined]);
  expect((await emilia.ask("GET /channels")).find(({ path }) => path === "vault").goal).toBeUndefined();
  expect((await emilia.ask("GET /routines")).rows[0]).toMatchObject({ id: routine, title: "SECRET-3", status: "Active" });
  expect(guri.isIn("ana", "vault")).toBe(false);

  for (const path of paths) got[path].push((await send(emilia, path)).status);
  expect(got).toEqual(ROUTES);
  await settle(guri);
}, 60_000);
