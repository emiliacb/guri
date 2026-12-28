/** A gateway that the page and the window open, with its things in it, in a process of its own. Nothing that a state does changes it, so all that are open at once see the same. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { keep as keepImage } from "../../src/gateway.js";
import { servePage } from "../browser.js";
import { SECRET, createGoogle, dataWith } from "../google.js";
import { PASSWORD, addChats, addPlugin, addRoutine, chatWith, createGateway, listView, newPort, provider, until } from "../setup.js";

const call = (path, input) => ["call", { path, input: JSON.stringify(input) }];
const chat = (agent, name, goal, waits = []) => chatWith({ agent, name, goal, text: goal, waits });

async function createDemo() {
  const guri = createGateway();
  const put = (channel, author, text) => guri.dispatch({ channel: guri.channelId(channel), author, content: { text } });
  for (const name of ["claude", "helper"]) guri.saveAgent({ name, model: "sonnet", password: null });
  for (const name of ["website", "sales", "ideas", "terminal/first letter"]) guri.create(name, "emilia");
  for (const name of ["@guri", "@claude", "@helper", "@ana"]) guri.join(name, "emilia");
  guri.join("website", "ana");
  guri.editChannel(guri.channelId("website"), { goal: "The new home and the prices are out" }, "emilia");
  put("website", "ana", "The photos of the team are in the folder. Use the ones with **daylight**.");
  provider.at = {
    website: [
      [chat("claude", "new header", "The header looks like the drawing"), chat("claude", "prices page", "The page shows the plans, and a button to start"), chat("helper", "test on phones", "The pages work on a small phone"), chat("helper", "texts", "The home has its texts, in four lines")],
      "I shared it out:\n\n- **claude** makes the header and the prices\n- **helper** writes the texts and tries it on a phone\n\nI tell you when it is out.",
      "The texts are ready, in four lines.",
    ],
    "claude/emilia/new header": [new Promise(() => {})],
    "claude/emilia/prices page": [[call("chat/ask", { questions: [{ text: "Which price do people see first?", why: "It changes the order of the whole page.", options: [{ title: "Month", note: "What most pages like this one do" }, { title: "Year", note: "Two months free, but the number looks big" }] }] })], "The page is ready but for one thing."],
    "helper/emilia/test on phones": [new Promise(() => {})],
    "helper/emilia/texts": [Bun.sleep(500).then(() => [call("POST /messages", { channel: "website", text: "@guri the texts are in the folder" }), call("chat/done", { result: "Four lines, ready" })]), "ok"],
  };
  await guri.call("POST /messages", { channel: "website", text: "@guri make the new home and the `/prices` page, and publish them" }, { person: "emilia" });
  await until(() => guri.find("c.id = ?", guri.channelId("website")).some(({ content }) => content.text === "The texts are ready, in four lines."), "the chats are shared out");
  await guri.call("POST /messages", { channel: guri.channelId("helper/emilia/test on phones"), text: "and on a tablet too, please" }, { person: "emilia" });
  await guri.call("POST /wiki/pages", { name: "lisbon trip" }, { person: "emilia" });
  const { join: plans } = await guri.call("POST /wiki/pages", { name: "plans" }, { person: "emilia" });
  await listView(guri);
  guri.join("wiki/plans", "ana");
  for (const [person, where] of [["emilia", "where"], ["ana", "**where**"]]) {
    const { page } = await guri.call("GET /wiki", { channel: plans }, { person });
    await guri.call("PATCH /wiki/pages", { channel: plans, text: `What we know, and ${where} it is.\n\n- [[Lisbon trip]]: the flights\n- [[Food]]`, from: page.body.from }, { person });
  }
  put("ideas", "emilia", "a newsletter?");
  await guri.call("PATCH /messages/:id", { id: guri.find("c.id = ?", guri.channelId("ideas"))[0].id, text: "a newsletter, maybe?", from: 1 }, { person: "emilia" });
  put("ideas", "ana", "The first plan was to send it each Monday, but nobody reads anything on a Monday, so it is better to send it when there is something to tell, and to make it short enough to be read while the coffee is made.");
  put("ideas", "guri", "Like this:\n\n1. write it\n2. read it aloud\n\n> short is better\n\n### Then\n\n```js\nsend(days);\n```\n\n| Day | Who |\n| --- | --- |\n| Friday | ana |");
  put("terminal/first letter", "ana", "I have a **draft**, tell me what you think of it");
  await addRoutine(guri, { first: "09:00", text: "@guri read the news and say what is new" });
  guri.dispatch({ channel: guri.channelId("terminal"), author: "emilia", content: { text: "@guri read the news and say what is new", asked: true } });
  guri.dispatch({ channel: guri.channelId("terminal"), author: "emilia", content: { text: "@guri read the news each day", first: "2027-01-01T09:00:00.000Z", every: "1d" } });
  return guri;
}

/** What a person sees and opens stays as it is now, or it would change what the others that are open show. */
async function keep(guri) {
  guri.paths.get("PUT /screens/:screen").run = () => {};
  const { ask } = guri.programs;
  const openedOf = ({ start }) => start.filter(({ title }) => title === "Opened lately");
  const opened = guri.paths.has("GET /wiki") ? openedOf(await guri.call("GET /wiki", {}, { person: "emilia" })) : [];
  guri.programs.ask = async (path, ...given) => {
    const said = await ask(path, ...given);
    if (path.path === "GET /wiki") said.start = [...opened, ...said.start.filter(({ title }) => title !== "Opened lately")];
    return said;
  };
}

