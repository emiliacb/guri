import { expect, test } from "bun:test";
import { close, createGuri, model, say } from "../setup.js";

const call = (path, input) => ["call", { path, input: JSON.stringify(input) }];

test("a bot creates subchannels as itself and gives itself a task in each", async () => {
  const guri = createGuri();
  model.answers.push([call("channel/create", { target: "@guri/one" })], [call("message/send", { channel: "@guri/one", text: "draw it" })], "done", "a tree");
  expect(await say(guri, "do it", "@guri")).toBe("done");
  const inside = guri.find("c.path = ?", "guri/emilia/one").filter((row) => row.content.text);
  expect(inside.map((row) => [row.author, row.content.text])).toEqual([["guri", "draw it"], ["guri", "a tree"]]);
  expect(guri.find("m.content ->> '$.child' IS NOT NULL")[0].author).toBe("guri");
  expect(guri.states.get("guri").turn).toEqual([]);
  close(guri);
});

test("a 👍 from a bot wakes nobody", () => {
  const guri = createGuri();
  const path = "guri/emilia";
  expect(guri.asks("guri", { author: "guri", person: false, path, content: { text: "👍", sent: true } })).toBe(false);
  close(guri);
});
