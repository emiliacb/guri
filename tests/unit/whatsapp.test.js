/** The plugin whatsapp, against the Graph API of tests/whatsapp.js and with webhooks signed here. It never reaches Meta. */
import { afterEach, beforeEach, expect, test, setSystemTime } from "bun:test";
import { Database } from "bun:sqlite";
import { join } from "node:path";
import { Fatal } from "../../src/guri.js";
import { tryOut } from "../../src/gateway.js";
import { close, codeFor, createData, createGuri, lastRead, provider, settle, until } from "../setup.js";
import { discOf } from "../stickers.js";
import { PHONE, SECRET, TOKEN, VERIFY, deliver, deliverMessages, eventOf, messageFrom, openGraph } from "../whatsapp.js";

const ME = "US.13491208655302741918";

let graph;
const guris = [];
beforeEach(() => { graph = openGraph(); });
afterEach(async () => {
  for (const guri of guris.splice(0)) {
    await guri.stop();
    close(guri);
  }
  graph.close();
});

async function freePort() {
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const { port } = server; // it has none once it stops
  await server.stop(true);
  return port;
}

/** With the plugin on. */
function createOn(dir = createData(), port = 0) {
  const guri = createGuri(dir);
  guri.notices = [];
  guri.onNotice = (_, text) => guri.notices.push(text);
  guri.saveConfig(guri.config = { ...guri.config, plugins: { whatsapp: { phone_id: PHONE, url: graph.url, port } } });
  Object.assign(guri.keys, { "whatsapp-access-token": TOKEN, "whatsapp-app-secret": SECRET, "whatsapp-verify-token": VERIFY });
  guri.readPaths();
  guris.push(guri);
  return guri;
}

/** With the server listening in `guri.webhook`. */
async function openOn(dir) {
  const port = await freePort();
  const guri = createOn(dir, port);
  guri.webhook = `http://127.0.0.1:${port}/whatsapp`;
  guri.bridges.open();
  await until(() => fetch(guri.webhook, { method: "PUT" }).catch(() => undefined));
  return guri;
}

/** Until nothing is left to give to guri, and the bots answered. */
async function arrive(guri, ...messages) {
  const { status } = await deliverMessages(guri.webhook, ...messages);
  await until(() => left(guri) === 0);
  await settle(guri);
  return status;
}

function left(guri) {
  const db = new Database(join(guri.dir, "whatsapp.db"));
  try { return db.query("SELECT count(*) AS n FROM messages WHERE event IS NOT NULL").get().n; } finally { db.close(); }
}

async function linked(dir) {
  const guri = await openOn(dir);
  await arrive(guri, messageFrom(ME, await codeFor(guri, "whatsapp")));
  expect(texts()).toEqual([expect.stringContaining("Here you are emilia now")]);
  graph.sent.length = 0;
  graph.requests.length = 0;
  return guri;
}

const said = (guri) => guri.find("a.model IS NULL").map(({ content }) => content.text);

const send = (guri, text, id) => guri.call("bridge/whatsapp/send", { to: { person: ME }, text, id });
const texts = () => graph.sent.map(({ text }) => text);

test("without its setting the plugin does nothing", () => {
  const guri = createGuri();
  guris.push(guri);
  expect([...guri.paths.values()].filter(({ plugin }) => plugin === "whatsapp").map(({ path }) => path)).toEqual(["whatsapp/reset"]);
});

test("a long answer goes in several messages, and nothing is lost or sent twice", async () => {
  const guri = createOn();
  await send(guri, "hello");
  expect(graph.sent).toEqual([{ to: ME, text: "hello" }]);

  const text = `${"a".repeat(3_000)}\n${"b".repeat(3_000)} ${"😀".repeat(3_000)}`;
  let left = 2;
  graph.fail = () => left-- === 1 ? { status: 500, code: 131016, message: "not now" } : undefined;
  await expect(send(guri, text, "5")).rejects.toThrow("WhatsApp: not now (131016)");
  await send(guri, text, "5");
  expect(texts().slice(1).join("")).toBe(text.replace(/\s/g, ""));
  expect(texts().slice(1, 3)).toEqual(["a".repeat(3_000), "b".repeat(3_000)]);
  expect(texts().every((part) => part.isWellFormed())).toBe(true);
});