const put = (guri, channel, author, text, more) => guri.dispatch({ channel: guri.channelId(channel), author, content: { text, ...more } });

/** What does not fit in the sidebars, in a message or in a table, and images. */
async function createCrowd() {
  const guri = await createDemo();
  for (const name of ["a-name-that-is-longer-than-its-row", "a-name-as-long-with-something-new"]) guri.create(name, "emilia");
  put(guri, "a-name-as-long-with-something-new", "ana", "This is new.");
  for (let i = 0; i < 26; i++) guri.create(`place-${i}`, "emilia");
  for (let i = 0; i < 12; i++) guri.saveAgent({ name: `agent-${i}`, model: "sonnet", password: null });
  for (const name of ["aside", "a-table", "b-table", "images", "aside/a-name-that-is-longer-than-its-row", "aside/b"]) guri.create(name, "emilia");
  put(guri, "aside", "ana", `\`\`\`js\n${"long(); ".repeat(40)}\n\`\`\``);
  put(guri, "aside", "ana", `| ${Array.from({ length: 14 }, (_, i) => `Column ${i}`).join(" | ")} |\n|${" --- |".repeat(14)}\n|${" what it has |".repeat(14)}`);
  put(guri, "b-table", "ana", "| One | Two | Three |\n| --- | --- | --- |\n| a cell that is quite long and needs a lot of room | another one that is shorter | and the last one, which is the longest of the three, so it takes more |\n\n| Name | What it does | Command |\n| --- | --- | ---: |\n| **guri** | an agent that is always there, and that does *what somebody asks for* | `bun run send ideas` |");
  put(guri, "a-table", "ana", "| Who | What | How many |\n| --- | :---: | ---: |\n| guri | `bun run send` | 7 |\n\n| Short | Row |\n| --- | --- |\n| one | two | three, which the header does not have |\n| only one |\n| the | last |\n\n| One | Two |\n| --- | --- |\n| a cell that is longer than the widest that a column can be, which are thirty letters of the largest size | short |");
  guri.join("images", "ana");
  const [wide, tall, small] = ["wide", "tall", "small"].map((name) => keepImage(guri.images, readFileSync(join(import.meta.dir, "images", `${name}.jpg`)).toString("base64")));
  const broken = keepImage(guri.images, Buffer.from("ffd8ffc0000b08001e005a01011100", "hex").toString("base64")); // it only says how large it is
  guri.send(`the wide one ${wide}`, { channel: guri.channelId("images"), author: "ana" });
  guri.send(`${tall} and the small one ${small}`, { channel: guri.channelId("images"), author: "emilia" });
  guri.send(`the broken one ${broken}`, { channel: guri.channelId("images"), author: "ana" });
  const chats = {};
  for (let i = 0; i < 24; i++) {
    guri.channelId(`guri/emilia/job-${i}`);
    chats[`guri/emilia/job-${i}`] = { agent: "guri", by: "emilia", state: "working", step: "", since: Date.now(), result: "" };
  }
  addChats(guri, chats);
  guri.readPaths();
  return guri;
}

