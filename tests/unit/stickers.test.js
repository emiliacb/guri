/** Who has each sticker, who can send it, and who sees it. */
import { afterAll, expect, test } from "bun:test";
import { createStickers } from "../../src/stickers.js";
import { wordsFor } from "../../src/words.js";
import { inflateSync } from "node:zlib";
import { client, createGateway, lastRead, provider, say, settle } from "../setup.js";
import { discOf, movingOf } from "../stickers.js";

const guri = createGateway();
afterAll(() => guri.close());
const [emilia, ana] = [await client(guri).login("emilia"), await client(guri).login("ana")];
guri.create("sales", "emilia");
const data = (...given) => discOf(...given).toString("base64");
const last = (path) => guri.find("c.path = ? AND m.content ->> '$.text' IS NOT NULL", path).at(-1);
const imageOf = async (who, sticker) => (await who.raw(`GET /images/${sticker}`)).status;
let wave;

test("any image is one of 512 by 512, with nothing behind", async () => {
  wave = await emilia.ask("POST /stickers", { data: data(300, 100), name: " My Wave: " });
  expect(wave).toEqual({ name: "my-wave", sticker: expect.stringMatching(/^[0-9a-f]{16}\.webp$/) });
  const bytes = new Uint8Array(await (await emilia.raw(`GET /images/${wave.sticker}`)).arrayBuffer());
  expect(await new Bun.Image(bytes).metadata()).toEqual({ width: 512, height: 512, format: "webp" });
  const png = Buffer.from(await new Bun.Image(bytes).resize(8, 8, { fit: "fill" }).png().bytes());
  const at = png.indexOf("IDAT");
  const rows = inflateSync(png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4)));
  expect(rows[0] === 0 || rows[0] === 1 ? rows[4] : 0).toBe(0); // the first pixel is empty
  expect(new Set(rows).size).toBeGreaterThan(2); // and not all of them
});

test("one with a lot in it is as small as WhatsApp and Telegram take", async () => {
  const side = 512;
  const bmp = Buffer.alloc(54 + side * side * 3);
  for (let at = 54, n = 1; at < bmp.length; at++) bmp[at] = (n = n * 48271 % 2147483647) >> 8;
  bmp.write("BM");
  for (const [at, number] of [[2, bmp.length], [10, 54], [14, 40], [18, side], [22, side]]) bmp.writeUInt32LE(number, at);
  bmp.writeUInt16LE(1, 26);
  bmp.writeUInt16LE(24, 28);
  const { sticker } = await emilia.ask("POST /stickers", { data: bmp.toString("base64"), name: "noise" });
  expect((await (await emilia.raw(`GET /images/${sticker}`)).arrayBuffer()).byteLength).toBeLessThanOrEqual(100_000);
});

test("of one that moves it is the first frame, and what is not an image is not one", async () => {
  const moving = (await movingOf(discOf(64, 40, [20, 90, 200]))).toString("base64");
  expect((await emilia.ask("POST /stickers", { data: moving, name: "moves" })).name).toBe("moves");
  await expect(emilia.ask("POST /stickers", { data: btoa("hello"), name: "no" })).rejects.toThrow("cannot be a sticker");
  await expect(emilia.ask("POST /stickers", { data: data(4097, 4096), name: "no" })).rejects.toThrow("it has more pixels than 4096 x 4096");
  await expect(emilia.ask("POST /stickers", {})).rejects.toThrow("missing");
  await expect(emilia.ask("POST /stickers", { data: "", name: "no" })).rejects.toThrow("that file is empty");
  await expect(emilia.ask("POST /images", { data: "" })).rejects.toThrow("that file is empty");
});

test("each person has theirs: nobody else gets one, or its picture, and no channel says it", async () => {
  expect((await emilia.ask("GET /stickers")).map(({ name }) => name)).toEqual(["moves", "noise", "my-wave"]);
  expect(await ana.ask("GET /stickers")).toEqual([]);
  expect((await emilia.ask("GET /agents")).find(({ name }) => name === "emilia").stickers).toHaveLength(3);
  expect((await ana.ask("GET /agents")).find(({ name }) => name === "emilia").stickers).toBeUndefined();
  expect([await imageOf(emilia, wave.sticker), await imageOf(ana, wave.sticker)]).toEqual([200, 404]);
  expect(await emilia.ask("GET /messages")).toEqual([]);
});

