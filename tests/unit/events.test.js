import { afterAll, expect, test } from "bun:test";
import { client, createGateway, provider, say, settle, until } from "../setup.js";
import { serve } from "../../src/server.js";

const guri = createGateway();
const open = [];
afterAll(() => {
  open.forEach(({ stop }) => stop());
  guri.close();
});

/** A stream of somebody, from now or from after a message. */
async function listen(name, after) {
  const screen = await client(guri).login(name);
  open.push(screen);
  await screen.listen(after);
  await until(() => screen.of("ready").length);
  return screen;
}
const textsOf = (screen) => screen.of("message").map(({ content, gone }) => gone ? "gone" : content.text);
const terminal = guri.channelId("terminal");

test("a stream starts with who it is for and every row that they see, and then only what changes", async () => {
  await say(guri, "before the stream");
  const screen = await listen("emilia");
  const first = screen.events.map(({ event }) => event);
  expect([first[0], first.at(-1)]).toEqual(["hello", "ready"]);
  expect(screen.of("hello")).toEqual([{ person: "emilia", holder: "emilia", role: "owner", master: "m", screen: expect.any(Number), began: expect.any(Number), last: guri.lastId(), at: expect.any(Number), now: expect.any(Number) }]);
  expect(new Set(first)).toEqual(new Set(["hello", "channel", "agent", "view", "ready"])); // no message from before
  expect(screen.of("channel")).toEqual(await screen.ask("GET /channels"));
  expect(screen.of("agent")).toEqual(await screen.ask("GET /agents"));
  expect(screen.of("agent").map(({ id, access, account }) => [id, access, account])).toEqual([["guri", false, undefined], ["emilia", true, undefined], ["ana", true, undefined]]);

  const count = screen.events.length;
  const answer = Promise.withResolvers();
  provider.answers = [answer.promise];
  const { id } = await screen.ask("POST /messages", { channel: "terminal", text: "@guri hello" });
  await until(() => screen.of("work").length);
  expect(screen.of("work")).toEqual([{ id: terminal, waiting: [], bot: "guri", type: "step", since: expect.any(Number), busy: true }]);
  answer.resolve("hi");
  await until(() => screen.of("work").at(-1).gone);
  const after = screen.events.slice(count);
  expect(after.filter(({ event }) => event === "message").map(({ id: sent, data }) => [sent, data.id, data.author, data.content.text])).toEqual([[id, id, "emilia", "@guri hello"], [id + 1, id + 1, "guri", "hi"]]);
  expect(after.filter(({ event }) => event === "channel").map(({ data }) => [data.path, data.status, data.count])).toEqual([["terminal", "working", 2], ["terminal", undefined, 3]]);
  expect(new Set(after.map(({ event }) => event))).toEqual(new Set(["channel", "work", "message"])); // the agents did not change
});

test("a row that changes comes with only what changed, and together it is the row that its list gives", async () => {
  const [screen, other] = [await listen("emilia"), await listen("ana")];
  for (const one of [screen, other]) one.came.length = 0;
  const answer = Promise.withResolvers();
  provider.answers = [answer.promise];
  await screen.ask("POST /messages", { channel: "terminal", text: "@guri hello again" });
  await until(() => screen.of("work").some(({ bot }) => bot));
  answer.resolve("hi again");
  await until(() => screen.of("work").at(-1).gone);
  await settle(guri);
  await until(() => other.of("message").some(({ content }) => content.text === "hi again"));
  const rows = [screen, other].flatMap(({ came }) => came.filter(({ event }) => event === "channel").map(({ data }) => data));
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) for (const field of ["path", "name", "people", "agents", "order"]) expect(row).not.toHaveProperty(field);
  expect(rows.some(({ without }) => without?.includes("status"))).toBe(true);
  for (const one of [screen, other]) {
    const last = new Map(one.of("channel").map((row) => [row.id, row]));
    expect([...last.values()]).toEqual(await one.ask("GET /channels"));
  }
});