test("an answer that can arrive later is kept, one that never can is not, and the token is in no error", async () => {
  const guri = createOn();
  const fail = (code) => {
    graph.fail = () => ({ code, message: `not with ${TOKEN}` });
    return send(guri, "hello").catch((error) => error);
  };
  const [passing, lost] = [await fail(190), await fail(131026)];
  expect([passing instanceof Fatal, lost instanceof Fatal]).toEqual([false, true]);
  expect([passing.message, lost.message]).toEqual(["WhatsApp: not with [token] (190)", "WhatsApp: not with [token] (131026)"]);
  guri.keys["whatsapp-access-token"] = "";
  await expect(send(guri, "hello")).rejects.toThrow("access token is missing");
  graph.close();
  guri.keys["whatsapp-access-token"] = TOKEN;
  await expect(send(guri, "hello")).rejects.toThrow("WhatsApp does not answer");
});

test("only Meta can set the webhook, and nothing else is there", async () => {
  const guri = await openOn();
  const subscribe = (token) => fetch(`${guri.webhook}?hub.mode=subscribe&hub.challenge=1158201444&hub.verify_token=${token}`);
  const known = await subscribe(VERIFY);
  expect([known.status, await known.text()]).toEqual([200, "1158201444"]);
  for (const token of ["other", ""]) expect((await subscribe(token)).status).toBe(403);
  for (const path of ["", "/other", "/whatsapp/more"]) expect((await fetch(new URL(guri.webhook).origin + path)).status).toBe(404);
  guri.keys["whatsapp-verify-token"] = "";
  const { error } = console;
  console.error = () => {};
  const missing = await subscribe("");
  console.error = error;
  expect([missing.status, await missing.text()]).toEqual([500, ""]);
});

test("nothing is read without the signature of Meta over the same bytes", async () => {
  const guri = await linked();
  const event = eventOf({ messages: [messageFrom(ME, "/help")] });
  for (const how of [{ signature: "" }, { signature: "sha256=" }, { signature: `sha256=${"0".repeat(64)}` }, { secret: "other" }, { secret: "" }]) {
    expect((await deliver(guri.webhook, event, how)).status).toBe(403);
    expect((await deliver(guri.webhook, "{ not json", how)).status).toBe(403);
  }
  expect((await fetch(guri.webhook, { method: "POST", body: "{}" })).status).toBe(403);
  expect((await deliver(guri.webhook, "x".repeat(4_100_000))).status).toBe(413);
  expect(left(guri)).toBe(0);
  expect(graph.requests).toEqual([]);
});

test("without the secret of the app, or the id of the number, there is no server", async () => {
  const guri = createOn(createData(), await freePort());
  guri.keys["whatsapp-app-secret"] = "";
  guri.bridges.open();
  await until(() => guri.notices.length);
  expect(guri.notices[0]).toContain("off until the gateway opens again: the WhatsApp app secret is missing");
  guri.saveConfig(guri.config = { ...guri.config, plugins: { whatsapp: {} } });
  guri.readPaths();
  guri.keys["whatsapp-app-secret"] = SECRET;
  await expect(guri.call("bridge/whatsapp/open", {}, { signal: new AbortController().signal })).rejects.toThrow("the phone number ID");
});

test("a person links their WhatsApp and talks with a bot", async () => {
  const guri = await linked();
  provider.answers = ["hi emilia"];
  expect(await arrive(guri, messageFrom(ME, "hello"))).toBe(200);
  expect(guri.find("m.content ->> '$.text' = 'hello'")).toMatchObject([{ author: "emilia", path: "guri/emilia" }]);
  expect(graph.sent).toEqual([{ to: ME, text: "hi emilia" }]);
  expect(guri.notices.at(-1)).toContain("Emilia in whatsapp is emilia now");
});

