/**
 * The stickers: pictures with nothing behind, which are sent alone. A message with one has the file in `sticker`, and its text is the
 * name between colons, like :wave:, so what cannot show it still says which one it is. Whoever writes only that sends the sticker, from
 * any screen or bridge.
 *
 * Each person has theirs, which nobody else sees until they send one. They are messages without a text, as {"sticker": "...", "name":
 * "wave"}, so no screen shows them in a channel.
 */
import { deflateSync, inflateSync } from "node:zlib";
import { EMPTY, Fatal } from "./db.js";
import { saveImage } from "./gateway.js";

const SIDE = 512; // pixels. With MAX_BYTES, what the services that have stickers take
const MAX_BYTES = 100_000;
export const MAX_SIDE = 4096; // pixels of a square picture. A small file can say that it has many more, and each one takes 4 bytes of memory
const ONLY = /^:([^\s:]{1,30}):$/u;

/** What a person can write between the colons. */
export const nameOf = (text) => [...String(text ?? "").toLowerCase().replace(/[\s:]+/g, " ").trim()].slice(0, 24).join("").trim().replaceAll(" ", "-") || "sticker";

/** Only the first frame of a WebP that moves, which Bun does not read. */
export function stillOf(bytes) {
  const file = Buffer.from(bytes);
  if (file.toString("latin1", 8, 16) !== "WEBPVP8X" || !(file[20] & 2)) return file;
  let at = 12;
  while (at + 8 <= file.length && file.toString("latin1", at, at + 4) !== "ANMF") at += 8 + file.readUInt32LE(at + 4) + file.readUInt32LE(at + 4) % 2;
  if (at + 24 > file.length) throw new Error("it has no frames");
  const head = Buffer.from("RIFF    WEBPVP8X\n\0\0\0\x10\0\0\0", "latin1");
  const still = Buffer.concat([head, file.subarray(at + 14, at + 20), file.subarray(at + 24, at + 8 + file.readUInt32LE(at + 4))]);
  still.writeUInt32LE(still.length - 8, 4);
  return still;
}

/** The pixels of an image: before each row a 0, as a PNG has the ones that are written as they are, and then 8 bits of red, green, blue and alpha for each one, as Bun writes every PNG. */
export async function readPixels(image) {
  const png = Buffer.from(await image.png().bytes());
  const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  const parts = [];
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) if (png.toString("latin1", at + 4, at + 8) === "IDAT") parts.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  const pixels = inflateSync(Buffer.concat(parts));
  const row = width * 4 + 1;
  let over = Buffer.alloc(row); // each row is written from the one over it
  for (let y = 0; y < height; y++) {
    const line = pixels.subarray(y * row, (y + 1) * row);
    for (let x = 1; x < row; x++) {
      const [a, b, c] = [x > 4 ? line[x - 4] : 0, over[x], x > 4 ? over[x - 4] : 0];
      const [pa, pb, pc] = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)];
      line[x] += [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][line[0]];
    }
    line[0] = 0;
    over = line;
  }
  return { width, height, pixels };
}

/** The image that has these pixels. */
export function imageOf(width, height, pixels) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(Bun.hash.crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 6, 0, 0, 0]);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  return new Bun.Image(Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", head), chunk("IDAT", deflateSync(pixels)), chunk("IEND", Buffer.alloc(0))]));
}

/** Makes a picture as tall as SIDE, with nothing over it and below it. Bun cannot. */
async function padded(image) {
  const { width, height, pixels } = await readPixels(image);
  const empty = (rows) => Buffer.alloc(rows * (width * 4 + 1));
  const above = Math.floor((SIDE - height) / 2);
  return imageOf(width, SIDE, Buffer.concat([empty(above), pixels, empty(SIDE - height - above)]));
}

/** @returns {Promise<Uint8Array>} any image as a WebP of SIDE by SIDE */
async function stickerOf(data) {
  const image = new Bun.Image(stillOf(Buffer.from(data, "base64")), { maxPixels: MAX_SIDE ** 2 });
  const { width, height } = await image.metadata();
  const scale = SIDE / Math.max(width, height);
  const [w, h] = [width, height].map((side) => Math.max(1, Math.round(side * scale)));
  const tall = await padded(image.resize(w, h, { fit: "fill" }));
  const square = w === SIDE ? tall : (await padded(tall.rotate(90))).rotate(270);
  const png = await square.png().bytes();
  for (const quality of [85, 60, 30, 5]) {
    const bytes = await new Bun.Image(png).webp({ quality }).bytes();
    if (bytes.length <= MAX_BYTES) return bytes;
  }
  throw new Error("it has too much in it");
}