test("after a cut a stream gets what it missed, and nothing twice", async () => {
  const screen = await listen("emilia");
  await say(guri, "one");
  await until(() => textsOf(screen).includes("one"));
  const last = screen.events.findLast(({ id }) => id).id;
  screen.stop();
  await screen.ended;
  await say(guri, "two");
  await say(guri, "three", "guri/emilia");

  const back = await listen("emilia", last);
  expect(textsOf(back)).toEqual(["two", "three", "ok"]);
  expect(back.events.filter(({ event }) => event === "message").map(({ id }) => id)).toEqual([last + 1, last + 2, last + 3]);
  expect(back.of("channel")).toEqual(await back.ask("GET /channels")); // the rows again, because they can have changed
  const ready = back.events.findIndex(({ event }) => event === "ready");
  expect(back.events.findLastIndex(({ event }) => event === "message")).toBeLessThan(ready);
  await say(guri, "four");
  await until(() => textsOf(back).includes("four"));
  expect(textsOf(back)).toEqual(["two", "three", "ok", "four"]);

  const other = await listen("ana", last);
  expect(textsOf(other)).toEqual(["two", "four"]); // not what was said in private
  expect(textsOf(await listen("emilia", guri.lastId()))).toEqual([]);
  expect(textsOf(await listen("emilia", 0)).slice(-4)).toEqual(["two", "three", "ok", "four"]);
});

test("a message that was deleted goes away from the screens, also from the ones that come back", async () => {
  const [screen, other] = [await listen("emilia"), await listen("ana")];
  const answer = Promise.withResolvers();
  provider.answers = [answer.promise];
  await screen.ask("POST /messages", { channel: "terminal", text: "@guri first" });
  await until(() => screen.of("work").some(({ bot }) => bot));
  const { id } = await screen.ask("POST /messages", { channel: "terminal", text: "@guri WRONG" });
  await until(() => screen.of("work").at(-1).waiting.includes(id));
  await expect(other.ask(`DELETE /messages/${id}`)).rejects.toMatchObject({ status: 403 }); // it is not hers
  expect(await screen.ask(`DELETE /messages/${id}`)).toEqual({ text: "@guri WRONG" });
  for (const one of [screen, other]) {
    await until(() => one.of("message").at(-1).gone);
    expect(one.events.at(-1)).toEqual({ event: "message", data: { id, channel: terminal, gone: true }, id: undefined });
    expect(one.of("work").at(-1)).toMatchObject({ waiting: [] });
    expect(one.of("channel").findLast(({ path }) => path === "terminal").count).toBe(one.of("channel").find(({ path }) => path === "terminal").count + 1);
  }
  await expect(screen.ask(`DELETE /messages/${id}`)).rejects.toMatchObject({ status: 404 });
  answer.resolve("done");
  await settle(guri);

  expect((await screen.ask("GET /messages?channel=terminal")).map(({ id: one }) => one)).not.toContain(id);
  // A screen that had it, and one that did not get to see it.
  for (const last of [id, id - 1]) {
    const back = await listen("emilia", last);
    expect(back.of("message").filter(({ gone }) => gone)).toEqual(last === id ? [{ id, channel: terminal, gone: true }] : []);
    expect(textsOf(back)).toEqual(last === id ? ["gone", "done"] : ["done"]);
    expect(JSON.stringify(back.events)).not.toContain("WRONG");
  }
  const inside = await listen("ana", id);
  guri.sql("UPDATE seen SET joined = 0 WHERE agent = 'ana'");
  expect(textsOf(await listen("ana", id))).toEqual([]);
  expect(textsOf(inside)).toEqual(["gone", "done"]);
});

