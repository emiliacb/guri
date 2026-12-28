/** The API of guri as the commands of a turn reach it from their machine, of the false boat of tests/boat.js. */
import { afterEach, expect, test } from "bun:test";
import { request } from "../../src/agent-api.js";
import { at, openBoat, turnOn } from "../boat.js";
import { close, provider, say } from "../setup.js";

let boat;
afterEach(() => boat.close());

function open() {
  boat = openBoat();
  return turnOn(boat);
}

/** What a bot reads after some commands. */
async function bash(guri, commands, channel) {
  provider.answers = [commands.map((command) => ["bash", { command }]), "done"];
  await say(guri, "@guri run it", channel);
  return provider.requests.at(-1).messages.at(-1).content.map(({ content }) => content);
}

const AUTH = '-H "Authorization: Bearer $GURI_TOKEN"';
const curl = (method, path, body, auth = AUTH) => `curl -s -w ' %{http_code}' -X ${method} ${auth} ${body ? `-d '${JSON.stringify(body)}' ` : ""}"$GURI_URL${path}"`;

test("a command asks the API with each method, as the bot of the turn and for its person, whatever the request says", async () => {
  const guri = open();
  const asked = [];
  const path = guri.paths.get("GET /channels");
  const { run } = path;
  path.run = (input, who) => {
    asked.push(who);
    return run(input, who);
  };
  const [channels, put, patch, messages, removed, list] = await bash(guri, [
    curl("GET", "/channels?person=ana&bot=helper", undefined, `${AUTH} -H "person: ana"`),
    curl("PUT", "/statuses/doing", {}),
    curl("PATCH", "/agents/guri", { profile: "I help" }),
    curl("GET", "/messages?q=run"),
    curl("DELETE", "/channels/nowhere/turn"),
    curl("GET", "/paths"),
  ]);
  expect(channels).toMatch(/"statuses".*"channels".* 200$/s);
  expect(asked).toMatchObject([{ bot: "guri", person: "emilia", tool: true }]);
  expect(put).toMatch(/doing.* 200$/s);
  expect(guri.agent("guri").profile).toBe("I help");
  expect([patch.endsWith(" 200"), messages.endsWith(" 200")]).toEqual([true, true]);
  expect(removed).toMatch(/ 4\d\d$/);
  expect(removed).not.toContain("there is no DELETE");
  expect(list).toContain("POST /chat/done");
  expect(list).not.toContain("GET /agents (");
  expect(list).toContain("GET /messages {channel?, q?}");
  expect(provider.requests[0].tools.map(({ name }) => name)).toEqual(["bash"]);
  expect(provider.requests[0].system).toContain("$GURI_URL/paths");
  close(guri);
}, 30_000);

test("in the turn of a person the API reaches nothing that they cannot", async () => {
  const guri = open();
  await say(guri, "PRIVATE", "guri/emilia");
  provider.answers = [[
    curl("GET", "/messages?q=PRIVATE"),
    curl("GET", "/messages?channel=guri/emilia"),
    curl("GET", "/channels/guri%2Femilia/log"),
    curl("GET", "/channels"),
    curl("POST", "/invites", { name: "eve" }),
    curl("POST", "/messages", { channel: "guri/emilia", text: "from ana" }),
  ].map((command) => ["bash", { command }]), "done"];
  await say(guri, "@guri run it", "terminal", "ana");
  const got = provider.requests.at(-1).messages.at(-1).content.map(({ content }) => content);
  expect(got.join()).not.toContain("PRIVATE");
  expect(got.join()).not.toContain('"guri/emilia"');
  expect([1, 2, 4, 5].map((i) => got[i].slice(-3))).not.toContain("200");
  expect(guri.find("m.content ->> '$.text' = 'from ana'")).toEqual([]);
  close(guri);
}, 30_000);

test("what a bot cannot use is not there, and without the token of this turn nothing is", async () => {
  const guri = open();
  const refused = ["GET /agents", "GET /events", "PUT /keys", "POST /bash/run", "POST /path/call", "POST /model/ask", "POST /invites"];
  const got = await bash(guri, [
    ...refused.map((one) => curl(...one.split(" "))),
    curl("GET", "/channels", undefined, ""),
    curl("GET", "/channels", undefined, '-H "Authorization: Bearer guess"'),
    'echo "$GURI_URL $GURI_TOKEN" > keep; echo "$GURI_TOKEN"',
  ]);
  expect(got.slice(0, refused.length).map((text) => text.slice(-3))).toEqual(refused.map(() => "404"));
  expect(got.slice(-3, -1).map((text) => text.slice(-3))).toEqual(["401", "401"]);
  expect(got.at(-1)).toBe("[a secret]");

  const [old, gone] = await bash(guri, [
    `read url token < keep; ${curl("GET", "/channels", undefined, '-H "Authorization: Bearer $token"')}`,
    `read url token < keep; curl -s -w '%{http_code}' -H "Authorization: Bearer $token" "$url/channels" || true`,
  ]);
  expect(old.slice(-3)).toBe("401");
  expect(gone).toContain("000");
  close(guri);
}, 30_000);

test("a turn has a limit of requests, and the gateway refuses a body that is too long", async () => {
  const guri = open();
  const [codes] = await bash(guri, [`seq 510 | xargs -P 20 -I{} curl -s -o /dev/null -w '%{http_code}\\n' ${AUTH} "$GURI_URL/nowhere" | sort | uniq -c`]);
  expect(codes).toMatch(/500 404\s+10 429/);
  const big = await request(guri, { method: "PUT", path: "/statuses/big", body: "x".repeat(1_000_001) }, at(guri));
  expect(big.status).toBe(413);
  close(guri);
}, 120_000);

test("what a request leaves for the end of the answer applies", async () => {
  const guri = open();
  await bash(guri, [curl("POST", "/agent/forget")], "guri/emilia");
  expect(guri.find("m.content ->> '$.after' IS NOT NULL").map(({ content }) => content.after)).toEqual([{ start: "" }]);
  await say(guri, "what now", "guri/emilia");
  expect(JSON.stringify(provider.requests.at(-1).messages)).not.toContain("run it");
  close(guri);
}, 30_000);
