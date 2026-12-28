/** The picture of a channel: who changes it, and who gets it. */
import { afterAll, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { client, createGateway } from "../setup.js";
import { discOf } from "../stickers.js";

const guri = createGateway();
const data = discOf(300, 200).toString("base64");
const PATCH = "PATCH /channels/:channel";
const pictureOf = (path) => guri.channelRows().find((row) => row.path === path).picture;
guri.saveAgent({ name: "gus", model: null, password: guri.agent("ana").password });
guri.people.give("gus", "guest", "emilia");
for (const name of ["sales", "secret"]) guri.create(name, "emilia");
guri.saveConfig(guri.config = { ...guri.config, channels: { ...guri.config.channels, secret: { private: true } } });
afterAll(() => guri.close());

test("a member of the channel puts one and takes it out, and the log of the channel says it", async () => {
  await guri.call(PATCH, { channel: "sales", picture: data }, { person: "emilia" });
  expect(pictureOf("sales")).toMatch(/^[0-9a-f]{16}\.webp$/);
  await guri.call(PATCH, { channel: "sales", goal: "to sell" }, { person: "emilia" });
  expect(pictureOf("sales")).toBeTruthy();
  await guri.call(PATCH, { channel: "sales", picture: "-" }, { person: "emilia" });
  expect(pictureOf("sales")).toBeUndefined();
  expect(guri.logOf("channels", guri.channelId("sales")).map(({ was }) => Object.keys(was).join())).toEqual(["picture", "goal", "picture"]);
});

test("what is no image, and what is not of a channel, changes nothing", async () => {
  const put = (channel, picture, more) => guri.call(PATCH, { channel, picture, ...more }, { person: "emilia" });
  await expect(put("sales", btoa("nothing"), { goal: "another" })).rejects.toThrow("that cannot be a picture");
  await expect(put("sales", "")).rejects.toThrow();
  for (const path of ["sales/north", "wiki"]) guri.create(path, "emilia");
  const files = () => readdirSync(guri.images, { recursive: true }).length;
  const before = files();
  for (const channel of ["@guri", "sales/north"]) await expect(put(channel, data)).rejects.toThrow("cannot have a picture");
  await expect(put("wiki", data)).rejects.toThrow("there is no channel");
  await expect(guri.call(PATCH, { channel: "@guri", picture: data, status: "done" }, { person: "ana" })).rejects.toThrow();
  expect(files()).toBe(before);
  expect([pictureOf("sales"), guri.channelRows().find(({ path }) => path === "sales").goal]).toEqual([undefined, "to sell"]);
});

test("nobody changes the one of a channel where they are not, nor a guest, nor an agent for one of them", async () => {
  guri.join("sales", "gus");
  const can = (channel, who) => guri.call(PATCH, { channel, picture: data }, who).then(() => true, () => false);
  const by = (person, channel) => ({ tool: true, bot: "guri", person, channel: guri.channelId(channel) });
  expect([await can("secret", { person: "ana" }), await can("secret", by("ana", "sales")), await can("sales", by("gus", "sales"))]).toEqual([false, false, false]);
  expect([await (await client(guri).login("gus")).status("PATCH /channels/sales"), await can("sales", by("emilia", "sales"))]).toEqual([403, true]);
  await guri.call(PATCH, { channel: "sales", picture: "-" }, { person: "emilia" });
});

test("a private channel gives its picture only to who reads it, and not to who left", async () => {
  await guri.call(PATCH, { channel: "secret", picture: data }, { person: "emilia" });
  const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
  const address = `GET /images/${pictureOf("secret")}`;
  expect([await emilia.status(address), await ana.status(address)]).toEqual([200, 404]);
  expect(JSON.stringify(await ana.ask("GET /channels"))).not.toContain(pictureOf("secret"));
  await guri.call("PUT /channels/:channel/members/:name", { channel: "secret", name: "ana" }, { person: "emilia" });
  expect(await ana.status(address)).toBe(200);
  await guri.call("DELETE /channels/:channel/members/:name", { channel: "secret", name: "ana" }, { person: "ana" });
  expect(await ana.status(address)).toBe(404);
});