test("a stranger, a group and another number get nothing", async () => {
  const guri = await linked();
  await arrive(guri, messageFrom("US.999", "/help"), messageFrom("US.999", "", { type: "image", image: { id: "1" } }), messageFrom(ME, "@guri hello", { group_id: "G1" }));
  await arrive(guri, messageFrom("US.999", "hello", { from: "15550002222" }), messageFrom(undefined, "hello", { from: ME }));
  await deliver(guri.webhook, eventOf({ messages: [messageFrom(ME, "hello")] }, "3000"));
  await settle(guri);
  expect(said(guri)).toEqual([]);
  expect(graph.requests).toEqual([]);
});

test("what others wrote is not taken as of who sends it, and news are not messages", async () => {
  const guri = await linked();
  const news = { statuses: [{ id: "wamid.out1", status: "delivered", recipient_user_id: ME }] };
  expect((await deliver(guri.webhook, eventOf(news))).status).toBe(200);
  await arrive(guri, messageFrom(ME, "", { type: "reaction", reaction: { emoji: "👍" } }), messageFrom(ME, "", { type: "system", system: { type: "user_changed_user_id" } }));
  expect(graph.sent).toEqual([]);
  await arrive(guri, messageFrom(ME, "/help", { context: { forwarded: true } }), messageFrom(ME, "/help", { context: { frequently_forwarded: true } }), messageFrom(ME, "", { type: "audio", audio: { id: "1" } }));
  expect(texts()).toEqual([expect.stringContaining("what you forward"), expect.stringContaining("what you forward"), "I can only read text, photos and stickers."]);
  expect(said(guri)).toEqual([]);
});

test("a message that Meta sends again is read once, also after the gateway opens again", async () => {
  const guri = await linked();
  const message = messageFrom(ME, "hello");
  await arrive(guri, message, message);
  await arrive(guri, message);
  await arrive(guri, messageFrom(ME, "old", { timestamp: String(Math.floor(Date.now() / 1_000) - 9 * 86_400) }));
  await guri.stop();
  close(guris.pop());
  const again = await openOn(guri.dir);
  await arrive(again, message);
  expect(said(again)).toEqual(["hello"]);
  expect(texts()).toEqual(["ok"]);
});

test("what guri could not take, when who wrote it cannot be told either, is not lost", async () => {
  const guri = await linked();
  const { receive } = guri.bridges;
  guri.bridges.receive = () => { throw new Error("the disk is full"); };
  graph.fail = () => ({ status: 500, code: 131016, message: "not now" });
  expect((await deliverMessages(guri.webhook, messageFrom(ME, "one"), messageFrom(ME, "two"))).status).toBe(200);
  await until(() => guri.notices.some((text) => text.includes("the disk is full")));
  await guri.stop();
  close(guris.pop());
  guri.bridges.receive = receive;
  graph.fail = () => undefined;

  const again = await openOn(guri.dir);
  await until(() => said(again).length === 2);
  await settle(again);
  expect(said(again)).toEqual(["one", "two"]);
});

test("checking the code opens no server and asks nothing to WhatsApp", async () => {
  const guri = createOn(createData(), await freePort());
  await tryOut(guri.dir);
  await expect(fetch(`http://127.0.0.1:${guri.config.plugins.whatsapp.port}/whatsapp`)).rejects.toThrow();
  expect(graph.requests).toEqual([]);
});

