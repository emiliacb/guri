/** A message whose answer was lost, so the screen does not know whether it arrived. */
import { afterAll, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import { createApp, createNavigation } from "../../src/ui.js";
import { SOCKET } from "../../src/server.js";
import { PASSWORD, createGateway, provider, settle, until } from "../setup.js";

const guri = createGateway();
const state = {};
const app = createApp({ unix: join(guri.dir, SOCKET) }, { state, quit() {} });
await app.login({ name: "emilia", password: PASSWORD });
const field = { value: "", text: () => field.value, before: () => field.value, replace() {}, set(text) { field.value = text; } };
const navigation = createNavigation({ app, field, cards: () => [], copier() {}, redraw() {} });
afterAll(() => guri.close());

const { fetch } = globalThis;
const { onChange } = guri;
const terminal = guri.channelId("terminal");
const written = (text) => guri.find("m.content ->> '$.text' = ?", text);
const isSeen = (text) => app.messages(state.channel).some(({ content }) => content.text === text);
const tell = () => { guri.onChange = onChange; onChange(); };
/** Enter, as a screen does it. */
const enter = (text) => {
  field.value = "";
  navigation.drawer();
  navigation.submit(text);
};
const type = async (text) => {
  field.value = text;
  navigation.drawer();
  await Bun.sleep(0);
};
/** It is written, and its answer does not come back. The screens are not told of it, or with `seen` this one is, before that. */
async function lose(text, seen) {
  if (!seen) guri.onChange = () => {};
  globalThis.fetch = async (address, given) => {
    const answer = await fetch(address, given);
    if (given.method !== "POST" || !String(address).endsWith("/messages")) return answer;
    globalThis.fetch = fetch;
    if (seen) await until(() => isSeen(text));
    throw new Error("the connection was cut");
  };
  enter(text);
  await until(() => globalThis.fetch === fetch);
  if (!seen) await until(() => field.value === text);
  await Bun.sleep(10);
  expect(written(text)).toHaveLength(1);
}

beforeEach(async () => {
  tell();
  field.value = "";
  await app.visit("#terminal");
});

test("it is written once when it is sent again, also in a thread", async () => {
  const asked = provider.requests.length;
  await lose("@guri only once");
  enter("@guri only once");
  await Bun.sleep(50);
  tell();
  await settle(guri);
  expect(written("@guri only once")).toHaveLength(1);
  expect(provider.requests).toHaveLength(asked + 1);

  state.quoting = { id: written("@guri only once")[0].id, channel: terminal, thread: true };
  await lose("in the thread");
  enter("in the thread");
  await Bun.sleep(50);
  tell();
  await until(() => state.channel !== terminal);
  expect(written("in the thread").map(({ channel }) => channel)).toEqual([state.channel]);
  await settle(guri);
});

test("once what came back is erased or changed, the same words are another message", async () => {
  for (const [text, other] of [["erased", ""], ["changed", "changed again"]]) {
    await lose(text);
    await type(other);
    await type(text);
    enter(text);
    tell();
    await until(() => written(text).length === 2);
  }
});

test("when it is seen in the channel it leaves the field, and the same words are another message", async () => {
  await lose("seen later");
  tell();
  await until(() => isSeen("seen later"));
  expect(field.value).toBe("");
  enter("seen later");
  await until(() => written("seen later").length === 2);

  await lose("changed before");
  await type("changed before, and more");
  tell();
  await until(() => isSeen("changed before"));
  expect(field.value).toBe("changed before, and more");
});

test("one that was already seen does not come back to the field", async () => {
  await lose("seen before", true);
  expect(field.value).toBe("");
  enter("seen before");
  await until(() => written("seen before").length === 2);
});

test("a proxy that answers 502 while the stream is there is said, and what was written is sent once", async () => {
  globalThis.fetch = async (address, given) => {
    const answer = await fetch(address, given);
    if (given.method !== "POST" || !String(address).endsWith("/messages")) return answer;
    globalThis.fetch = fetch;
    return new Response("<h1>Bad gateway</h1>", { status: 502 });
  };
  guri.onChange = () => {};
  enter("through a proxy");
  await until(() => field.value === "through a proxy");
  expect([app.link, state.notice, state.unsure.text]).toEqual(["", "the gateway answered 502", "through a proxy"]);
  enter("through a proxy");
  await Bun.sleep(50);
  tell();
  expect(written("through a proxy")).toHaveLength(1);
});