test("two people at once get each their own, in the order it happened", async () => {
  guri.join("terminal", "ana");
  const [emilia, ana] = [await listen("emilia"), await listen("ana")];
  provider.at = { "guri/emilia": ["for emilia"], "guri/ana": ["for ana"] };
  const sent = await Promise.all([
    emilia.ask("POST /messages", { channel: "guri/emilia", text: "from emilia" }),
    ana.ask("POST /messages", { channel: "guri/ana", text: "from ana" }),
    ...Array.from({ length: 10 }, (_, i) => [emilia, ana][i % 2].ask("POST /messages", { channel: "terminal", text: `both ${i}` })),
  ]);
  expect(new Set(sent.map(({ id }) => id)).size).toBe(12);
  await settle(guri);
  const written = (screen) => screen.of("message").filter(({ content }) => !content.nowhere).map(({ content }) => content.text); // without what says that ana has no place for commands
  await until(() => written(emilia).length === 12 && written(ana).length === 12);
  const shared = sent.slice(2).map(({ id }, i) => ({ id, text: `both ${i}` })).sort((a, b) => a.id - b.id).map(({ text }) => text);
  expect(written(emilia).filter((text) => text.startsWith("both"))).toEqual(shared);
  expect(written(ana).filter((text) => text.startsWith("both"))).toEqual(shared);
  expect(written(emilia).filter((text) => !text.startsWith("both"))).toEqual(["from emilia", "for emilia"]);
  expect(written(ana).filter((text) => !text.startsWith("both"))).toEqual(["from ana", "for ana"]);
  for (const one of [emilia, ana]) expect(one.events.filter(({ id }) => id).map(({ id }) => id)).toEqual(one.events.filter(({ id }) => id).map(({ id }) => id).sort((a, b) => a - b));
  expect(JSON.stringify(ana.events)).not.toMatch(/from emilia|for emilia|guri\/emilia/);

  await emilia.ask("PATCH /agents/emilia", { color: "orange" });
  await until(() => ana.of("agent").at(-1).color);
  expect(ana.of("agent").at(-1)).toMatchObject({ id: "emilia", color: "#ffa500" });
  await expect(ana.ask("PATCH /agents/emilia", { color: "red" })).rejects.toMatchObject({ status: 403 });
  await expect(ana.ask("PATCH /agents/emilia", { profile: "x" })).rejects.toMatchObject({ status: 403 });
});

test("a notice is for who can read its channel, and the stream goes on when the gateway opens again", async () => {
  const [emilia, ana] = [await listen("emilia"), await listen("ana")];
  guri.onNotice(guri.channelId("guri/emilia"), "only for emilia");
  guri.onNotice(undefined, "for everybody");
  await until(() => ana.of("notice").length);
  expect(emilia.of("notice")).toEqual([{ channel: guri.channelId("guri/emilia"), text: "only for emilia" }, { text: "for everybody" }]);
  expect(ana.of("notice")).toEqual([{ text: "for everybody" }]);

  const last = guri.lastId();
  guri.close();
  await emilia.ended;
  await expect(emilia.listen(last)).rejects.toThrow();
  guri.close = serve(guri);
  await say(guri, "while it was away");
  await emilia.listen(last);
  await until(() => textsOf(emilia).includes("while it was away"));
  expect(emilia.of("hello").at(-1)).toMatchObject({ person: "emilia", last });
});

test("a screen that missed too much to be told starts from now, and knows it", async () => {
  const before = guri.lastId();
  const [{ id: author }] = guri.sql("SELECT name AS id FROM agents WHERE name = 'emilia'");
  guri.sql("WITH RECURSIVE one(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM one WHERE i < 1001) INSERT INTO messages (at, channel, author, content) SELECT 0, ?, ?, '{\"text\":\"old\"}' FROM one", terminal, author);
  const [far, near] = [await listen("emilia", before), await listen("emilia", before + 1)];
  expect([far.of("hello")[0].last, textsOf(far)]).toEqual([guri.lastId(), []]);
  expect([near.of("hello")[0].last, textsOf(near).filter((text) => text === "old").length]).toEqual([before + 1, 1000]);
});

test("what a browser was told of while its page was closed does not notify again when it opens", async () => {
  const screen = await listen("emilia");
  const last = guri.lastId();
  screen.stop();
  for (const text of ["@emilia one", "@emilia two"]) guri.send(text, { channel: "terminal", author: "ana" });
  guri.sql("UPDATE sessions SET push = ? WHERE id = (SELECT max(id) FROM sessions)", JSON.stringify({ ui: "wui", to: {}, told: last + 1 }));
  screen.events.length = 0;
  await screen.listen(last);
  await until(() => screen.of("ready").length);
  expect(screen.of("message").filter(({ id }) => id > last).map(({ notify }) => notify)).toEqual([undefined, "mention"]);
});
