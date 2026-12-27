/** The plugin telegram, against the one of tests/telegram.js. It never reaches Telegram. */
import { afterEach, expect, test, setSystemTime } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Fatal } from "../../src/guri.js";
import { close, codeFor, createData, createGuri, lastRead, provider, settle, until } from "../setup.js";
import { discOf } from "../stickers.js";
import { openTelegram } from "../telegram.js";

const { format, split } = await import("../../plugins/telegram/telegram.js"); // after setup.js, which is what lets a plugin import guri
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
let telegram;
let guri;
afterEach(async () => {
  await guri?.stop();
  if (guri) close(guri);
  telegram?.close();
  guri = telegram = undefined;
});

/** With the plugin on, and its notices. */
function openOn(key = telegram.token) {
  guri = createGuri(createData());
  guri.notices = [];
  guri.onNotice = (_, text) => guri.notices.push(text);
  guri.saveConfig(guri.config = { ...guri.config, plugins: { telegram: { url: telegram.url } } });
  guri.keys["telegram-bot-token"] = key;
  guri.readPaths();
  guri.bridges.open();
}

const texts = () => telegram.sent().map(({ text }) => text);
const count = (method) => telegram.requests.filter((request) => request.method === method).length;
/** Waits until everything that was written has been read and answered. */
async function readAll() {
  const { update_id: last } = telegram.push({});
  await until(() => telegram.requests.some(({ method, body }) => method === "getUpdates" && body.offset > last));
  await settle(guri);
}
async function linked() {
  telegram = openTelegram();
  openOn();
  telegram.write({ text: `/start ${await codeFor(guri, "telegram")}` });
  await until(() => texts().length === 1);
  await readAll();
  telegram.requests.length = 0;
}

test("without its setting the plugin does nothing", () => {
  telegram = openTelegram();
  guri = createGuri();
  guri.bridges.open();
  expect([...guri.paths.values()].filter(({ plugin }) => plugin === "telegram")).toEqual([]);
  expect(telegram.requests).toEqual([]);
});

test("a person links their account, writes and gets the answer", async () => {
  telegram = openTelegram();
  openOn();
  telegram.write({ text: "/start" });
  telegram.write({ text: "hello" });
  await readAll();
  expect([count("sendMessage"), count("sendChatAction"), provider.requests.length]).toEqual([0, 0, 0]);
  telegram.write({ text: await codeFor(guri, "telegram") });
  await until(() => texts().length === 1);
  expect(texts()[0]).toContain("Here you are emilia now");
  provider.answers = ["**hi** emilia"];
  telegram.write({ text: "hello" });
  await until(() => texts().length === 2);
  expect(telegram.sent()[1]).toMatchObject({ chat_id: "7", text: "hi emilia", entities: [{ type: "bold", offset: 0, length: 2 }], link_preview_options: { is_disabled: true } });
  expect(telegram.requests.find(({ method }) => method === "getUpdates").body.allowed_updates).toEqual(["message"]);
  expect(count("sendChatAction")).toBeGreaterThan(0);
});

test("only what a linked person writes in private reaches a bot", async () => {
  await linked();
  const group = { id: -5, type: "group" };
  telegram.write({ text: "in a group", chat: group });
  telegram.write({ text: "/help", chat: { ...group, type: "supergroup" } });
  telegram.write({ text: "a program", from: { id: 7, is_bot: true } });
  telegram.write({ text: "a stranger" }, 8);
  telegram.write({ text: "a stranger", forward_origin: { type: "user" } }, 8);
  telegram.write({ photo: [{ file_id: "one", width: 1, height: 1 }] }, 8);
  telegram.push({ edited_message: { message_id: 1, from: { id: 7 }, chat: { id: 7, type: "private" }, text: "edited" } });
  telegram.push({ channel_post: { message_id: 1, chat: { id: 7, type: "channel" }, text: "a channel" } });
  await readAll();
  expect([texts(), provider.requests, count("getFile")]).toEqual([[], [], 0]);

  for (const field of [{ forward_origin: { type: "user" } }, { via_bot: { id: 9 } }]) telegram.write({ text: "/clear", ...field });
  telegram.write({ voice: {}, caption: "listen" });
  await readAll();
  expect(texts()).toEqual([expect.stringContaining("forwarded"), expect.stringContaining("forwarded"), "I can only read text, photos and stickers here."]);
  expect([provider.requests, guri.agent("guri").model]).toEqual([[], "sonnet"]);
});

