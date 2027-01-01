/** A GIF and a video of a message in the browser. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addPreviews, asked, at } from "../previews.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, login, open, opens, unfold, value, write } = createBrowser(guri, ["--host-resolver-rules=MAP garden.example 127.0.0.1", "--autoplay-policy=no-user-gesture-required"]); // only the browser of the test goes there
const say = (text) => guri.send(text, { channel: "sales", author: "ana" });
const timesOf = (path) => asked.filter((one) => one.path === path).length;
const shows = (expression, wanted) => {
  let seen;
  return until(async () => JSON.stringify(seen = await value(expression)) === JSON.stringify(wanted), () => `${JSON.stringify(wanted)}, and not ${JSON.stringify(seen)}`);
};

setDefaultTimeout(20_000);
beforeAll(async () => {
  addPreviews(guri);
  guri.create("sales", "emilia");
  guri.join("sales", "ana");
  await open();
  await login();
  await write("#sales");
  await opens("#sales");
}, 30_000);
afterAll(close);

test("a GIF moves", async () => {
  say(`![a bird](${at("/file/moving.gif")})`);
  await shows('document.querySelectorAll(".message .preview img").length', 1);
  expect(await value('document.querySelector(".message .preview img").className.includes("still")')).toBe(false);
});

test("for who asked for less motion it is still until it is pressed, and the press does not follow the link", async () => {
  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  say(`![a fish](${at("/file/moving.gif?calm")})`);
  const LAST = '[...document.querySelectorAll(".message .preview img")].at(-1)';
  await shows(`${LAST}?.title`, "Press to play");
  const still = await value(`${LAST}.src`);
  await until(() => value(`${LAST}.complete && ${LAST}.naturalWidth > 0`), "it is seen");
  const pages = (await cdp("Target.getTargets")).targetInfos.filter(({ type }) => type === "page").length;
  await click(".message .preview img.still");
  await shows(`[${LAST}.title, ${LAST}.className.includes("still"), ${LAST}.src === ${JSON.stringify(still)}]`, ["", false, false]);
  await until(() => value(`${LAST}.complete && ${LAST}.naturalWidth > 0`), "what moves is seen");
  expect((await cdp("Target.getTargets")).targetInfos.filter(({ type }) => type === "page")).toHaveLength(pages);
});

test("one that comes back after many others is still played by a press, and not each picture walks the page", async () => {
  say(`![a turtle](${at("/file/moving.gif?turtle")})`);
  const STILL = 'document.querySelector(".message .preview img.still")';
  await shows(`${STILL}?.title`, "Press to play");
  await value(`(() => { window.turtle = ${STILL}; window.walks = 0; const all = document.querySelectorAll; document.querySelectorAll = function (what) { if (what === "*") walks++; return all.call(this, what); }; })()`);
  const toEnd = () => value('((scroll) => { scroll.scrollTop = scroll.scrollHeight; })(document.querySelector("#scroll"))');
  for (let i = 0; i < 60; i++) {
    if (i % 3 === 0) await toEnd();
    say(`![${i}](${at(`/file/16-9.png?after${i}`)})`);
    if (i % 3 === 2) await shows('Boolean([...document.querySelectorAll(".message .preview img")].at(-1)?.src.startsWith("blob:")) && !document.querySelector(".message .waits")', true);
  }
  await until(() => value("!turtle.isConnected"), "it is out of the page");
  expect(await value("walks")).toBeLessThan(10);
  await value('delete document.querySelectorAll, document.querySelector("#scroll").scrollTop = 0, true');
  await shows("turtle.isConnected", true);
  await click(".message .preview img.still");
  await shows('[turtle.title, turtle.className.includes("still"), turtle.complete && turtle.naturalWidth > 0]', ["", false, true]);
  await value('document.querySelector("#latest").click()');
});

test("a video has the controls of the browser, and nothing of it is read before it is played", async () => {
  say(`![a clip](${at("/file/clip.webm")})`);
  const VIDEO = 'document.querySelector(".message .preview video")';
  await shows(`Boolean(${VIDEO})`, true);
  await Bun.sleep(500);
  expect(await value(`[${VIDEO}.controls, ${VIDEO}.preload, ${VIDEO}.autoplay, ${VIDEO}.paused, ${VIDEO}.readyState, ${VIDEO}.closest("a").hasAttribute("href")]`)).toEqual([true, "none", false, true, 0, false]);
  expect(timesOf("/file/clip.webm")).toBe(1); // the gateway, to know what it is
  await value(`${VIDEO}.play().then(() => true)`);
  await until(() => value(`${VIDEO}.currentTime > 0`), "it is played");
  expect(timesOf("/file/clip.webm")).toBeGreaterThan(1);
});

test("a video whose address does not say it has the same player once it is known, outside of a link", async () => {
  say(`![a film](${at("/clip")})`);
  const LAST = 'document.querySelector(\'.message .preview > video[aria-label="a film"]\')'; // and not the one of the message before
  await shows(`Boolean(${LAST})`, true);
  expect(await value(`${LAST}.parentElement.hasAttribute("href")`)).toBe(false);
});

test("a video of a page of the wiki has its player too, where it is read and where it is written", async () => {
  await guri.call("POST /wiki/pages", { name: "films", text: `![clip](${at("/file/clip.webm?page")})\n\nthe end` }, { person: "emilia" });
  await click(".view-link", "Wiki");
  await unfold("Wiki");
  await click("#left .row .open", "Films");
  for (const how of ["Preview", "Live preview"]) {
    await click("#header .more");
    await click(".menu .item", how);
    await shows(`[...document.querySelectorAll(".part a.preview, .part .rubric-card")].filter((one) => one.checkVisibility()).flatMap((one) => [...(one.shadowRoot ?? one).querySelectorAll("video")]).map((video) => [video.controls, video.preload, video.readyState, Math.round(video.getBoundingClientRect().height) > 150, Boolean(video.closest("a[href]"))])`, [[true, "none", 0, true, false]]);
  }
});

test("nothing was refused by the page", () => expect(errors).toEqual([]));
