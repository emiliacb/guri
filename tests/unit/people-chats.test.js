/** The chats between two people, where one of them is in charge. */
import { afterEach, expect, test } from "bun:test";
import { seenBy } from "../../src/rows.js";
import { chatWith, close, createGuri, provider, settle } from "../setup.js";

const PATH = "ana/emilia/contract";
const call = (path, input) => ["call", { path, input: JSON.stringify(input) }];
let guri;
afterEach(() => close(guri));

/** With helper, another bot, in #terminal. */
function create() {
  guri = createGuri();
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.saveConfig(guri.config = { ...guri.config, defaults: { ...guri.config.defaults, bots: ["guri", "helper"] } });
}
const start = (more) => guri.chats.start(PATH, "emilia", "the contract is sent", { text: "send the contract", from: guri.channelId("terminal"), to: "ana", ...more });
const progress = (person = "emilia") => seenBy(guri, person).rows.channel.find(({ path }) => path === PATH)?.progress;
const textsIn = (path) => guri.find("c.path = ? AND m.content ->> '$.text' IS NOT NULL", path).map(({ content }) => content.text);
async function says(bot, ...tools) {
  provider.at.terminal = [tools, "ok"];
  guri.send(`@${bot} go`, { channel: "terminal", author: "emilia" });
  await settle(guri);
}

test("the person who was asked is in charge, and no bot starts", async () => {
  create();
  const id = start();
  await settle(guri);
  expect(guri.chats.has(id)).toBe(true);
  expect([progress().agent, progress("ana").agent, progress().by]).toEqual(["ana", "ana", "emilia"]);
  expect(provider.requests).toEqual([]);
});

test("no bot reads or writes in a chat of two people, and the one that offered it only writes", async () => {
  create();
  const id = start({ offered: "helper" });
  guri.send("the price is SECRET", { channel: id, author: "ana" });
  const tries = [call("POST /messages", { channel: id, text: "from a bot" }), ["read", { channel: PATH }], ["read", { q: "secret" }], call("GET /channels", {}), call("GET /config", {}), call("GET /channels/:channel/log", { channel: id }), call("PATCH /channels/:channel", { channel: id, status: "done" }), chatWith({ agent: "guri", name: "after", goal: "g", text: "t", waits: [id] })];

  await says("guri", ...tries);
  expect(textsIn(PATH)).toEqual(["send the contract", "the price is SECRET"]);
  expect(guri.exists("guri/emilia/after")).toBe(false);
  await says("helper", ...tries.slice(0, -1));
  expect(textsIn(PATH)).toEqual(["send the contract", "the price is SECRET", "from a bot"]);
  expect(JSON.stringify(provider.requests)).not.toContain("SECRET");
  expect(progress().state).not.toBe("done");
});
