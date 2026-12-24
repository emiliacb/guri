/** What the channels and the agents had before each change, and who made it. The log of a message is in edits.test.js. */
import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { join } from "node:path";
import { seenBy } from "../../src/rows.js";
import { close, createGuri, provider, say } from "../setup.js";

const at = expect.any(Number);

test("a channel keeps what it had before each change, one entry for all that changed at once", async () => {
  const guri = createGuri();
  const id = guri.create("sales", "emilia");
  const edit = (changes) => guri.call("PATCH /channels/:channel", { channel: id, ...changes }, { person: "emilia" });
  const log = (person = "emilia") => guri.call("GET /channels/:channel/log", { channel: id }, { person });
  guri.editStatus("todo", {});
  edit({ goal: "sell ten", deadline: "2027-01-31" });
  edit({ goal: "sell ten", status: "todo", before: "terminal" });
  provider.answers = [[["call", { path: "PATCH /channels/:channel", input: JSON.stringify({ channel: "sales", goal: "", name: "shop" }) }]], "done"];
  await say(guri, "@guri change it", id);
  expect(() => edit({ goal: "x", status: "nothing" })).toThrow("no status");
  expect(() => edit({ goal: "x", deadline: "soon" })).toThrow("deadline");
  expect(log()).toEqual([
    { at, by: "emilia", was: { goal: null, deadline: null } }, { at, by: "emilia", was: { status: null } },
    { at, by: "guri", was: { name: "sales" } }, { at, by: "guri", was: { goal: "sell ten" } },
  ]);
  expect(guri.channelPath(id)).toBe("shop");
  expect(() => log("ana")).toThrow("not in");
  expect(JSON.stringify(seenBy(guri, "emilia").rows)).not.toContain("log");
  close(guri);
});

test("a chat.db without the columns gets them, with all that it had", () => {
  const guri = createGuri();
  guri.create("sales", "emilia");
  guri.editChannel(guri.channelId("sales"), { goal: "sell ten" }, "emilia");
  close(guri);
  const old = new Database(join(guri.dir, "chat.db"));
  for (const table of ["channels"]) old.exec(`ALTER TABLE ${table} DROP COLUMN log`);
  old.close();
  const again = createGuri(guri.dir);
  expect(again.channelRows().find(({ path }) => path === "sales")).toMatchObject({ goal: "sell ten" });
  again.editChannel(again.channelId("sales"), { goal: "" }, "emilia");
  expect(again.logOf("channels", again.channelId("sales"))).toEqual([{ at, by: "emilia", was: { goal: "sell ten" } }]);
  close(again);
});
