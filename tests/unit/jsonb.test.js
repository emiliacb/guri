import { expect, test } from "bun:test";
import { seenBy } from "../../src/rows.js";
import { close, createGuri, provider, say, settle } from "../setup.js";

const kinds = (guri) => guri.sql("SELECT DISTINCT typeof(content) AS kind FROM messages ORDER BY kind").map(({ kind }) => kind);

test("the messages are saved as JSONB, and the ones that were saved as a text work the same", async () => {
  const guri = createGuri();
  provider.answers = [[["bash", { command: "echo OLD" }]], "an old answer"];
  await say(guri, "@guri an old one", "guri/emilia");
  expect(kinds(guri)).toEqual(["blob"]);
  guri.sql("UPDATE messages SET content = json(content)");
  expect(kinds(guri)).toEqual(["text"]);
  close(guri);

  const again = createGuri(guri.dir);
  provider.answers = ["a new answer", new Promise(() => {})];
  await say(again, "a new one", "guri/emilia");
  expect(JSON.stringify(provider.requests[0].messages)).toMatch(/an old one.*OLD.*an old answer.*a new one/);
  expect(kinds(again)).toEqual(["blob", "text"]);
  const channel = again.channelId("guri/emilia");
  const find = (q) => again.call("GET /messages", { q }, { person: "emilia" }).map(({ content }) => content.text);
  expect(find("OLD")).toEqual(["@guri an old one", "an old answer"]);
  expect(find("new")).toEqual(["a new one", "a new answer"]);
  expect(seenBy(again, "emilia").rows.channel.find(({ id }) => id === channel)).toMatchObject({ count: 4, unseen: 2 });

  again.send("think", { channel, author: "emilia" });
  await Bun.sleep(20);
  const { id } = again.send("a mistake", { channel, author: "emilia" });
  again.sql("UPDATE messages SET content = json(content) WHERE id = ?", id);
  expect(again.take(id, "emilia")).toBe("a mistake");
  expect(again.find("m.id = ?", id)[0].content).toEqual({ deleted: true, host: "near" });
  [...again.turns.values()][0].stop.abort("emilia");
  await settle(again);
  close(again);
});
