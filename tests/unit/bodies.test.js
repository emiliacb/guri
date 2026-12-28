/** What a request can send that is not what a path takes: each one is refused with words that say why, and the gateway goes on. */
import { afterAll, expect, test } from "bun:test";
import { client, createData, createGateway } from "../setup.js";

const guri = createGateway(createData());
afterAll(() => guri.close());
const emilia = await client(guri).login("emilia");

const refused = async (route, body, message) => expect(emilia.ask(route, body), route).rejects.toMatchObject({ status: 400, message });

test("an address that is not well encoded is refused", async () => {
  for (const route of ["GET /channels/%", "GET /agents/%ED%A0%80/log", "DELETE /statuses/%E0%A4%A"]) await refused(route, undefined, "the address is not well encoded: write a % as %25");
});

test("what is not of the type that a path takes is refused, and nothing is saved", async () => {
  const { id } = await emilia.ask("POST /messages", { channel: "terminal", text: "hello" });
  for (const wrong of [["a"], { a: 1 }, 5, true]) {
    for (const [route, input, name] of [
      ["POST /messages", { channel: "terminal" }, "text"], [`PATCH /messages/${id}`, {}, "text"],
      ["PATCH /agents/guri", {}, "profile"], ["PATCH /channels/terminal", {}, "goal"], ["PATCH /channels/terminal", {}, "name"],
      ["POST /channels", { channel: "other" }, "goal"], ["PUT /statuses/doing", {}, "rename"],
      ["POST /wiki/pages", {}, "name"], ["PATCH /wiki/pages", { channel: "wiki/x" }, "text"],
      ["POST /routines", { first: "2099-01-01T09:00", every: "1d" }, "text"], ["POST /routines", { every: "1d", text: "x" }, "first"],
    ]) await refused(route, { ...input, [name]: wrong }, `"${name}" has to be a text`);
  }
  for (const [route, input] of [["POST /messages", { text: "x" }], ["POST /links", { bridge: "telegram" }], ["POST /channels", {}]]) {
    await refused(route, { ...input, channel: ["terminal"] }, "a channel is its name or its id");
  }
  await refused("PATCH /channels/terminal", { name: "other", favorite: "yes" }, "favorite is true or false");
  for (const favorite of ["", null]) await emilia.ask("PATCH /channels/terminal", { favorite });
  await refused("POST /mcp/servers", { name: ["one"], url: "https://example.com/mcp" }, '"name" has to be a text');
  await refused("PUT /sidebars", { places: "left" }, "places is an object, or null");
  expect((await emilia.ask("GET /messages?channel=terminal")).map(({ content }) => content.text)).toEqual(["hello"]);
  expect(guri.exists("other")).toBe(false);
});

test("a name that is null or empty is not taken as one", async () => {
  for (const name of [null, ""]) expect((await emilia.ask("POST /invites", { name })).text).toStartWith("For somebody new");
  await refused("POST /invites", { name: 5 }, '"name" has to be a text');
  expect(guri.agents().map(({ name }) => name).sort()).toEqual(["ana", "emilia", "guri"]);
});