test("a forwarded code links nobody", async () => {
  telegram = openTelegram();
  openOn();
  telegram.write({ text: await codeFor(guri, "telegram"), forward_origin: { type: "user" } }, 8);
  await readAll();
  expect(guri.bridges.read().links).toEqual([]);
});

test("a photo arrives with its text, in the biggest size", async () => {
  await linked();
  telegram.files.set("big", Buffer.from(PIXEL, "base64"));
  telegram.write({ caption: "look", photo: [{ file_id: "small", width: 1, height: 1 }, { file_id: "big", width: 9, height: 9 }, { file_id: "huge", width: 99, height: 99, file_size: 30_000_000 }] });
  await until(() => texts().length);
  expect(lastRead()).toContain("look");
  expect(lastRead()).toContain('"media_type":"image/jpeg"');
});

test("a sticker arrives as one, and the one of a bot goes as one, or as its name if Telegram does not take it", async () => {
  await linked();
  const { name } = guri.stickers.add("emilia", "moon", await guri.stickers.keep(discOf(40, 80).toString("base64")));
  telegram.files.set("disc", discOf(90, 90, [20, 120, 200]));
  provider.answers.push(`:${name}:`, `:${name}:`);
  telegram.write({ sticker: { file_id: "disc", emoji: "👋", width: 512, height: 512, is_animated: false, is_video: false } });
  await readAll();
  const [asked] = guri.find("a.name = 'emilia' AND m.content ->> '$.text' = ':👋:'");
  expect(asked.content.sticker).toMatch(/\.webp$/);
  expect(lastRead()).toContain('"media_type":"image/webp"');
  expect([count("sendSticker"), texts()]).toEqual([1, []]);

  telegram.fail = ({ method }) => method === "sendSticker" ? { error_code: 400, description: "Bad Request: no" } : undefined;
  telegram.write({ sticker: { file_id: "moves", is_animated: true, thumbnail: { file_id: "disc" } } });
  await readAll();
  expect(guri.find("m.content ->> '$.text' = ':sticker:'")).toHaveLength(1);
  expect(texts()).toEqual([":moon:"]);
});

test("a message that Telegram gives twice is answered once", async () => {
  await linked();
  let failed = false;
  telegram.fail = ({ method }) => {
    if (failed || method !== "getUpdates") return undefined;
    failed = true;
    return { error_code: 500, description: "Internal" };
  };
  const { update_id: last } = telegram.write({ text: "hello" });
  await until(() => telegram.requests.filter(({ method, body, done }) => method === "getUpdates" && !body.offset && done).length === 1);
  await until(() => telegram.requests.some(({ method, body }) => method === "getUpdates" && body.offset > last));
  await settle(guri);
  expect(texts()).toEqual(["ok"]);
});

test("a long answer goes in parts, and one that fails does not repeat the ones before", async () => {
  await linked();
  const long = `${"a".repeat(4_000)}\n${"b".repeat(4_000)}\n${"c".repeat(100)}`;
  let tries = 0;
  telegram.fail = ({ method }) => method === "sendMessage" && ++tries === 2 ? { error_code: 500, description: "Internal" } : undefined;
  provider.answers = [long];
  telegram.write({ text: "hello" });
  await until(() => texts().length === 3);
  expect(texts().join("\n")).toBe(long);
  expect(guri.notices.at(-1)).toContain("Internal (500)");
});

test("it waits for as long as Telegram says", async () => {
  await linked();
  let tries = 0;
  telegram.fail = ({ method }) => method === "sendMessage" && ++tries === 1 ? { error_code: 429, description: "Too Many Requests", parameters: { retry_after: 1 } } : undefined;
  telegram.write({ text: "hello" });
  await until(() => texts().length === 1);
  const [first, second] = telegram.requests.filter(({ method }) => method === "sendMessage");
  expect(second.at - first.at).toBeGreaterThan(950);
});

