/** What an agent does when a turn has all the steps that it can have. */
import { expect, test } from "bun:test";
import { seenBy } from "../../src/rows.js";
import { close, createGuri, lastRead, provider, settle, until } from "../setup.js";

const PAGE = "helper/emilia/page";
const person = { person: "emilia" };
const look = (what) => [["bash", { command: `printf '${what}%.0s' {1..400}` }]];
const last = (guri) => seenBy(guri, "emilia").messages("c.path = ?", PAGE).at(-1).content;

test("a task that has no more steps says what is left, and goes on from there with all that it did", async () => {
  const guri = createGuri();
  guri.saveAgent({ name: "helper", model: "sonnet", password: null });
  guri.saveConfig(guri.config = { ...guri.config, channels: { "/": { ...guri.config.channels["/"], max_steps: 2, history_chars: 1_000 } } });
  provider.at = { [PAGE]: [look("red"), look("blue"), "The header is there, and the prices are left", look("green"), look("black"), look("white")] };
  guri.tasks.start(PAGE, "emilia", "the page is there", { text: "do the page", from: guri.channelId("terminal") });
  await settle(guri);
  expect(lastRead()).toContain("this answer had its 2 steps");
  expect(last(guri)).toMatchObject({ text: "The header is there, and the prices are left" });
  const { state, needs } = seenBy(guri, "emilia").rows.channel.find(({ path }) => path === PAGE).task;
  expect([state, needs.failed, needs.questions[0].options]).toEqual(["needs", false, [{ title: "Go on" }]]);

  await guri.call("POST /channels/:channel/answers", { channel: guri.channelId(PAGE), id: needs.id, answers: ["Go on"] }, person);
  await until(() => last(guri).text.includes("stopped after 2 steps")); // it asked for a tool instead of saying it
  const read = JSON.stringify(provider.requests.at(-1).messages);
  for (const text of ["redred", "blueblue", "the prices are left", "Go on", "greengreen"]) expect(read).toContain(text);
  expect(read.match(/this answer had its/g).length).toBe(1);
  close(guri);
});
