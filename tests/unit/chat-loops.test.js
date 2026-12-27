/** Agents that send messages to each other, or open chats, without end. */
import { expect, test } from "bun:test";
import { chatWith, close, createGuri, provider, settle } from "../setup.js";

const send = (channel, text) => ["call", { path: "POST /messages", input: JSON.stringify({ channel, text }) }];
const write = (guri, text, channel = "terminal", author = "emilia") => guri.send(text, { channel, author });
/** A model that does the same in every turn, without end. */
const always = (...tools) => { let i = 0; return { shift: () => i++ % 2 ? "ok" : tools }; };
/** With helper, another bot, in #terminal. */
function create() {
  const guri = createGuri();
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.saveConfig(guri.config = { ...guri.config, defaults: { ...guri.config.defaults, bots: ["guri", "helper"] } });
  return guri;
}
/** Writes to guri, which opens chats and ends its turn. */
async function open(guri, chats, { channel = "terminal" } = {}) {
  provider.at[channel] = [chats.map((chat) => chatWith({ agent: "helper", text: `do ${chat.name}`, goal: `${chat.name} is there`, ...chat })), "I asked for it", ...(provider.at[channel] ?? [])];
  write(guri, "@guri do it", channel);
  await settle(guri);
}

test("agents that send messages to each other, or open chats, without end stop, and a person lets them go on", async () => {
  const guri = create();
  const more = { goal: "more", text: "more", name: "more" };
  for (const [agent, channel] of [["helper", "terminal"], ["helper", "guri/emilia"], ["guri", "guri/emilia"]]) {
    const inside = `${agent}/emilia/${channel.split("/")[0]}`;
    provider.at = { [inside]: always(send(channel, "again")) };
    await open(guri, [{ name: channel.split("/")[0], agent }], { channel });
    await settle(guri);
    provider.at[channel] = always(send(inside, "again"));
    const count = () => guri.find("m.content ->> '$.from' IS NOT NULL AND c.path IN (?, ?)", inside, channel).length;
    for (const _ of [1, 2]) {
      const before = count();
      write(guri, "@guri go on", channel);
      await settle(guri);
      expect(count() - before).toBe(20);
      expect(JSON.stringify(provider.requests.slice(-2).map(({ messages }) => messages))).toContain("20 turns of agents led to this one. Ask the person"); // both bots work at once
    }
  }
  close(guri);
});

test("five chats that send to the same agent without end stop too", async () => {
  const guri = create();
  const five = [1, 2, 3, 4, 5].map((i) => `bot${i}`);
  for (const name of five) guri.saveAgent({ name, model: "sonnet", password: null });
  provider.at = Object.fromEntries(five.map((name) => [`${name}/emilia/all`, always(send("guri/emilia", "again"))]));
  await open(guri, five.map((agent) => ({ name: "all", agent })), { channel: "guri/emilia" });
  provider.requests = [];
  provider.at["guri/emilia"] = always(...five.map((name) => send(`${name}/emilia/all`, "again")));
  write(guri, "go on", "guri/emilia");
  await settle(guri);
  expect(provider.requests.length).toBeLessThan(500); // without reading together what they send there would be no end to see
  close(guri);
});

test("chats that open chats without end stop too", async () => {
  const guri = create();
  const more = { goal: "more", text: "more", name: "more" };
  provider.at = { terminal: [[chatWith({ ...more, agent: "helper" })], "ok"] };
  for (let i = 1; i <= 30; i++) provider.at[`helper/emilia/more${i > 1 ? ` ${i}` : ""}`] = always(chatWith({ ...more, agent: "helper" }));
  write(guri, "@guri begin");
  await settle(guri);
  expect(guri.channels().filter((path) => path.startsWith("helper/emilia/more"))).toHaveLength(20);
  close(guri);
});
