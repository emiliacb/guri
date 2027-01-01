import { afterAll, expect, test } from "bun:test";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sizesIn } from "../../src/gateway.js";
import { imageOf, readPixels } from "../../src/stickers.js";
import { PASSWORD, addPlugin, client, createData, createGateway, lastRead, provider, settle, until } from "../setup.js";

const dir = createData();
addPlugin(dir, "probe", `
  export const who = (input, { person, bot, tool }) => JSON.stringify({ person, tool: tool ? bot : undefined, input });
  export const key = () => "THE KEY";
  export const inner = (_, { call }) => call("probe/key");`, {
  "GET /probe/who": { function: "who", by: "member bot", slash: "who", as: "who", params: ["person?"], help: "says who asks" },
  "probe/people": { function: "key", by: "member", slash: "people", help: "is for people" },
  "probe/key": { function: "key", help: "gives a key" },
  "POST /probe/inner": { function: "inner", by: "member", help: "runs another" },
  "GET /probe/owner": { function: "key", by: "owner", help: "is for the owner" },
});
const guri = createGateway(dir);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64");
const open = [];
afterAll(() => {
  open.forEach(({ stop }) => stop?.());
  guri.close();
});

/** Somebody who logged in, with their stream open. */
async function enter(name) {
  const screen = await client(guri).login(name);
  open.push(screen);
  await screen.listen();
  await until(() => screen.of("ready").length);
  return screen;
}
const nobody = client(guri);
const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
const idOf = (path) => guri.channelId(path);

test("only the user of the computer can open the socket", () => expect(statSync(join(guri.dir, "guri.sock")).mode & 0o777).toBe(0o600));

test("each path of the core says who can reach it", () => {
  const core = Object.entries(guri.core).map(([path, { by = "code", slash, as }]) => [`${path} | ${by}`, slash && `/${slash}`, as].filter(Boolean).join(" "));
  expect(core).toEqual([
    "GET /paths | anyone bot /help help", "GET /health | anyone", "POST /sessions | anyone", "GET /sessions | guest", "DELETE /sessions/:id | guest", "PUT /sessions/current/password | guest", "GET /sessions/current/push | guest", "PUT /sessions/current/push | guest",
    "POST /invites/read | anyone", "DELETE /logins/:way | guest", "login/check | plugin", "login/link | plugin", "login/open | plugin", "login/grant | plugin", "person/access | plugin", "person/removed | code", "PUT /agents/:name/password | anyone", "POST /invites | admin",
    "PUT /agents/:name/role | admin", "PUT /owner | owner", "DELETE /agents/:name/password | admin", "GET /errors | owner bot", "DELETE /errors/:id | owner", "POST /errors | guest", "GET /events | guest", "PUT /screens/:screen | guest", "plugin/notice | plugin",
    "pass/keep | plugin", "view/refresh | plugin", "path/call | guest bot call", "GET /messages | guest bot read", "GET /preview | guest", "GET /search | guest",
    "POST /messages | guest bot", "PATCH /messages/:id | guest bot", "GET /messages/:id/log | guest bot", "DELETE /messages/:id | guest", "DELETE /channels/:channel/turn | guest bot", "POST /images | guest",
    "GET /images/:name | guest", "GET /stickers | guest bot", "POST /stickers | guest", "DELETE /stickers/:name | guest", "message/before | plugin", "message/offer | plugin bot", "PUT /messages/:id/offer | member", "PUT /channels/:channel/hearers/:plugin | guest", "GET /agents | guest", "POST /agents | admin bot agent",
    "PATCH /agents/:name | guest bot profile", "GET /agents/:name/log | member bot", "PUT /agents/:name/accounts/:model | member", "DELETE /agents/:name/accounts/:model | member", "secret/read | plugin", "secret/save | plugin",
    "bridge/receive | plugin", "later/list | plugin", "later/save | plugin", "later/stop | plugin", "later/change | plugin", "later/again | plugin",
    "own/read | plugin", "own/open | plugin", "own/keep | plugin", "own/put | plugin", "own/move | plugin", "own/drop | plugin", "own/delete | plugin", "own/mark | plugin", "own/verify | plugin", "attached/put | plugin", "attached/list | plugin", "attached/read | plugin", "attached/asked | plugin", "attached/own | plugin", "attached/drop | plugin", "model/offered | plugin", "chat/read | plugin",
    "chat/summary | plugin", "PUT /agents/:name/away | member bot", "agent/forget | member bot /clear clear", "agent/compact | member bot /compact compact", "agent/model | admin bot model", "agent/color | bot color",
    "GET /config | admin bot config", "PATCH /sidebars | guest", "PUT /sidebars | guest", "PUT /usual | guest", "PATCH /favorites | guest bot", "PATCH /plugins/:name/config | owner", "PUT /plugins/:name/keys/:key | owner", "DELETE /plugins/:name/keys/:key | owner", "GET /settings | guest /settings", "PATCH /config | admin", "PATCH /agents/:name/config | admin", "GET /name | anyone", "PUT /name | admin", "PUT /url | owner", "PUT /keys | guest", "PUT /colors | guest bot",
    "config/save | plugin", "PUT /plugins/:name | admin", "PUT /drafts/:name | owner", "DELETE /drafts/:name | owner", "POST /plugins/:name/back | owner", "DELETE /plugins/:name | owner", "POST /links | member", "POST /encryption | owner",
    "PUT /encryption | owner", "DELETE /encryption | owner", "POST /code | guest", "PUT /code | guest", "DELETE /links/:bridge | guest", "POST /reset | owner", "POST /restart | owner", "PUT /username | guest",
    "GET /guides | bot", "GET /guides/:name | bot", "GET /drafts/:name/files | bot", "PATCH /drafts/:name/files | bot", "POST /channels/:channel/questions | bot", "chat/done | bot", "chat/failed | bot",
    "chat/ask | bot", "chat/wait | bot", "POST /channels/:channel/answers | member", "POST /channels/:channel/progress | member", "POST /channels/:channel/archive | member bot", "program/run | plugin", "program/turn | plugin",
    "program/note | plugin",
    "agent/stops | plugin", "agent/closing | plugin", "agent/wake | code", "agent/machines | code", "agent/machines/refresh | plugin", "agent/heard | plugin", "agent/programs | plugin", "agent/nono | plugin",
    "agent/working | plugin", "agent/place | code", "GET /channels | guest bot", "GET /channels/:channel | guest",
    "PUT /channels/:channel/members/:name | member bot", "DELETE /channels/:channel/members/:name | guest bot", "POST /channels | member bot", "PATCH /channels/:channel | member bot", "GET /channels/:channel/log | member bot", "PUT /channels/:channel/subscription | guest bot", "GET /statuses | guest",
    "PUT /statuses/:name | admin bot", "DELETE /statuses/:name | admin", "session/quit | guest bot /quit quit", "bash/run | bot bash", "bash/env | code", "bucket/find | plugin", "model/ask | plugin", "model/read | code",
  ]);
});

