/** The tasks that an agent archives, when the person who asked for them does not want them anymore. */
import { expect, test } from "bun:test";
import { seenBy } from "../../src/rows.js";
import { close, createGuri, lastRead, provider, settle } from "../setup.js";

const call = (path, input) => ["call", { path, input: JSON.stringify(input) }];
const write = (guri, text, channel = "terminal", author = "emilia") => guri.send(text, { channel, author });
const texts = (guri, path, person = "emilia") => seenBy(guri, person).messages("c.path = ?", path).map(({ content }) => content.text);
const rowOf = (guri, path, person = "emilia") => seenBy(guri, person).rows.channel.find((row) => row.path === path);
const taskOf = (guri, path, person) => rowOf(guri, path, person)?.task;
const idOf = (guri, path) => guri.channelId(path);
const person = { person: "emilia" };
const send = (channel, text) => call("POST /messages", { channel, text });
/** settle() would wait for the ones that never answer. */
const rest = () => Bun.sleep(100);

/** With helper, another bot, in #terminal. */
function create(dir) {
  const guri = createGuri(dir);
  if (!guri.agent("helper")) guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.saveConfig(guri.config = { ...guri.config, channels: { "/": { ...guri.config.channels["/"], bots: ["guri", "helper"] } } });
  return guri;
}
/** Writes to guri, which opens tasks and ends its turn. */
async function open(guri, tasks, { channel = "terminal", author = "emilia" } = {}) {
  provider.at[channel] = [tasks.map((task) => call("POST /tasks", { agent: "helper", text: `do ${task.name}`, goal: `${task.name} is there`, ...task })), "I asked for it", ...(provider.at[channel] ?? [])];
  write(guri, "@guri do it", channel, author);
  await rest();
}

test("in a channel with more people an agent only finds the tasks that it opened there for the one who asks", async () => {
  const guri = create();
  await open(guri, [{ name: "here" }]);
  await open(guri, [{ name: "hidden" }], { channel: "guri/emilia" });
  await settle(guri);
  const found = async (channel, author) => {
    provider.at[channel] = [[call("GET /channels", {})], "ok"];
    write(guri, "@guri what is there?", channel, author);
    await settle(guri);
    return JSON.parse(provider.requests.at(-1).messages.at(-1).content[0].content).channels.filter(({ task }) => task).map(({ path }) => path).sort();
  };
  expect(await found("terminal", "emilia")).toEqual(["helper/emilia/here"]);
  expect(await found("terminal", "ana")).toEqual([]);
  expect(await found("guri/emilia", "emilia")).toEqual(["helper/emilia/here", "helper/emilia/hidden"]);
  close(guri);
});