test("a photo arrives with what they wrote below, and the token only goes to Meta", async () => {
  const guri = await linked();
  const photo = (id, caption) => messageFrom(ME, "", { type: "image", image: { id, mime_type: "image/png", caption } });
  graph.media.set("77", Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
  await arrive(guri, photo("77", "look"));
  expect(lastRead()).toContain('"media_type":"image/jpeg"');
  expect(said(guri)[0]).toMatch(/^look\n\[image .+\]$/);

  const { url } = graph;
  graph.url = "http://127.0.0.1:1/v27.0";
  await arrive(guri, photo("77"));
  graph.url = url;
  graph.media.set("78", { length: 20_000_000 });
  await arrive(guri, photo("78"), photo("79"));
  expect(texts().slice(1)).toEqual(["the token is only for Meta", "it is bigger than 10 MB", "WhatsApp: failed (100)"].map((text) => expect.stringContaining(text)));
  expect(said(guri)).toHaveLength(1);
});

test("a sticker arrives as one, and the one of a bot goes as one, or as its name if WhatsApp does not take it", async () => {
  const guri = await linked();
  guri.stickers.add("emilia", "moon", await guri.stickers.keep(discOf(40, 80).toString("base64")));
  graph.media.set("7", discOf(90, 90, [20, 120, 200]));
  provider.answers.push(":moon:", ":moon:");
  await arrive(guri, messageFrom(ME, "", { type: "sticker", text: undefined, sticker: { id: "7", mime_type: "image/webp", animated: false } }));
  expect(guri.find("a.name = 'emilia' AND m.content ->> '$.text' = ':sticker:'")[0].content.sticker).toMatch(/\.webp$/);
  expect(lastRead()).toContain('"media_type":"image/webp"');
  expect(graph.sent).toEqual([{ to: ME, sticker: "501" }]);
  expect(await new Bun.Image(graph.media.get("501")).metadata()).toEqual({ width: 512, height: 512, format: "webp" });

  graph.fail = ({ path }) => path.endsWith("/media") ? { code: 100 } : undefined;
  await arrive(guri, messageFrom(ME, "another"));
  expect(texts().at(-1)).toBe(":moon:");
});

test("a message is marked as read, with the sign of typing, only when a bot is on it", async () => {
  const guri = await linked();
  const signs = () => graph.requests.filter(({ body }) => body?.status === "read").map(({ body }) => body);
  await arrive(guri, messageFrom("US.999", "hello"));
  expect(signs()).toEqual([]);
  const message = messageFrom(ME, "hello");
  provider.answers = [new Promise((done) => setTimeout(done, 100, "done"))];
  await arrive(guri, message);
  expect(signs()).toEqual([{ messaging_product: "whatsapp", status: "read", message_id: message.id, typing_indicator: { type: "text" } }]);
  expect(texts()).toEqual(["done"]);
});

/** Leaves two answers that WhatsApp did not take in time: guri knew it of the first one, and not of the second. */
async function linkedWithLate() {
  const guri = await linked();
  const { now } = Date;
  Date.now = () => now() + 25 * 3_600_000;
  await send(guri, "late", "8");
  Date.now = now;
  graph.fail = ({ body }) => body?.type === "text" ? { code: 131047 } : undefined;
  await send(guri, "later", "9");
  graph.fail = () => undefined;
  expect(texts()).toEqual([]);
  return guri;
}

test("an answer that is ready after 24 hours goes with the next one", async () => {
  const guri = await linkedWithLate();
  await arrive(guri, messageFrom("US.999", "hello"));
  expect(texts()).toEqual([]);
  for (let i = 0; i < 2; i++) await arrive(guri, messageFrom(ME, "hello"));
  expect(texts()).toEqual(["late", "later", "ok", "ok"]);
});

test("a late answer that can never arrive does not stop the next one", async () => {
  const guri = await linkedWithLate();
  const { error } = console;
  console.error = () => {};
  graph.fail = ({ body }) => body?.text?.body === "late" ? { code: 131026 } : undefined;
  await arrive(guri, messageFrom(ME, "hello"));
  console.error = error;
  expect(texts()).toEqual(["later", "ok"]);
});

test("a late answer does not reach somebody who is not linked anymore", async () => {
  const guri = await linkedWithLate();
  await guri.call("DELETE /links/:bridge", { bridge: "whatsapp" }, { person: "emilia" });
  await arrive(guri, messageFrom(ME, "hello"));
  expect(graph.sent).toEqual([]);
});

test("it takes what no screen has seen to who asked for it, only while Meta lets it", async () => {
  const guri = await linked();
  guri.attention.away.open();
  guri.call("PUT /agents/:name/away", { bridge: "whatsapp" }, { person: "emilia" });
  const later = async (ms) => {
    guri.send("@emilia look", { channel: "terminal", author: "ana" });
    setSystemTime(new Date(Date.now() + ms));
    guri.attention.away.attend();
    await settle(guri);
    setSystemTime();
  };
  await later(11_000);
  expect(graph.sent).toEqual([{ to: ME, text: "ana named you in #terminal" }]);
  await later(23 * 3_600_000 + 60_000);
  const db = new Database(join(guri.dir, "whatsapp.db"));
  expect([graph.sent.length, db.query("SELECT * FROM held").all()]).toEqual([1, []]);
  db.close();
});