/** Every route, with what it answers to somebody who did not log in, to ana, and to emilia, who is the owner. */
const ROUTES = {
  "GET /paths": [undefined, 200, 200, 200],
  "GET /health": [undefined, 200, 200, 200],
  "POST /sessions": [{ name: "ana", password: PASSWORD }, 200, 200, 200],
  "GET /sessions": [undefined, 401, 200, 200],
  "DELETE /sessions/999999": [undefined, 401, 404, 404],
  "PUT /sessions/current/password": [{ password: PASSWORD }, 401, 200, 200],
  "GET /sessions/current/push": [undefined, 401, 400, 400],
  "PUT /sessions/current/push": [{ ui: "wui" }, 401, 200, 200],
  "POST /invites/read": [{ code: "not-a-code" }, 403, 403, 403],
  "DELETE /logins/nothing": [undefined, 401, 404, 404],
  "PUT /agents/nobody/password": [{ password: "long enough", code: "not-a-code" }, 403, 403, 403],
  "POST /invites": [undefined, 401, 403, 200],
  "PUT /agents/nobody/role": [{ role: "guest" }, 401, 403, 404],
  "PUT /owner": [{ name: "nobody", password: PASSWORD }, 401, 403, 404],
  "DELETE /agents/nobody/password": [undefined, 401, 403, 404],
  "GET /errors": [undefined, 401, 403, 200],
  "DELETE /errors/999999": [undefined, 401, 403, 200],
  "POST /errors": [{ where: "a test", message: "Error: x" }, 401, 200, 200],
  "GET /events": [undefined, 401, 200, 200],
  "PUT /screens/999999": [{ channel: "terminal", message: 1 }, 401, 404, 404],
  "GET /messages": [undefined, 401, 200, 200],
  "GET /preview": [undefined, 401, 400, 400],
  "GET /search": [undefined, 401, 400, 400],
  "POST /messages": [{ channel: "terminal", text: "hello" }, 401, 200, 200],
  "PATCH /messages/999999": [{ text: "x" }, 401, 404, 404],
  "GET /messages/999999/log": [undefined, 401, 404, 404],
  "DELETE /messages/999999": [undefined, 401, 404, 404],
  "DELETE /channels/terminal/turn": [undefined, 401, 200, 200],
  "POST /images": [{ data: JPEG }, 401, 200, 200],
  "GET /images/0123456789abcdef.jpg": [undefined, 401, 404, 404],
  "GET /stickers": [undefined, 401, 200, 200],
  "POST /stickers": [{ message: 999999 }, 401, 404, 404],
  "DELETE /stickers/nothing": [undefined, 401, 404, 404],
  "PUT /messages/999999/offer": [{ accept: true }, 401, 404, 404],
  "PUT /channels/terminal/hearers/nothing": [{ on: true }, 401, 404, 404],
  "GET /agents": [undefined, 401, 200, 200],
  "POST /agents": [(name) => ({ name: `helper-of-${name}`, model: "sonnet" }), 401, 403, 200],
  "PATCH /agents/guri": [{ profile: "helps" }, 401, 403, 200],
  "GET /agents/guri/log": [undefined, 401, 200, 200],
  "PUT /agents/ana/accounts/mine": [{ secret: "token-x" }, 401, 200, 403],
  "DELETE /agents/ana/accounts/mine": [undefined, 401, 200, 403],
  "PUT /agents/ana/away": [{ bridge: "" }, 401, 200, 403],
  "GET /config": [undefined, 401, 403, 200],
  "PATCH /sidebars": [{ part: "nothing" }, 401, 404, 404],
  "PUT /sidebars": [{}, 401, 200, 200],
  "PUT /usual": [{}, 401, 200, 200],
  "PATCH /favorites": [{ favorite: "GET /nothing 1" }, 401, 400, 400],
  "PATCH /plugins/nothing/config": [{ field: "x" }, 401, 403, 404],
  "PUT /plugins/nothing/keys/x": [{ secret: "x" }, 401, 403, 404],
  "DELETE /plugins/nothing/keys/x": [undefined, 401, 403, 404],
  "GET /settings": [undefined, 401, 200, 200],
  "PATCH /config": [{ bash_seconds: 60 }, 401, 403, 200],
  "PATCH /agents/guri/config": [{ effort: "high" }, 401, 403, 200],
  "GET /name": [undefined, 200, 200, 200],
  "PUT /name": [{ name: "Office" }, 401, 403, 200],
  "PUT /url": [{}, 401, 403, 200],
  "PUT /keys": [{ name: "search" }, 401, 200, 200],
  "PUT /colors": [{ accent: "none" }, 401, 400, 400],
  "PUT /plugins/probe": [{ on: true }, 401, 403, 200],
  "PUT /drafts/nothing": [{ version: "x" }, 401, 403, 404],
  "DELETE /drafts/nothing": [undefined, 401, 403, 200], // a line of the chat can wait for one that is gone
  "POST /plugins/nothing/back": [{ version: "x" }, 401, 403, 404],
  "DELETE /plugins/nothing": [undefined, 401, 403, 404],
  "POST /links": [{ bridge: "nothing", channel: "terminal" }, 401, 404, 404],
  "POST /encryption": [{ password: PASSWORD }, 401, 403, 200],
  "PUT /encryption": [{ code: "0000" }, 401, 403, 400],
  "DELETE /encryption": [{ password: PASSWORD }, 401, 403, 409],
  "POST /code": [{ password: PASSWORD }, 401, 409, 409],
  "PUT /code": [{ code: "0000" }, 401, 409, 409],
  "DELETE /links/nothing": [undefined, 401, 200, 200],
  "POST /reset": [{ name: "nobody" }, 401, 403, 400],
  "POST /restart": [undefined, 401, 403, 409],
  "PUT /username": [{ name: "two words" }, 401, 400, 400],
  "GET /guides": [undefined, 401, 404, 404],
  "GET /guides/make-plugin": [undefined, 401, 404, 404],
  "GET /drafts/nothing/files": [undefined, 401, 404, 404],
  "PATCH /drafts/nothing/files": [{ files: {} }, 401, 404, 404],
  "POST /channels/terminal/questions": [{ text: "x" }, 401, 404, 404],
  "POST /channels/terminal/answers": [{ id: 1, answers: ["x"] }, 401, 400, 400],
  "POST /channels/terminal/progress": [{ is: "done" }, 401, 400, 400],
  "POST /channels/terminal/archive": [undefined, 401, 400, 400],
  "GET /channels": [undefined, 401, 200, 200],
  "GET /channels/terminal": [undefined, 401, 200, 200],
  "PUT /channels/terminal/members/ana": [undefined, 401, 200, 200],
  "DELETE /channels/terminal/members/nobody": [undefined, 401, 403, 404],
  "POST /channels": [(name) => ({ channel: `room-of-${name}` }), 401, 200, 200],
  "PATCH /channels/terminal": [{ goal: "a goal" }, 401, 200, 200],
  "GET /channels/terminal/log": [undefined, 401, 200, 200],
  "PUT /channels/terminal/subscription": [{ level: "all" }, 401, 200, 200],
  "GET /statuses": [undefined, 401, 200, 200],
  "PUT /statuses/doing": [{}, 401, 403, 200],
  "DELETE /statuses/doing": [undefined, 401, 403, 200],
  "GET /board": [undefined, 401, 200, 200],
  "GET /board/short": [undefined, 401, 200, 200],
  "PUT /board/filters": [{ needs: true }, 401, 200, 200],
  "GET /board/settings": [undefined, 401, 403, 200],
  "PATCH /board/settings": [{ summaries: "sonnet" }, 401, 403, 200],
  "GET /computers": [undefined, 401, 200, 200],
  "POST /computers/codes": [undefined, 401, 200, 200],
  "DELETE /computers/nothing": [undefined, 401, 404, 404],
  "POST /computers": [{ code: "not-a-code", name: "x" }, 403, 403, 403],
  "DELETE /computers": [{ token: "x" }, 401, 401, 401],
  "POST /computers/stream": [{ token: "x", open: "a", jobs: [], machines: [] }, 401, 401, 401],
  "POST /computers/results": [{ token: "x", events: [], machines: [] }, 401, 401, 401],
  "GET /files": [undefined, 401, 200, 200],
  "GET /files/tree": [undefined, 401, 200, 200],
  "POST /files/folders": [{}, 401, 400, 400],
  "PATCH /files/folders/0": [{ name: "x" }, 401, 404, 404],
  "DELETE /files/folders/0": [{ files: 0 }, 401, 404, 404],
  "POST /files/nothing/move": [{}, 401, 404, 404],
  "POST /files/nothing/open": [{}, 401, 404, 404],
  "GET /files/nothing/file": [undefined, 401, 404, 404],
  "DELETE /files/nothing": [undefined, 401, 404, 404],
  "GET /files/settings": [undefined, 401, 403, 200],
  "GET /github/apps/guri": [undefined, 401, 403, 200],
  "POST /github/apps/nobody": [undefined, 401, 403, 404],
  "DELETE /github/apps/guri": [undefined, 401, 403, 404],
  "PUT /github/apps/guri/people/ana": [{ on: true }, 401, 403, 404],
  "GET /github/connect/x": [undefined, 410, 410, 410],
  "GET /github/callback": [undefined, 410, 410, 410],
  "GET /github/installed": [undefined, 200, 200, 200],
  "GET /github": [undefined, 401, 404, 404],
  "PUT /github/repositories": [undefined, 401, 404, 404],
  "GET /google/setup": [undefined, 401, 403, 200],
  "GET /google/setup/gmail": [undefined, 401, 403, 200],
  "PUT /google/client": [{ id: "" }, 401, 403, 200],
  "GET /google/account": [undefined, 401, 200, 200],
  "PATCH /google/account": [{ place: "private" }, 401, 404, 404],
  "DELETE /google/account": [undefined, 401, 404, 404],
  "GET /mcp/servers": [undefined, 401, 200, 200],
  "POST /mcp/servers": [{ name: "probe", command: ["no-such-program-for-tests"] }, 401, 400, 400],
  "DELETE /mcp/servers/nothing": [undefined, 401, 404, 404],
  "GET /mcp/keys": [undefined, 401, 200, 200],
  "GET /mcp/servers/nothing/tools": [undefined, 401, 404, 404],
  "POST /mcp/servers/nothing/tools/echo": [undefined, 401, 404, 404],
  "GET /mcp/login/not-a-login": [undefined, 410, 410, 410],
  "GET /mcp/callback": [undefined, 410, 410, 410],
  "POST /mcp": [{ id: 1, method: "ping" }, 401, 200, 200],
  "GET /mcp": [undefined, 405, 405, 405],
  "GET /mcp/address": [undefined, 401, 200, 200],
  "GET /.well-known/oauth-protected-resource/mcp": [undefined, 200, 200, 200],
  "GET /.well-known/oauth-authorization-server": [undefined, 200, 200, 200],
  "GET /mcp/authorize": [undefined, 400, 400, 400],
  "POST /mcp/authorize": [{}, 400, 400, 400],
  "POST /mcp/token": [{}, 400, 400, 400],
  "GET /logins/google/setup": [undefined, 401, 403, 200],
  "GET /logins/google/setup/client": [undefined, 401, 403, 200],
  "PUT /logins/google/client": [{ id: "" }, 401, 403, 200],
  "GET /routines": [undefined, 401, 200, 200],
  "POST /routines": [undefined, 401, 200, 200],
  "PATCH /routines/999999": [{ paused: true }, 401, 404, 404],
  "POST /routines/999999/runs": [{}, 401, 404, 404],
  "DELETE /routines/999999": [undefined, 401, 404, 404],
  "GET /voice/files/nothing": [undefined, 401, 404, 404], // the name of a real one would download it
  "GET /voice/language": [undefined, 401, 200, 200],
  "PUT /voice/language": [{ language: "es" }, 401, 200, 200],
  "POST /voice/corrections": [{ channel: "terminal", text: " " }, 401, 200, 200], // without words no model is asked
  "POST /voice/words": [{ channel: "terminal", corrections: [] }, 401, 200, 200],
  "PUT /voice/words": [{ heard: "pul", written: "pull" }, 401, 200, 200],
  "DELETE /voice/words": [{ heard: "pul" }, 401, 200, 200],
  "GET /voice/settings": [undefined, 401, 200, 200],
  "GET /wiki": [undefined, 401, 200, 200],
  "GET /wiki/pages": [undefined, 401, 200, 200],
  "GET /wiki/search": [undefined, 401, 400, 400],
  "POST /wiki/pages": [{ name: "terminal" }, 401, 200, 200],
  "PATCH /wiki/pages": [{ channel: "wiki/terminal", text: "hello" }, 401, 200, 409],
  "DELETE /wiki/pages": [{ channel: "wiki/none" }, 401, 404, 404],
  "POST /wiki/pages/mark": [{ channel: "wiki/terminal", source: "none", id: "a1" }, 401, 409, 409],
  "POST /wiki/pages/verify": [{ channel: "wiki/terminal", from: "1.0" }, 401, 409, 409],
  "GET /wiki/settings": [undefined, 401, 403, 200],
  "PUT /wiki/settings": [{ days: 0 }, 401, 403, 200],
  "GET /wiki/mode": [undefined, 401, 200, 200],
  "PUT /wiki/mode": [{ mode: "live" }, 401, 200, 200],
  "GET /probe/who": [undefined, 401, 200, 200],
  "POST /probe/inner": [undefined, 401, 200, 200],
  "GET /probe/owner": [undefined, 401, 403, 200],
};

