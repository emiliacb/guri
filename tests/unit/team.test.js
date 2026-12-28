/** What the settings of each agent say, up to what the model is asked in its turns. */
import { afterAll, expect, test } from "bun:test";
import { client, createGateway, provider, say } from "../setup.js";

const guri = createGateway();
const me = await client(guri).login("emilia");
afterAll(() => { me.stop?.(); guri.close(); });

const LONG = "the regatta ".repeat(400);
const VALUES = { guri: { effort: "low", max_tokens: "2000", max_steps: "1", history_chars: "1000" }, scout: { effort: "max", max_tokens: "64000", max_steps: "3", history_chars: "100000" } };

/** As a screen changes it, from what GET /settings gives. */
async function choose(name, field, value) {
  const [{ groups }] = (await me.ask(`GET /settings?section=@${name}`)).sections;
  const { change } = groups.flatMap(({ options }) => options).find((one) => one.name === `agent.${name}.${field}`);
  await me.ask(change.path.replace(":name", change.input.name), { [change.field]: value });
}

async function turn(name) {
  const channel = `${name}/emilia`;
  await say(guri, LONG, channel);
  provider.requests.length = 0;
  provider.answers = [[["bash", { command: "echo one" }]], [["bash", { command: "echo two" }]], "done"];
  await say(guri, "go", channel);
  provider.answers = [];
  const [{ effort, maxTokens, messages }] = provider.requests;
  const steps = provider.requests.filter((one) => !JSON.stringify(one.messages.at(-1)).includes("as many steps")).length;
  return { effort, maxTokens, steps, remembers: JSON.stringify(messages).includes(LONG) };
}

test("each agent works as its own settings say, and a channel with another value goes over them", async () => {
  guri.saveAgent({ name: "scout", model: "sonnet", password: null });
  for (const [name, values] of Object.entries(VALUES)) for (const [field, value] of Object.entries(values)) await choose(name, field, value);
  expect(await turn("guri")).toEqual({ effort: "low", maxTokens: 2_000, steps: 1, remembers: false });
  expect(await turn("scout")).toEqual({ effort: "max", maxTokens: 64_000, steps: 3, remembers: true });

  guri.saveConfig(guri.config = { ...guri.config, channels: { ...guri.config.channels, "scout/emilia": { effort: "medium" } } });
  expect((await turn("scout")).effort).toBe("medium");
});
