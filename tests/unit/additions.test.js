/** What a plugin answers from the + of the field, without a screen. */
import { expect, test } from "bun:test";
import { createAdditions } from "../../src/additions.js";

test("what a plugin answers is only written in the channel where it was asked", async () => {
  const written = [];
  const state = { channel: null };
  let answer;
  const additions = createAdditions({
    app: { state, me: () => ({ additions: [{ id: "POST /dice", title: "Roll a die" }] }) },
    field: { replace: (_, text) => written.push(text) },
    edit: () => new Promise((resolve) => { answer = resolve; }),
    shortcuts: {}, terminal: false,
  });
  /** Asks in a channel, and the answer comes in another one. */
  async function roll(from, to, text) {
    state.channel = from;
    additions.press("add POST /dice", true);
    state.channel = to;
    answer({ text });
    await Bun.sleep(0);
  }
  await roll(1, 2, "to another");
  await roll(null, 1, "from the start screen");
  await roll(1, 1, "same");
  await roll(null, null, "start screen");
  expect(written).toEqual(["same", "start screen"]);
});