test("every route answers each one what they can do", async () => {
  const routeOf = (request) => guri.routes.find(([route]) => route.test(request))?.[1];
  expect(Object.keys(ROUTES).map(routeOf)).toEqual(guri.routes.map(([, path]) => path)); // a new route needs its line here
  guri.check = async () => "it closes nothing here";
  const got = {};
  for (const [request, [body, ...expected]] of Object.entries(ROUTES)) {
    got[request] = [];
    for (const [i, who] of [nobody, ana, emilia].entries()) {
      const response = await who.raw(request, typeof body === "function" ? body(["nobody", "ana", "emilia"][i]) : body);
      got[request].push(response.status);
      await response.body.cancel();
      if (response.status !== expected[i]) continue;
      expect(response.headers.get("content-type"), request).toStartWith(request === "GET /events" && i ? "text/event-stream" : expected[i] === 410 || request === "GET /github/installed" || request.endsWith(" /mcp/authorize") ? "text/html" : "application/json");
    }
  }
  expect(got).toEqual(Object.fromEntries(Object.entries(ROUTES).map(([request, [, ...expected]]) => [request, expected])));
  await settle(guri);
});

test("nothing answers without the password", async () => {
  expect((await nobody.ask("GET /paths")).paths.map(({ path }) => path)).toEqual(["GET /paths", "GET /health", "POST /sessions", "POST /invites/read", "PUT /agents/:name/password", "GET /name", "POST /computers", "DELETE /computers", "POST /computers/stream", "POST /computers/results", "GET /github/connect/:id", "GET /github/callback", "GET /github/installed", "GET /mcp/login/:id", "GET /mcp/callback", "GET /mcp", "GET /.well-known/oauth-protected-resource/mcp", "GET /.well-known/oauth-authorization-server", "GET /mcp/authorize", "POST /mcp/authorize", "POST /mcp/token"]);
  expect((await nobody.ask("GET /paths")).text).not.toContain("/agent");
  await expect(client(guri, "not-a-token").ask("GET /channels")).rejects.toMatchObject({ status: 401, message: "Log in again." });
  await expect(client(guri, guri.sql("SELECT token FROM sessions")[0].token).ask("GET /channels")).rejects.toMatchObject({ status: 401 }); // what the database has
  await expect(nobody.ask("POST /sessions", { name: "emilia", password: "no" })).rejects.toMatchObject({ status: 401, message: "Wrong username or password." });
  guri.sessions.waits.clear();
  const { token, person, ...more } = await nobody.ask("POST /sessions", { name: "emilia", password: PASSWORD });
  expect([person, more, token.length]).toEqual(["emilia", {}, 43]);
});