/** @param {import("./guri.js").Guri} guri */
export function createStickers(guri) {
  const known = new Map(); // by person, their stickers

  /** @returns {{ name: string, sticker: string }[]} the ones of a person, the newest first */
  function of(person) {
    if (!known.has(person)) known.set(person, guri.find("a.name = ? AND m.content ->> '$.name' IS NOT NULL AND m.content ->> '$.sticker' IS NOT NULL AND m.content ->> '$.text' IS NULL", person).map(({ content: { name, sticker } }) => ({ name, sticker })).reverse());
    return known.get(person);
  }

  /** The ones that a bot can send in a channel, by their name: what everybody there can already see, and in a private conversation also the ones of that person. */
  function usable(bot, channel) {
    const places = guri.visible(bot, guri.channelPath(channel));
    const people = guri.chats.placesOf(channel).map((place) => guri.pair(place)?.find(({ model }) => !model)?.name);
    const mine = people[0] && people.every((name) => name === people[0]) ? of(people[0]) : [];
    const sent = guri.find("m.content ->> '$.sticker' IS NOT NULL AND m.content ->> '$.text' IS NOT NULL").filter(({ path }) => places.includes(path));
    return new Map([...sent.map(({ content: { text, sticker } }) => [text.match(ONLY)[1], sticker]), ...mine.map(({ name, sticker }) => [name, sticker])]);
  }

  return {
    of,
    usable,
    has: (person, sticker) => of(person).some((one) => one.sticker === sticker),

    /** The sticker that a message only names, if who wrote it has it. */
    named({ id, channel, author, content }) {
      const [, name] = content.text?.match(ONLY) ?? [];
      if (!name || id || content.sticker || content.system || content.quiet || content.first) return content.sticker;
      return guri.agent(author).model ? usable(author, channel).get(name) : of(author).find((one) => one.name === name)?.sticker;
    },

    /** Saves the file of one. @param {string} data in base64 @returns {Promise<string>} its name in the folder of the images */
    async keep(data) {
      const bytes = await stickerOf(data).catch(({ code, message }) => { throw new Fatal(`that image cannot be a sticker: ${code === "ERR_IMAGE_TOO_MANY_PIXELS" ? `it has more pixels than ${MAX_SIDE} x ${MAX_SIDE}` : message}`, 400); });
      return saveImage(guri.images, bytes, "webp");
    },

    /** Gives one to a person, with another name if they have one with that. @returns {{ name: string, sticker: string }} */
    add(person, wanted, sticker) {
      const mine = of(person);
      const same = mine.find((one) => one.sticker === sticker);
      if (same) return same;
      const name = nameOf(wanted);
      const names = [name, ...mine.map((_, i) => `${name}-${i + 2}`)];
      const one = { name: names.find((free) => mine.every((other) => other.name !== free)), sticker };
      const bot = guri.agents().find(({ model }) => model)?.name ?? person;
      guri.save({ channel: guri.channelId(guri.pathOf(`@${bot}`, person)), author: person, content: one }); // a private channel of theirs, though nobody reads it there
      known.set(person, [one, ...mine]);
      guri.onChange();
      return one;
    },

    /** Its file stays, because messages can have it. */
    remove(person, name) {
      const message = guri.find("a.name = ? AND m.content ->> '$.name' IS NOT NULL AND m.content ->> '$.sticker' IS NOT NULL AND m.content ->> '$.text' IS NULL", person).find(({ content }) => content.name === name);
      if (!message) throw new Fatal("you have no sticker with that name", 404);
      guri.alter(message.id, { sticker: null, name: null });
      known.delete(person);
      guri.onChange();
    },
  };
}

/**
 * @param {import("./guri.js").Guri} guri
 * @param {(id: any, who: any) => import("./guri.js").Message} messageOf a message that who asks can read
 */
export const stickersPaths = (guri, messageOf) => ({
  "GET /stickers": {
    by: "guest bot", help: "your stickers. A message that is only the name of one between colons, like :wave:, sends it",
    call: "{}: the stickers that you can send here. To send one, answer only with its name between colons, like :wave:.",
    run: (_, { tool, bot, person, channel }) => tool ? [...guri.stickers.usable(bot, channel).keys()].map((name) => `:${name}:`).join(" ") || "There are none." : guri.stickers.of(person),
  },
  "POST /stickers": {
    by: "guest", params: ["data?", "name?", "message?"], help: "add a sticker to yours: an image, in base64, with the name that you give it, or the one of a message that you can read, by its id",
    async run({ data, name, message }, who) {
      if (!data && !message) throw new Fatal(data === "" ? EMPTY : '"data" or "message" is missing', 400);
      if (data) return guri.stickers.add(who.person, name, await guri.stickers.keep(String(data)));
      const { text, sticker } = messageOf(message, who).content;
      if (!sticker) throw new Fatal("that message has no sticker", 400);
      return guri.stickers.add(who.person, name ?? text.match(ONLY)[1], sticker);
    },
  },
  "DELETE /stickers/:name": {
    by: "guest", params: ["name"], help: "take a sticker away from yours. The messages that have it keep it",
    run({ name }, { person }) {
      guri.stickers.remove(person, name);
      return {};
    },
  },
});
