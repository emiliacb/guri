/** The plugin whatsapp, against the Graph API of tests/whatsapp.js and with webhooks signed here. It never reaches Meta. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { Fatal } from "../../src/guri.js";
import { close, createData, createGuri } from "../setup.js";
import { PHONE, TOKEN, openGraph } from "../whatsapp.js";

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

/** With the plugin on. */
function createOn(dir = createData()) {
  const guri = createGuri(dir);
  guri.notices = [];
  guri.onNotice = (_, text) => guri.notices.push(text);
  guri.saveConfig(guri.config = { ...guri.config, whatsapp: { phone_id: PHONE, url: graph.url } });
  guri.keys["whatsapp-access-token"] = TOKEN;
  guri.readPaths();
  guris.push(guri);
  return guri;
}

const send = (guri, text, id) => guri.call("bridge/whatsapp/send", { to: { person: ME }, text, id });
const texts = () => graph.sent.map(({ text }) => text);

test("without its setting the plugin does nothing", () => {
  const guri = createGuri();
  guris.push(guri);
  expect([...guri.paths.values()].filter(({ plugin }) => plugin === "whatsapp")).toEqual([]);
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