test("what a request needs is checked, and what it sends has to be an object in JSON", async () => {
  await expect(emilia.ask("POST /messages", { channel: "terminal" })).rejects.toMatchObject({ status: 400, message: '"text" is missing' });
  await expect(emilia.ask("POST /messages", { text: "hello" })).rejects.toMatchObject({ status: 400, message: '"channel" is missing' });
  await expect(nobody.ask("POST /sessions", { name: "emilia" })).rejects.toMatchObject({ status: 400, message: '"password" is missing' });
  await expect(emilia.ask("POST /messages", "{no")).rejects.toMatchObject({ status: 400, message: "the body has to be JSON" });
  await expect(emilia.ask("POST /messages", "[1]")).rejects.toMatchObject({ status: 400, message: "the body has to be an object" });
  await expect(emilia.ask("POST /images", { data: "A".repeat(17 * 1024 * 1024) })).rejects.toMatchObject({ status: 413 });
  await expect(emilia.ask("GET /no/route")).rejects.toMatchObject({ status: 404, message: "there is no GET /no/route" });
  await expect(emilia.ask("GET /channels/no-channel")).rejects.toMatchObject({ status: 404 });
  await expect(emilia.ask("POST /channels", { channel: "terminal" })).rejects.toMatchObject({ status: 409 });
  // What the route names wins over the body, and a path needs its % in the address.
  await emilia.ask("PATCH /channels/terminal", { channel: "guri/emilia", goal: "from the route" });
  expect((await emilia.ask("GET /channels")).map(({ path, goal }) => [path, goal])).toContainEqual(["terminal", "from the route"]);
  expect(await emilia.ask(`GET /channels/${encodeURIComponent("@guri")}`)).toEqual({ join: idOf("guri/emilia") });
  expect(await emilia.ask(`GET /channels/${encodeURIComponent("#terminal")}`)).toEqual({ join: idOf("terminal") });
});

