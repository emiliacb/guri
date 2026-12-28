/** The images that a message has, in the page. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, has, login, open, opens, press, settled, value } = createBrowser(guri);
const NAME = "0123456789abcdef.jpg";
const boxOf = (selector) => value(`(({ width, height, top }) => ({ width, height, top }))(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`);

setDefaultTimeout(20_000);
beforeAll(async () => {
  guri.create("sales", "emilia");
  await open();
  await login();
  const made = await value('(async () => { const canvas = new OffscreenCanvas(1200, 400); canvas.getContext("2d").fillRect(0, 0, 900, 400); return new Uint8Array(await (await canvas.convertToBlob({ type: "image/jpeg" })).arrayBuffer()).toBase64(); })()');
  mkdirSync(guri.images, { recursive: true });
  writeFileSync(join(guri.images, NAME), Buffer.from(made, "base64"));
  guri.send(`look at **this** [image ${NAME}] and this`, { channel: guri.channelId("sales"), author: "emilia" });
}, 30_000);
afterAll(close);

test("an image has its place before it arrives, and nothing moves when it does", async () => {
  await value('{ const real = fetch; window.fetch = async (...given) => { if (String(given[0]).startsWith("/images/")) await new Promise((done) => { window.arrives = done; }); return real(...given); }; }');
  await click("#left .channel .open", "sales");
  await opens("#sales");
  await until(() => value("Boolean(window.arrives)"), "it is asked for");
  const tall = () => value('document.querySelector("#scroll").scrollHeight');
  const [before, after, height] = [await boxOf("#thread .picture"), await boxOf("#thread .picture + p"), await tall()];
  expect([before.width, before.height]).toEqual([420, 140]);
  expect(await value('getComputedStyle(document.querySelector("#thread .picture img")).opacity')).toBe("0");
  await value("window.arrives()");
  await until(() => value('document.querySelector("#thread .picture img").naturalWidth === 1200'), "it is there");
  expect([await boxOf("#thread .picture"), await boxOf("#thread .picture + p"), await tall()]).toEqual([before, after, height]);
  expect(await value('[document.querySelector("#thread .picture img").alt, getComputedStyle(document.querySelector("#thread .picture")).borderRadius, document.querySelector("#thread .text").innerText.replace(/\\s+/g, " ")].join("|")')).toBe("An image|21px|look at this and this");
  expect(await value('getComputedStyle(document.querySelector("#thread .picture img")).opacity')).toBe("1");
  expect(errors).toEqual([]);
});

test("one that is pasted is drawn when it is sent", async () => {
  await value('(async () => { const files = new DataTransfer(); files.items.add(new File([await ((canvas) => { canvas.getContext("2d").fillRect(0, 0, 90, 30); return canvas.convertToBlob(); })(new OffscreenCanvas(90, 30))], "a.png", { type: "image/png" })); const field = document.querySelector("#field"); field.focus(); field.dispatchEvent(new ClipboardEvent("paste", { clipboardData: files, bubbles: true, cancelable: true })); })()');
  await until(() => value('document.querySelector("#field").value.includes("[image")'), "it is in the field");
  await press("Enter", "\r");
  await until(() => value('Boolean(window.arrives) && document.querySelectorAll("#thread .picture").length === 2'), "it is in the thread");
  await value("window.arrives()");
  await until(() => value('[...document.querySelectorAll("#thread .picture img")].at(-1).naturalWidth === 90'), "it is seen");
});

test("one that is wider than a phone is as wide as the text", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 1, mobile: false });
  await settled();
  const [picture, text] = [await boxOf("#thread .picture"), await boxOf("#thread .text")];
  expect(picture.width).toBe(text.width);
  expect(picture.height).toBeCloseTo(text.width / 3, 0);
  await cdp("Emulation.clearDeviceMetricsOverride");
});

test("one that cannot be read is its name", async () => {
  await value('{ const real = fetch; window.fetch = async (...given) => String(given[0]).startsWith("/images/") ? new Response("", { status: 404 }) : real(...given); }');
  await value(`import("/plugins/wui/images.js").then(({ pictureNode }) => { const node = pictureNode({ state: {} }, "fedcba9876543210.jpg", [9, 9]); document.querySelector("#thread").append(node); })`);
  await has("#thread p", "[image fedcba9876543210.jpg]");
});

test("the ones that were seen long ago do not stay in the memory", async () => {
  const asked = await value(`import("/plugins/wui/images.js").then(async ({ addressOf }) => {
    const names = [];
    window.fetch = async (path) => (names.push(path), new Response("a picture"));
    const alive = new Set();
    const [create, revoke] = [URL.createObjectURL, URL.revokeObjectURL];
    URL.createObjectURL = (blob) => { const made = create(blob); alive.add(made); return made; };
    URL.revokeObjectURL = (address) => { alive.delete(address); revoke(address); };
    for (let i = 0; i < 300; i++) await addressOf({ state: {} }, "picture" + i);
    const before = names.length;
    await addressOf({ state: {} }, "picture299");
    await addressOf({ state: {} }, "picture0");
    return [alive.size, names.length - before];
  })`);
  expect(asked).toEqual([100, 1]);
});
