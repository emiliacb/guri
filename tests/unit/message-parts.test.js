/** A conversation is given in parts, by the id of a message. */
import { expect, test } from "bun:test";
import { createGateway } from "../setup.js";

const guri = createGateway();
const get = (input) => guri.call("GET /messages", input, { person: "emilia" });
const texts = async (input) => (await get(input)).map(({ content }) => content.text);
const said = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => `message ${from + i}`);

test("the last ones, the ones before or after one, and the ones around one, without the rest", async () => {
  guri.create("sales", "emilia");
  guri.create("other", "emilia");
  const ids = said(1, 1200).map((text) => guri.send(text, { channel: "sales", author: "emilia" }).id);
  guri.send("of another channel", { channel: "other", author: "emilia" });
  expect(await texts({ channel: "sales" })).toEqual(said(701, 1200));
  expect(await texts({ channel: "sales", before: ids[700] })).toEqual(said(201, 700));
  expect(await texts({ channel: "sales", after: ids[99] })).toEqual(said(101, 600));
  expect(await texts({ channel: "sales", around: ids[599] })).toEqual(said(351, 850));
  expect(await texts({ channel: "sales", around: ids[0] })).toEqual(said(1, 251));
  expect((await texts({})).at(-1)).toBe("of another channel");
});