test("a request reaches only the routes, and the ones of the owner only the owner", async () => {
  const { paths } = await emilia.ask("GET /paths?under=probe");
  expect(paths.map(({ path, by = "code" }) => `${path} | ${by}`)).toEqual(["GET /probe/who | member bot", "probe/people | member", "probe/key | code", "POST /probe/inner | member", "GET /probe/owner | owner"]);
  const input = { text: "token-x", command: "echo hi", model: "sonnet", messages: [], path: "bash/run" };
  for (const path of ["probe/key", "probe/people", "model/ask", "provider/claude/ask", "provider/mine/account", "bash/run", "path/call", "program/run", "agent/forget", "tui/ui/open"]) {
    for (const method of ["GET", "POST", "PUT"]) await expect(emilia.ask(`${method} /${path}`, method === "GET" ? undefined : input)).rejects.toMatchObject({ status: 404, message: `there is no ${method} /${path}` });
  }
  expect(provider.requests).toHaveLength(0);
  expect(await emilia.ask("POST /probe/inner")).toEqual({ text: "THE KEY" }); // the code of a plugin can
  await expect(ana.ask("GET /probe/owner")).rejects.toMatchObject({ status: 403, message: "only the owner can do that" });
  expect(JSON.stringify([await emilia.ask("GET /paths"), await emilia.ask("GET /agents"), await emilia.ask("GET /config")])).not.toMatch(new RegExp(`argon|bcrypt|\\$2b\\$|${emilia.token}`));
});

