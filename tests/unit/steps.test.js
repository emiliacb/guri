/** What an agent does when a turn has all the steps that it can have. */
import { expect, test } from "bun:test";
import { seenBy } from "../../src/rows.js";
import { close, createGuri, lastRead, provider, say, settle } from "../setup.js";

const PAGE = "helper/emilia/page";
const person = { person: "emilia" };
const look = (what) => [["bash", { command: `printf '${what}%.0s' {1..400}` }]];
const last = (guri) => seenBy(guri, "emilia").messages("c.path = ?", PAGE).at(-1).content;

const create = (settings) => {
  const guri = createGuri();
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.saveConfig(guri.config = { ...guri.config, channels: { "/": { ...guri.config.channels["/"], ...settings } } });
  return guri;
};
const start = (guri) => { guri.chats.start(PAGE, "emilia", "the page is there", { text: "do the page", from: guri.channelId("terminal") }); return settle(guri); };
const needsOf = (guri) => seenBy(guri, "emilia").rows.channel.find(({ path }) => path === PAGE).progress.needs;

test("a chat that has no more steps says what is left, and goes on from there with all that it did", async () => {
  const guri = create({ max_steps: 2, history_chars: 1_000 });
  provider.at = { [PAGE]: [look("red"), look("blue"), "The header is there, and the prices are left", look("green"), look("black"), "white"] };
  await start(guri);
  expect(lastRead()).toContain("as many steps as one answer can have");
  expect(last(guri)).toMatchObject({ text: "The header is there, and the prices are left" });
  const { state, needs } = seenBy(guri, "emilia").rows.channel.find(({ path }) => path === PAGE).progress;
  expect([state, needs.failed, needs.questions[0].options]).toEqual(["needs", false, [{ title: "Go on" }]]);

  await guri.call("POST /channels/:channel/answers", { channel: guri.channelId(PAGE), id: needs.id, answers: ["Go on"] }, person);
  await settle(guri);
  expect(last(guri).text).toBe("white");
  const read = JSON.stringify(provider.requests.at(-1).messages);
  for (const text of ["redred", "blueblue", "the prices are left", "Go on", "greengreen"]) expect(read).toContain(text);
  expect(read.match(/Added by guri: you did/g).length).toBe(1);
  close(guri);
});

test("large outputs end a turn before its steps, and the next one gets the last of them", async () => {
  const guri = create({ bash_chars: 1_000_000 });
  const print = (letter) => [["bash", { command: `head -c 150000 /dev/zero | tr '\\0' ${letter}` }]];
  provider.at = { [PAGE]: [print("a"), print("b"), print("c"), "half is there", "all is there"] };
  await start(guri);
  expect(provider.requests.length).toBe(4);
  expect(lastRead()).toContain("as many steps as one answer can have");
  expect([last(guri).text, needsOf(guri).questions[0].options[0].title]).toEqual(["half is there", "Go on"]);

  await say(guri, "go on", PAGE);
  expect(last(guri).text).toBe("all is there");
  for (const [text, isThere] of [["do the page", true], ["aaaa", false], ["bbbb", false], ["cccc", true], ["half is there", true]]) expect([text, lastRead().includes(text)]).toEqual([text, isThere]);
  const { messages } = provider.requests.at(-1);
  const idsOf = (kind, field) => messages.flatMap(({ content }) => Array.isArray(content) ? content : []).filter(({ type }) => type === kind).map((block) => block[field]);
  expect(idsOf("tool_result", "tool_use_id")).toEqual(idsOf("tool_use", "id")); // or no provider takes it
  close(guri);
});

test("a chat can go on although its agent does not say what is left", async () => {
  for (const answer of [new Error("the model is full"), [["bash", { command: "ls" }]]]) {
    const guri = create({ max_steps: 1 });
    const notices = [];
    guri.onNotice = (_, text) => notices.push(text);
    provider.at = { [PAGE]: [look("red"), answer] };
    await start(guri);
    expect(last(guri).text).toBe("helper stopped, because it did as many steps as one answer can have. Write to it to go on.");
    expect(notices).toEqual(answer instanceof Error ? ["helper: the model is full"] : []);
    expect(needsOf(guri).questions[0].options).toEqual([{ title: "Go on" }]);
    close(guri);
  }
});

test("out of a chat it is a failure", async () => {
  const guri = create({ max_steps: 1 });
  provider.answers = [look("red"), "the prices are left"];
  expect(await say(guri, "@guri do the page")).toBe("guri could not finish: it did as many steps as one answer can have.\n\nthe prices are left");
  expect(seenBy(guri, "emilia").messages("c.path = 'terminal'").at(-1).content).toMatchObject({ system: true, failed: true });
  close(guri);
});
