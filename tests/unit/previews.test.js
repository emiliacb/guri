/** What an address of a page shows. Nothing here goes to the network. */
import { afterAll, expect, test } from "bun:test";
import { join } from "node:path";
import { isPublic } from "../../plugins/previews/open.js";
import { pictureOf } from "../../plugins/previews/picture.js";
import { createReader } from "../../plugins/previews/previews.js";
import { saidBy } from "../../plugins/previews/tags.js";
import { createPreviews, partsOf } from "../../src/previews.js";
import { parseMarkdown, plainText } from "../../src/markdown.js";
import "../../src/plugins.js"; // what makes "guri/ui" be there
import { FILES, asked, at, network, site } from "../previews.js";
import { addPlugin, client, createGateway } from "../setup.js";
import pages from "../previews/pages.json";

const guri = createGateway();
afterAll(() => { site.stop(true); guri.close(); });

const PUBLIC = "93.184.215.14";
const reader = () => createReader(network);

test("the addresses of this computer and of a private network are not on the internet, however they are written", () => {
  for (const address of ["127.0.0.1", "127.9.9.9", "0.0.0.0", "10.0.0.7", "100.64.0.1", "172.16.0.7", "172.31.255.255", "192.168.0.7", "169.254.169.254", "168.63.129.16", "198.18.0.1", "224.0.0.1", "255.255.255.255",
    "::1", "::", "fd00::7", "fe80::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:8.8.8.8", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:db8::1", "localhost", ""]) expect([address, isPublic(address)]).toEqual([address, false]);
  for (const address of [PUBLIC, "8.8.8.8", "172.32.0.1", "2606:4700::1111"]) expect([address, isPublic(address)]).toEqual([address, true]);
});

test("the neighbours of this computer are not on the internet, also with addresses that are", () => {
  const interfaces = { en0: [{ address: "93.184.215.20", cidr: "93.184.215.20/24", family: "IPv4" }, { address: "2606:4700:1:2::5", cidr: "2606:4700:1:2::5/64", family: "IPv6" }], tun0: [{ address: "8.8.4.4", cidr: null, family: "IPv4" }] };
  expect([PUBLIC, "93.184.216.14", "2606:4700:1:2::9", "2606:4700:1:3::9", "8.8.4.4", "8.8.8.8"].map((address) => isPublic(address, interfaces))).toEqual([false, true, false, true, false, true]);
});

test("a site that sends the worst that it can does not stop the gateway", async () => {
  const PAGE = 512 * 1024;
  const soon = async (does) => {
    const start = process.cpuUsage(); // and not the time of what else runs there
    await does();
    const { user, system } = process.cpuUsage(start);
    expect(user + system).toBeLessThan(500_000);
  };
  for (const size of [200_000, 1_000_000, 10_000_000]) await soon(() => expect(pictureOf("image/svg+xml", Buffer.from("<svg ".repeat(size / 5)), 100)).rejects.toThrow("not a picture"));
  for (const root of [' width="', " viewBox='1 ", " width=\"1".padEnd(1_000), " ".repeat(1_000)]) await soon(() => pictureOf("image/svg+xml", Buffer.from(`<svg${root.repeat(1_000_000 / root.length)}>`), 100));
  for (const part of ["<meta ", "<meta charset=", "<title>&amp;", "&amp;", "<!--", "<meta property=og:title content='&#65;", "<meta name=a content='&amp;&lt;'>", " ".repeat(100), "<title>"]) {
    for (const start of ["", "<title>", "<meta property=og:title content='"]) await soon(() => saidBy({ address: "https://a.example/", type: "text/html", body: Buffer.from((start + part.repeat(PAGE / part.length)).slice(0, PAGE)) }));
  }
});

test("what is inside is never asked: by its number, by its name, after a redirect, or for the picture of a card", async () => {
  const read = createReader({ find: network.find });
  asked.length = 0;
  for (const address of [at("/card/16-9.png"), at("/card/16-9.png", "127.0.0.1"), at("/", "localhost"), at("/", "2130706433"), at("/", "0x7f.1"), at("/", "[::1]"), at("/", "[::ffff:127.0.0.1]"), "file:///etc/hosts", "ftp://garden.example/", "nothing", `http://me:secret@garden.example:${site.port}/card/16-9.png`]) {
    expect([address, await read(address)]).toEqual([address, null]);
  }
  expect(asked).toEqual([]);

  const other = reader();
  for (const path of ["/moved-inside", "/moved-number", "/moved-file", "/around"]) expect([path, await other(at(path))]).toEqual([path, null]);
  const card = await other(at("/inside"));
  expect([card.title, card.picture]).toEqual(["Tomatoes", undefined]);
  expect(asked.filter(({ host }) => !host.startsWith("garden.example"))).toEqual([]);
});

test("a name is resolved once for each connection, so it cannot be another one after it was looked at", async () => {
  let times = 0;
  const read = createReader({ ...network, find: async () => [{ address: times++ ? "127.0.0.2" : "127.0.0.1", family: 4 }] });
  expect((await read(at("/card/none.png"))).title).toBe("Tomatoes");
  expect(await createReader({ ...network, find: async () => [{ address: "127.0.0.1", family: 4 }, { address: "10.0.0.7", family: 4 }] })(at("/card/16-9.png"))).toBeNull();
});

test("a card has its picture small and made again, and who reads it says nothing of itself", async () => {
  asked.length = 0;
  const read = reader();
  const { picture, ...card } = await read(at("/moved"));
  expect(card).toEqual({ title: "Tomatoes", text: "in a pot", isVideo: false });
  expect(picture.type).toBe("image/webp");
  expect(await new Bun.Image(Buffer.from(picture.data, "base64")).metadata()).toMatchObject({ width: picture.width, height: picture.height, format: "webp" });
  expect(asked.every(({ cookie, referer }) => !cookie && !referer)).toBe(true);
  const before = asked.length;
  await Promise.all([read(at("/moved")), read(at("/moved"))]);
  expect(asked.length).toBe(before);
  expect((await read(at("/video"))).isVideo).toBe(true);
});

test("a picture of any kind keeps its proportions", async () => {
  const read = reader();
  for (const name of ["16-9.png", "9-16.png", "wide.png", "tall.png", "dot.png", "moving.gif", "still.webp", ...(process.platform === "darwin" ? ["still.avif"] : [])]) {
    const { width, height } = await new Bun.Image(await Bun.file(join(FILES, name)).bytes()).metadata();
    const { isPicture, picture } = await read(at(`/file/${name}`));
    expect([name, isPicture, picture.type]).toEqual([name, true, name.endsWith(".gif") ? "image/gif" : "image/webp"]);
    expect(Math.max(picture.width, picture.height)).toBeLessThanOrEqual(1280);
    expect(Math.abs(picture.width - picture.height * width / height)).toBeLessThanOrEqual(Math.max(1, width / height));
  }
  if (process.platform !== "darwin") { // only the system of a Mac makes one of AVIF small
    const bytes = Buffer.from(await Bun.file(join(FILES, "still.avif")).bytes());
    expect((await read(at("/file/still.avif"))).picture).toEqual({ type: "image/avif", data: bytes.toString("base64") });
    const size = bytes.indexOf("ispe") + 8;
    const wide = Buffer.from(bytes);
    wide.writeUInt32BE(1_000_000, size);
    for (const one of [Buffer.concat([bytes, Buffer.alloc(1024 * 1024)]), wide, bytes.subarray(0, size), bytes.subarray(0, size + 4)]) await expect(pictureOf("image/avif", one, 1280)).rejects.toThrow();
  }
  expect((await read(at("/file/letters.svg"))).picture).toMatchObject({ type: "image/svg+xml", width: 120, height: 63 });
  expect((await read(at("/card/letters.svg"))).picture.type).toBe("image/svg+xml");
});

test("a GIF of an address goes as it is, with a still picture, and one of a card or a heavy one is still", async () => {
  const read = reader();
  const bytes = Buffer.from(await Bun.file(join(FILES, "moving.gif")).bytes());
  const { picture } = await read(at("/file/moving.gif"));
  expect([picture.type, picture.data]).toEqual(["image/gif", bytes.toString("base64")]);
  expect(await new Bun.Image(Buffer.from(picture.still, "base64")).metadata()).toMatchObject({ width: picture.width, height: picture.height, format: "webp" });
  expect((await read(at("/card/moving.gif"))).picture.type).toBe("image/webp");
  expect((await read(at("/file/16-9.png"))).picture.still).toBeUndefined();
  const heavy = Buffer.concat([bytes, Buffer.alloc(4 * 1024 * 1024)]);
  expect((await pictureOf("image/gif", heavy, 1280, true)).type).toBe("image/webp");
});

test("the cards that are kept are also bound by their size, and the oldest ones go first", async () => {
  const read = reader();
  const times = () => asked.filter(({ path }) => path === "/heavy.gif").length;
  asked.length = 0;
  for (let i = 0; i < 13; i++) expect((await read(at(`/heavy.gif?${i}`))).picture.type).toBe("image/gif");
  await read(at("/heavy.gif?12"));
  await read(at("/heavy.gif?3"));
  expect(times()).toBe(13);
  await read(at("/heavy.gif?0"));
  expect(times()).toBe(14);
});

test("an address of a video says that it can be played, and a page that has one does not", async () => {
  const read = reader();
  expect(await read(at("/file/clip.webm"))).toEqual({ title: at("/file/clip.webm"), isVideo: true, plays: true });
  expect((await read(at("/video"))).plays).toBeUndefined();
  expect((await read(at("/paper"))).plays).toBeUndefined();
});

test("what is too large, too slow, broken or not there is a link, and a card without its picture is still a card", async () => {
  const read = reader();
  for (const path of ["/heavy.png", "/file/huge.png", "/not-a-picture.png", "/nowhere"]) expect([path, await read(at(path))]).toEqual([path, null]);
  expect(await read(at("/", "gone.example"))).toBeNull();
  expect(await read(at("/card/huge.png"))).toMatchObject({ title: "Tomatoes", picture: undefined });
  expect(await read(at("/long"))).toMatchObject({ title: "Tomatoes", text: undefined });
  expect((await read(at("/paper"))).title).toBe(at("/paper"));
  const start = performance.now();
  expect(await read(at("/slow"))).toBeNull();
  expect(performance.now() - start).toBeLessThan(5_000);
}, 10_000);

test("what a page says of itself is only text", () => {
  for (const { name, type, body, base64, card } of pages) {
    const { title = "https://garden.example/notes/tomatoes", text, image, isVideo } = saidBy({ address: "https://garden.example/notes/tomatoes", type, body: Buffer.from(base64 ?? body, base64 ? "base64" : "utf8") });
    expect({ name, title, text, image, isVideo }).toEqual({ name, text: undefined, image: undefined, ...card });
  }
});

test("a person asks the gateway, which asks the plugin, and without the plugin there is nothing", async () => {
  const me = await client(guri).login("emilia");
  const ask = (address) => me.ask(`GET /preview?of=${encodeURIComponent(address)}`);
  expect(await ask("http://127.0.0.1/")).toEqual({ card: null });
  expect(await client(guri).status("GET /preview?of=x")).toBe(401);
  addPlugin(guri.dir, "previews", "export const read = ({ of }, { person }) => ({ card: { title: person + ' ' + of } });", { "preview/read": { function: "read", previews: true, help: "x" } });
  guri.readPaths();
  expect(await ask("http://garden.example/?a=1&b=2")).toEqual({ card: { title: "emilia http://garden.example/?a=1&b=2" } });
});

test("a screen asks for each address once, and an answer that fails is a link", async () => {
  const calls = [];
  let changes = 0;
  const app = { call: async (_, { of }) => { calls.push(of); if (of.endsWith("wrong")) throw new Error("no"); return { card: of.endsWith("none") ? null : { title: of } }; } };
  const previews = createPreviews(app, { onChange: () => changes++, prepare: (address, card) => ({ ...card, ready: true }) });
  expect(previews.known("https://a.example/")).toBeUndefined();
  expect(await Promise.all(["https://a.example/", "https://a.example/", "https://a.example/none", "https://a.example/wrong", "mailto:a@b.c"].map(previews.ask))).toEqual([{ title: "https://a.example/", ready: true }, { title: "https://a.example/", ready: true }, null, null, null]);
  expect([calls.length, changes, previews.known("https://a.example/wrong")]).toEqual([3, 4, null]);
});

test("the terminal says what an address of a page is called, with the address, and an address alone is not a link", async () => {
  const { headingsAt, markdownRows } = await import("../../plugins/tui/markdown.js");
  const text = "- ![the pot](https://a.example/c) https://a.example/b\n\n# ![gone](https://a.example/d)";
  const rows = (titleOf) => markdownRows(text, 80, false, titleOf).map(Bun.stripANSI);
  const titleOf = (address) => address.endsWith("c") ? "Tomatoes" : undefined;
  expect(rows(titleOf)).toEqual(["• Tomatoes (https://a.example/c) https://a.example/b", "", "gone (https://a.example/d)"]);
  expect(rows()[0]).toBe("• the pot (https://a.example/c) https://a.example/b");
  expect(headingsAt(text, 80, titleOf)).toEqual([2]);
});

test("a message that is cut anywhere never has a preview of half of an address, and its words are what a quote says", () => {
  const text = "see ![the pot](https://a.example/c?of=1) and [text](https://a.example/d_(e)) https://a.example/b";
  const seen = Array.from(text, (_, i) => partsOf(parseMarkdown(text.slice(0, i + 1))[0].spans).flatMap(({ address }) => address ?? []));
  expect([...new Set(seen.flat())]).toEqual(["https://a.example/c?of=1"]);
  expect(plainText(text)).toBe("see the pot and text https://a.example/b");
  expect(plainText("![](https://a.example/c) [x](other)")).toBe("https://a.example/c [x](other)");
});

test("the terminal has in a message the title of a preview, and an address alone is still a link", async () => {
  const { markdownRows } = await import("../../plugins/tui/markdown.js");
  const [row] = markdownRows("![the pot](https://a.example/c) https://a.example/b", 80, false, () => "Tomatoes", true);
  expect(Bun.stripANSI(row)).toBe("Tomatoes (https://a.example/c) https://a.example/b");
  expect(row).toContain("\x1b[1mhttps://a.example/b");
});

test("only ![words](address) is a preview, and an address alone is known as one", () => {
  const [{ spans }] = parseMarkdown("see https://a.example/b and ![the **red** one](https://a.example/c) [text](https://a.example/d) <https://a.example/e>");
  expect(spans.filter(({ bare }) => bare).map(({ text }) => text)).toEqual(["https://a.example/b"]);
  expect(partsOf(spans).map(({ address, spans }) => [address, spans.map(({ text }) => text).join("")])).toEqual([
    [undefined, "see https://a.example/b and "], ["https://a.example/c", "the red one"], [undefined, " text https://a.example/e"]]);
  expect(spans.filter(({ href, bare, preview }) => href && !bare && !preview).map(({ href }) => href)).toEqual(["https://a.example/d", "https://a.example/e"]);
});