test("who asks is who logged in or who wrote, whatever the request says, and a bot only has its tools", async () => {
  const screen = await enter("ana");
  expect(JSON.parse((await ana.ask("GET /probe/who?person=emilia")).text)).toEqual({ person: "ana", input: { person: "emilia" } });
  expect((await ana.raw("GET /probe/who", undefined, { "x-person": "emilia", cookie: `token=${emilia.token}` })).status).toBe(200);
  provider.answers = [[["who", { person: "emilia" }], ["people", {}], ["key", {}]], "done"];
  await ana.ask("POST /messages", { channel: "terminal", text: "@guri who am I?", author: "emilia", person: "emilia" });
  await until(() => screen.of("message").some(({ content }) => content.text === "done"));
  expect(screen.of("message").find(({ content }) => content.text.includes("who am I")).author).toBe("ana");
  const results = JSON.parse(lastRead()).at(-1).content.map(({ content }) => content);
  expect(results).toEqual([JSON.stringify({ person: "ana", tool: "guri", input: { person: "emilia" } }), 'Error: "people" does not exist', 'Error: "key" does not exist']);
  expect(guri.usable({ tool: true, person: "emilia" }).map(({ as }) => as).join()).toBe("help,call,read,agent,profile,clear,compact,model,color,config,quit,bash,who");
});

test("a private conversation does not get to anybody else", async () => {
  const [mine, theirs] = [await enter("emilia"), await enter("ana")];
  provider.answers = ["PRIVATE ANSWER"];
  await emilia.ask("POST /messages", { channel: "guri/emilia", text: "PRIVATE QUESTION" });
  await until(() => JSON.stringify(mine.of("message")).includes("PRIVATE ANSWER"));
  const place = encodeURIComponent("guri/emilia");
  for (const request of [["POST /messages", { channel: "guri/emilia", text: "hello" }], [`PATCH /channels/${place}`, { goal: "x" }], [`GET /messages?channel=${place}`], [`GET /messages?channel=${idOf("guri/emilia")}`], [`GET /channels/${place}`], [`DELETE /channels/${place}/turn`], [`PUT /channels/${place}/members/ana`]]) {
    await expect(ana.ask(...request), request[0]).rejects.toMatchObject({ status: 403, message: "#guri/emilia is private" });
  }
  expect(await ana.ask("GET /messages?q=private")).toEqual([]);
  expect((await emilia.ask("GET /messages?q=private")).map(({ content }) => content.text)).toEqual(["PRIVATE QUESTION", "PRIVATE ANSWER"]);
  expect(JSON.stringify([theirs.events, await ana.ask("GET /messages"), await ana.ask("GET /channels"), await ana.ask("GET /agents")])).not.toMatch(/PRIVATE|guri\/emilia/);
});

test("a bot moves only the screens of who asked, and they know from where", async () => {
  const [here, there, other] = [await enter("emilia"), await enter("emilia"), await enter("ana")];
  provider.answers = [[["call", { path: "POST /channels", input: '{"channel":"terminal/trip","goal":"it is booked","move":true}' }]], "done"];
  await emilia.ask("POST /messages", { channel: "terminal", text: "@guri open one for the trip" });
  await until(() => here.of("move").length && there.of("move").length);
  expect([here.of("move"), there.of("move")]).toEqual(Array(2).fill([{ from: idOf("terminal"), to: idOf("terminal/trip") }]));
  await until(() => other.of("message").some(({ content }) => content.text === "done"));
  expect(other.of("move")).toEqual([]);
});

test("what one changes, the others see", async () => {
  const [, theirs] = [await enter("emilia"), await enter("ana")];
  await emilia.ask("PUT /statuses/doing", {});
  await emilia.ask("PATCH /channels/terminal", { status: "doing" });
  await until(() => theirs.of("channel").at(-1).status === "doing");
  await emilia.ask("DELETE /statuses/doing");
  await until(() => theirs.of("channel").at(-1).status === undefined);
  expect((await ana.ask("GET /statuses")).map(({ name }) => name)).toEqual(["working"]);
});

test("a channel inside the conversation with an agent is refused without a goal", async () => {
  await enter("emilia");
  await expect(emilia.ask("POST /channels", { channel: "@guri/trip" })).rejects.toThrow("needs a goal");
  await expect(emilia.ask(`PUT /channels/${encodeURIComponent("@guri/trip")}/members/emilia`)).rejects.toThrow("there is no channel");
  expect(guri.exists("guri/emilia/trip")).toBe(false);
});