const chats = {
  costs: { agent: "helper", state: "needs", needs: { id: 77, failed: false, text: "Which price?", questions: [
    { text: "Which price do people see first, in the page that opens after the one with all the plans?", why: "It changes the order of the page.", many: false, options: [{ title: "Month", note: "What most pages do" }, { title: "Year", note: "Two months free, but the number looks big, and the people who come from the other page do not know what it is" }, { title: "Both of them" }] },
    { text: "Which plans go in?", many: true, options: [{ title: "Free" }, { title: "Team", note: "For ten people" }, { title: "Big" }, { title: "Four" }, { title: "Five" }, { title: "Six" }] },
  ] } },
  ten: { agent: "helper", state: "needs", needs: { id: 79, failed: false, text: "Which?", questions: [{ text: "Which one?", options: Array.from({ length: 10 }, (_, i) => ({ title: `Option ${i}`, note: i % 2 ? "with a note" : undefined })) }] } },
  broken: { agent: "helper", state: "needs", needs: { id: 78, failed: true, text: "The disk is full", questions: [{ text: "The disk is full", options: [{ title: "Try again" }, { title: "Stop" }] }] } },
  waits: { agent: "guri", state: "todo", step: "After costs" },
};

/** What is seen less: the questions of an agent, long conversations, a page with headings, what failed. */
async function createMore() {
  const guri = await createDemo();
  for (const name of ["long", "links", "ideas/trip"]) guri.create(name, "emilia");
  for (let i = 0; i < 40; i++) put(guri, "long", i % 5 ? "ana" : "emilia", `the line number ${i} of a conversation that is long\n\nwith a second part, that makes it taller`);
  put(guri, "links", "emilia", "look at [the page](https://example.com/a) and https://example.com/b");
  put(guri, "links", "guri", "it could not go on: [there](https://example.com/c) is no network", { system: true, failed: true });
  for (let i = 0; i < 3; i++) put(guri, "links", "ana", `line ${i}`);
  put(guri, "ideas", "emilia", "opened a channel", { child: guri.channelId("ideas/trip") });
  put(guri, "ideas/trip", "ana", "we **leave** at nine");
  put(guri, "@claude", "emilia", "hello");
  put(guri, "@claude", "claude", "hello to you");
  const filler = "The first night is near the river, and the rest in the same hotel. ".repeat(12);
  const { join: museums } = await guri.call("POST /wiki/pages", { name: "museums", text: `Before [[Lisbon trip]].\n\n## Flights\n\n${filler}\n\n## Hotel\n\n${filler}\n\n### Rooms\n\n${filler}\n\n## Money\n\n${filler}` }, { person: "emilia" });
  await guri.call("GET /wiki", { channel: museums }, { person: "emilia" });
  const all = {};
  addChats(guri, all);
  for (const [name, chat] of Object.entries(chats)) {
    const path = `${chat.agent}/emilia/${name}`;
    all[path] = { by: "guri", from: guri.channelId("sales"), step: "", since: Date.now(), waits: [], result: "", ...chat };
    const child = guri.channelId(path);
    guri.editChannel(child, { goal: `${name} is ready` });
    put(guri, "sales", "guri", "opened a chat", { child });
  }
  guri.readPaths();
  return guri;
}