test("its name alone sends it, only from who has it, and only who reads that channel sees it or saves it", async () => {
  const { id } = await emilia.ask("POST /messages", { channel: "sales", text: ":my-wave:" });
  expect(last("sales").content).toEqual({ text: ":my-wave:", sticker: wave.sticker, host: "near" });
  expect(await imageOf(ana, wave.sticker)).toBe(404);
  await expect(ana.ask("POST /stickers", { message: id })).rejects.toThrow();
  await ana.ask("POST /messages", { channel: "terminal", text: ":my-wave:" });
  expect(last("terminal").content).toEqual({ text: ":my-wave:", host: "near" });

  const { id: seen } = await emilia.ask("POST /messages", { channel: "terminal", text: ":my-wave:" });
  expect(await imageOf(ana, wave.sticker)).toBe(200);
  expect(await ana.ask("POST /stickers", { message: seen })).toEqual(wave);
  expect(await ana.ask("POST /stickers", { message: seen })).toEqual(wave);
  expect(await ana.ask("GET /stickers")).toEqual([wave]);
  await expect(emilia.ask(`PATCH /messages/${seen}`, { text: "another" })).rejects.toThrow("cannot be changed");
});

test("two with the same name do not get in the way", async () => {
  expect((await emilia.ask("POST /stickers", { data: data(50, 50), name: "my-wave" })).name).toBe("my-wave-2");
  expect((await emilia.ask("GET /stickers")).find(({ name }) => name === "my-wave")).toEqual(wave);
});

test("one is removed only from who removes it, and the messages keep it", async () => {
  const { sticker } = await ana.ask("POST /stickers", { data: data(40, 40), name: "año" });
  await expect(emilia.ask(`DELETE /stickers/${encodeURIComponent("año")}`)).rejects.toThrow("no sticker with that name");
  await ana.ask(`DELETE /stickers/${encodeURIComponent("año")}`);
  expect([await ana.ask("GET /stickers"), createStickers(guri).of("ana"), await imageOf(ana, sticker)]).toEqual([[wave], [wave], 404]);
  await ana.ask(`DELETE /stickers/${wave.name}`);
  expect([await ana.ask("GET /stickers"), await imageOf(ana, wave.sticker)]).toEqual([[], 200]);
  expect(await emilia.ask("GET /stickers")).toContainEqual(wave);
});

test("an agent sees one, and sends the ones of who it talks with, but in a channel only what is already there", async () => {
  await say(guri, ":my-wave:", "guri/emilia");
  expect(lastRead()).toContain("sent a sticker, :my-wave:");
  expect(lastRead()).toContain('"media_type":"image/webp"');
  provider.answers.push([["call", { path: "GET /stickers" }]], ":moves:");
  expect(await say(guri, "send me one", "guri/emilia")).toBe(":moves:");
  expect(lastRead()).toContain(":my-wave: :my-wave-2: :moves:".split(" ").sort()[0]);
  expect(last("guri/emilia").content.sticker).toBe(guri.stickers.of("emilia").find(({ name }) => name === "moves").sticker);

  provider.answers.push([["call", { path: "GET /stickers" }]], ":moves:");
  await say(guri, "@guri send one", "terminal");
  const results = provider.requests.at(-1).messages.at(-1).content.map(({ content }) => content);
  expect(results).toEqual([":my-wave:"]);
  expect(last("terminal").content).toEqual({ text: ":moves:" });
  provider.answers.push(":my-wave:");
  await say(guri, "@guri and that one", "terminal");
  expect(last("terminal").content.sticker).toBe(wave.sticker);
  await settle(guri);
});

test("they are there after the gateway opens again, and their names are completed", () => {
  const app = { me: () => ({ stickers: createStickers(guri).of("emilia") }), commands: () => [], places: () => [] };
  const fits = (text) => wordsFor(app, { text: () => text, before: () => text });
  expect(fits(":my").items.map(({ word }) => word)).toEqual([":my-wave-2:", ":my-wave:"]);
  expect(fits(":my").choosing).toBe(true);
  expect(fits(":my-wave:").choosing).toBe(false);
  expect(fits("a :my").items).toEqual([]);
});