test("a channel that changes its name does not leave anybody out", async () => {
  const id = guri.create("@guri/hello", "emilia", "emilia", "say hello");
  await settle(guri);
  const screen = await enter("emilia");
  await emilia.ask(`PATCH /channels/${id}`, { name: "testing" });
  await until(() => screen.of("channel").at(-1).name === "@guri/testing");
  await emilia.ask("POST /messages", { channel: id, text: "still here" });
  await until(() => screen.of("message").at(-1)?.content.text === "ok");
  expect((await emilia.ask(`GET /messages?channel=${idOf("guri/emilia")}`)).findLast(({ content }) => content.child).content.child).toBe(id);
  expect((await emilia.ask("GET /channels")).map(({ name }) => name)).not.toContain("@guri/hello");
  expect(screen.of("move")).toEqual([]);
});

test("the messages come by pages, and only the ones of the channels of who asks", async () => {
  const id = guri.create("pages", "emilia");
  for (let i = 1; i <= 6; i++) guri.dispatch({ channel: id, author: "emilia", content: { text: `page ${i}` } });
  const texts = async (query) => (await emilia.ask(`GET /messages?channel=pages${query}`)).map(({ content }) => content.text);
  const all = await emilia.ask("GET /messages?channel=pages");
  expect(all.map(({ content }) => content.text)).toEqual([1, 2, 3, 4, 5, 6].map((i) => `page ${i}`));
  expect(Object.keys(all[0]).sort()).toEqual(["at", "author", "channel", "content", "id", "person", "read"]);
  expect(await texts(`&after=${all[3].id}`)).toEqual(["page 5", "page 6"]);
  expect(await texts(`&before=${all[2].id}`)).toEqual(["page 1", "page 2"]);
  expect(await texts("&q=PAGE%203")).toEqual(["page 3"]);
  expect(await texts(`&after=${all[0].id}&before=${all[3].id}`)).toEqual(["page 2", "page 3"]);
  expect((await ana.ask("GET /messages?q=page")).length).toBe(0);
  await expect(ana.ask("GET /messages?channel=pages")).rejects.toMatchObject({ status: 403 });
});

test("a message says how large its images are, but not of what is not one", async () => {
  const jpeg = (...before) => Buffer.from([0xff, 0xd8, ...before, 0xff, 0xc0, 0, 11, 8, 0, 90, 1, 44, 1, 1, 0x11, 0]).toString("base64");
  const exif = (...of) => jpeg(0xff, 0xe1, 0, 8 + of.length, 0x45, 0x78, 0x69, 0x66, 0, 0, ...of); // what a camera writes
  const big = exif(0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0);
  const little = exif(0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, 8, 0, 0, 0);
  const sizes = [[jpeg(), [300, 90]], [big, [90, 300]], [little, [90, 300]], [exif(0x4d, 0x4d), [300, 90]]];
  const marks = await Promise.all(sizes.map(async ([data]) => (await emilia.ask("POST /images", { data })).text));
  const [mark, broken] = [marks.join(" "), (await emilia.ask("POST /images", { data: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 3, 2, 1]).toString("base64") })).text];
  await emilia.ask("POST /messages", { channel: "guri/emilia", text: `sizes ${mark} ${broken} [image 0123456789abcdef.jpg]` });
  await settle(guri);
  const [{ content }] = await emilia.ask("GET /messages?q=sizes");
  expect(content.images).toEqual(Object.fromEntries(sizes.map(([, size], i) => [marks[i].slice(7, -1), size])));
});

test("a JPEG that somebody made to be slow to measure is not", () => {
  const segment = Buffer.concat([Buffer.from([0xff, 0xe1, 0, 18]), Buffer.from("Exif\0\0"), Buffer.from([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0xff, 0xff])]);
  mkdirSync(guri.images, { recursive: true });
  writeFileSync(join(guri.images, "00000000000000aa.jpg"), Buffer.concat([Buffer.from([0xff, 0xd8]), ...Array(200_000).fill(segment)]));
  const start = performance.now();
  sizesIn("[image 00000000000000aa.jpg]", guri.images);
  expect(performance.now() - start).toBeLessThan(1500);
});

test("one that is not a JPEG is reduced in any computer, over white, also after one that cannot be read", async () => {
  const pixels = Buffer.alloc(1000 * (2000 * 4 + 1)); // transparent, but for a black half
  for (let y = 0; y < 1000; y++) for (let x = 0; x < 1000; x++) pixels[y * 8001 + 4 + x * 4] = 255;
  const data = Buffer.from(await imageOf(2000, 1000, pixels).png().bytes()).toString("base64");
  const [wrong, { text }] = await Promise.allSettled([emilia.ask("POST /images", { data: "AAAA" }), emilia.ask("POST /images", { data })]).then(([one, other]) => [one.reason, other.value]);
  expect(wrong.status).toBe(400);
  const made = await readPixels(new Bun.Image(readFileSync(join(guri.images, text.slice(7, -1)))));
  expect([made.width, made.height]).toEqual([1568, 784]);
  const colorAt = (x) => [...made.pixels.subarray(400 * 6273 + 1 + x * 4).subarray(0, 4)];
  expect([colorAt(100), colorAt(1400)]).toEqual([[0, 0, 0, 255], [255, 255, 255, 255]]);
});