test("a format that Telegram does not take is sent as it is, and an answer to who blocked the bot is left", async () => {
  await linked();
  telegram.fail = ({ method, body }) => method === "sendMessage" && body.entities?.length ? { error_code: 400, description: "Bad Request: entities" } : undefined;
  provider.answers = ["**hi**", "blocked", "back"];
  telegram.write({ text: "one" });
  await until(() => texts().length === 1);
  expect(texts()).toEqual(["**hi**"]);
  telegram.fail = ({ method, body }) => method === "sendMessage" && body.text === "blocked" ? { error_code: 403, description: "Forbidden: bot was blocked by the user" } : undefined;
  telegram.write({ text: "two" });
  await until(() => guri.find("m.content ->> '$.failed'").some(({ content }) => content.text.includes("blocked by the user")));
  telegram.write({ text: "three" });
  await until(() => texts().length === 2);
  expect(texts().at(-1)).toBe("back");
});

test("the token is in no notice, log, message or file, whatever fails", async () => {
  const logged = [];
  const { error } = console;
  console.error = (...parts) => logged.push(parts.join(" "));
  try {
    await linked();
    telegram.fail = ({ method }) => method === "getFile" ? { error_code: 500, description: `failed /bot${telegram.token}/getFile` } : undefined;
    telegram.write({ photo: [{ file_id: "one", width: 1, height: 1 }] });
    await until(() => texts().length);
    expect(texts()[0]).toContain("I could not read the image");
    const said = texts();
    telegram.close(); // so fetch fails, with the address in its error
    await until(() => guri.notices.some((text) => text.includes("Telegram does not answer")));
    const files = readdirSync(guri.dir, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => readFileSync(join(one.parentPath, one.name), "latin1"));
    expect(JSON.stringify([guri.notices, logged, said, files])).not.toContain("SECRET-token");
  } finally { console.error = error; }
});

test("a wrong token stops it with a clear notice, and one that is missing too", async () => {
  telegram = openTelegram();
  openOn("wrong");
  await until(() => guri.notices.length);
  expect(guri.notices).toEqual(["telegram is off until the gateway opens again: Telegram rejected the token. Open the gateway again with --key to change it"]);
  await guri.stop();
  close(guri);
  openOn("");
  await until(() => guri.notices.length);
  expect(guri.notices[0]).toContain("the token is missing");
  const lost = await guri.call("bridge/telegram/send", { to: "7", text: "hello" }).catch((error) => error);
  expect(lost).not.toBeInstanceOf(Fatal); // so the answer waits for the token
});

test("the gateway closes at once while it waits for messages", async () => {
  await linked();
  const before = Date.now();
  await guri.stop();
  expect(Date.now() - before).toBeLessThan(500);
});

test("a text is cut in parts that Telegram takes, without breaking an emoji", () => {
  expect(split("")).toEqual([]);
  expect(split("a".repeat(4_096))).toHaveLength(1);
  const emojis = `a${"😀".repeat(5_000)}`;
  expect(split(emojis).join("")).toBe(emojis);
  for (const part of split(emojis)) expect([part.length <= 4_096, part.isWellFormed()]).toEqual([true, true]);
  expect(split(`${"a".repeat(3_000)} ${"b".repeat(3_000)}`).map((part) => part.length)).toEqual([3_000, 3_000]);
});

test("the format is apart from the text, so no character breaks it", () => {
  expect(format("😀 **bold** and `a*b_c`\n```js\n1 < 2\n```")).toEqual({
    text: "😀 bold and a*b_c\n1 < 2",
    entities: [{ type: "bold", offset: 3, length: 4 }, { type: "code", offset: 12, length: 5 }, { type: "pre", offset: 18, length: 5 }],
  });
  for (const text of ["_a* [b](c) <d> \\ & `", "**", "** a **", "```\n```", "2 ** 3 ** 4"]) expect(format(text)).toEqual({ text, entities: [] });
});

test("it takes what no screen has seen to who asked for it", async () => {
  await linked();
  guri.attention.away.open();
  guri.call("PUT /agents/:name/away", { bridge: "telegram" }, { person: "emilia" });
  guri.send("@emilia look", { channel: "terminal", author: "ana" });
  setSystemTime(new Date(Date.now() + 11_000));
  guri.attention.away.attend();
  setSystemTime();
  await until(() => texts().length === 1);
  expect(telegram.sent()).toMatchObject([{ chat_id: "7", text: "ana named you in #terminal" }]);
});