/** What happens once and is seen everywhere: an agent that works, machines, a talk that started again, and views and settings that failed or are not on yet. */
async function createBusy() {
  const guri = await createMore();
  await guri.call("POST /messages", { channel: "@claude", text: "/clear" }, { person: "emilia" });
  provider.answers = [new Promise(() => {})];
  for (const text of ["work on it", "and then this"]) await guri.call("POST /messages", { channel: "@guri", text }, { person: "emilia" });
  const at = Date.now();
  globalThis.machinesNow = () => [{ bot: "guri", state: "asleep" }, { bot: "claude", state: "starting" }, { bot: "helper", state: "failed", error: "there is no network, and this is a line that is long enough to need two of them in a window that is not very wide, to see where the second begins" }].map((one) => ({ channel: guri.channelId("ideas"), person: "emilia", at, ...one }));
  addPlugin(guri.dir, "machines", "export const machines = () => globalThis.machinesNow();", { "agent/machines": "machines" });
  guri.readPaths();
  await guri.call("agent/machines/refresh");
  const settings = guri.paths.get("GET /settings");
  const { run } = settings;
  settings.run = async (...given) => {
    const all = structuredClone(await run(...given));
    const switches = all.sections.flatMap(({ groups }) => groups).flatMap(({ options }) => options).filter(({ type }) => type === "switch");
    switches.forEach((one, i) => Object.assign(one, i % 3 === 0 && { now: !one.value }, i % 3 === 1 && { note: "It waits for the gateway to open again" }));
    return all;
  };
  guri.paths.get("GET /board").run = () => { throw new Error("the disk is full, and what it says is a text that is long enough to need more than one line in a window that is not very wide, as this one could be"); };
  guri.paths.get("GET /routines").run = () => { throw new Error("the disk is full"); };
  return guri;
}

/** For who is out, with a Google that is not Google. The login of `slow` never ends, and the one of `full` fails. */
function createDoor(url) {
  const guri = createGateway(dataWith(createGoogle(), { url }));
  guri.keys = { "google-client-secret": SECRET };
  guri.sessions.waits.set = () => {}; // both have the same wrong password at the same time
  const { open } = guri.sessions;
  guri.sessions.open = (given, ...more) => given.name === "slow" ? new Promise(() => {}) : given.name === "full" ? Promise.reject(new Error("the disk is full")) : open.call(guri.sessions, given, ...more);
  guri.create("sales", "emilia");
  const all = {};
  addChats(guri, all);
  for (const name of ["draws", "waits"]) {
    all[`guri/emilia/${name}`] = { agent: "guri", by: "guri", from: guri.channelId("sales"), state: name === "draws" ? "working" : "waiting", step: "", since: Date.now(), waits: [], result: "" };
    guri.dispatch({ channel: guri.channelId("sales"), author: "guri", content: { text: "opened a chat", child: guri.channelId(`guri/emilia/${name}`) } });
  }
  return guri;
}

const NOW = Date.now() + 30_000; // after all that is in them
const CREATE = { demo: createDemo, more: createMore, crowd: createCrowd, busy: createBusy, door: createDoor };

/** With the page at its `url`, `now` is the time that both have, and `token` the session of emilia. */
async function open(name) {
  const port = newPort();
  const guri = await CREATE[name](`http://127.0.0.1:${port}`);
  await keep(guri);
  const { url, server } = servePage(guri, port);
  process.on("exit", () => server.kill());
  const { token } = await guri.call("POST /sessions", { name: "emilia", password: PASSWORD, device: "a test" }, {});
  Date.now = () => NOW; // each screen counts from the time that the gateway says, and they do not connect at once
  process.send({ url, token, dir: guri.dir, now: NOW });
  return guri;
}

const guri = await open(process.argv.at(-1));
process.on("message", (notice) => guri.onNotice(undefined, notice));
process.on("disconnect", () => process.exit());