test("an image is only for who can read a message that names it", async () => {
  const mark = (await emilia.ask("POST /images", { data: JPEG })).text;
  const name = mark.match(/^\[image ([0-9a-f]{16}\.jpg)\]$/)[1];
  expect(await emilia.status(`GET /images/${name}`)).toBe(404); // nobody said it yet
  await emilia.ask("POST /messages", { channel: "guri/emilia", text: `look ${mark}` });
  await settle(guri);
  const response = await emilia.raw(`GET /images/${name}`);
  expect([response.status, response.headers.get("content-type"), Buffer.from(await response.arrayBuffer()).toString("base64")]).toEqual([200, "image/jpeg", JPEG]);
  expect(await ana.status(`GET /images/${name}`)).toBe(404);
  expect(await nobody.status(`GET /images/${name}`)).toBe(401);
  for (const bad of ["..%2Fconfig.json", "..%2F..%2Fchat.db", "x.jpg"]) expect(await emilia.status(`GET /images/${bad}`)).toBe(404);
  await expect(emilia.ask("POST /images", { data: Buffer.from("not an image").toString("base64") })).rejects.toMatchObject({ status: 400 });
});

test("each one sees and closes their own sessions, and a closed one answers nothing", async () => {
  const [first, second, third] = [await enter("ana"), await client(guri).login("ana"), await client(guri).login("ana")];
  const mine = await first.ask("GET /sessions");
  expect(mine.filter(({ current }) => current)).toHaveLength(1);
  expect(Object.keys(mine[0]).sort()).toEqual(["created", "current", "device", "id", "used"]);
  const { id } = (await second.ask("GET /sessions")).find(({ current }) => current);
  await expect(emilia.ask(`DELETE /sessions/${id}`)).rejects.toMatchObject({ status: 404 }); // it is not hers
  expect(await second.status("GET /channels")).toBe(200);
  expect(await third.ask(`DELETE /sessions/${id}`)).toMatchObject({ closed: 1 });
  expect(await second.status("GET /channels")).toBe(401);

  expect((await third.ask("DELETE /sessions/others")).closed).toBeGreaterThan(0);
  await first.ended; // its stream was closed with it
  expect(await first.status("GET /channels")).toBe(401);
  expect((await third.ask("GET /sessions")).map(({ current }) => current)).toEqual([true]);
  expect(await emilia.status("GET /channels")).toBe(200);
  expect(await third.ask("DELETE /sessions/current")).toMatchObject({ closed: 1 });
  expect(await third.status("GET /sessions")).toBe(401);
  Object.assign(ana, await client(guri).login("ana"));
});

test("the owner invites, and each person chooses their password, changes it and can lose their access", async () => {
  const choose = (name, given, who = nobody) => who.ask(`PUT /agents/${name}/password`, given);
  await expect(ana.ask("POST /invites", { name: "bea" })).rejects.toMatchObject({ status: 403 });
  const { code, text, expires } = await emilia.ask("POST /invites", { name: "bea" });
  expect([text.includes(`${guri.url}/#invite=${code}`), expires > Date.now(), JSON.stringify(guri.sql("SELECT * FROM invites")).includes(code)]).toEqual([true, true, false]);
  await expect(choose("ana", { code, password: "the password of bea" })).rejects.toMatchObject({ status: 403 }); // it is for bea
  await expect(choose("bea", { code, password: "short" })).rejects.toMatchObject({ status: 400 });
  await choose("bea", { code, password: "the password of bea" });
  await expect(choose("bea", { code, password: "another password" })).rejects.toMatchObject({ status: 403 }); // it works once

  const open = (await emilia.ask("POST /invites")).code;
  await expect(choose("ana", { code: open, password: "the password of carl" })).rejects.toMatchObject({ status: 409 }); // never the place of somebody
  await choose("carl", { code: open, password: "the password of carl" });
  expect((await emilia.ask("GET /agents")).filter(({ access, model }) => access && !model).map(({ name }) => name).sort()).toEqual(["ana", "bea", "carl", "emilia"]);

  const [bea, other] = [await client(guri).login("bea", "the password of bea"), await client(guri).login("bea", "the password of bea")];
  expect(await bea.status("GET /channels")).toBe(200);
  await expect(choose("bea", { old: PASSWORD, password: "the password of ana" }, ana)).rejects.toMatchObject({ status: 403 });
  await expect(choose("bea", { old: "not this one", password: "a new password" }, bea)).rejects.toMatchObject({ status: 401 });
  guri.sessions.waits.clear();
  await choose("bea", { old: "the password of bea", password: "a new password" }, bea);
  expect([await bea.status("GET /channels"), await other.status("GET /channels")]).toEqual([200, 401]);
  await expect(client(guri).login("bea", "the password of bea")).rejects.toMatchObject({ status: 401 });
  guri.sessions.waits.clear();
  expect((await client(guri).login("bea", "a new password")).token).toHaveLength(43);

  await expect(ana.ask("DELETE /agents/bea/password")).rejects.toMatchObject({ status: 403 });
  await expect(emilia.ask("DELETE /agents/emilia/password")).rejects.toMatchObject({ status: 409 });
  await emilia.ask("DELETE /agents/bea/password");
  expect(await bea.status("GET /channels")).toBe(401);
  await expect(client(guri).login("bea", "a new password")).rejects.toMatchObject({ status: 401 });
  const list = await emilia.ask("GET /paths");
  expect(list.text).not.toMatch(/\/(invite|password|remove|logout)\b/);
  expect(list.paths.filter(({ direct }) => direct)).toEqual([]);
});
