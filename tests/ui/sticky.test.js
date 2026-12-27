/** A message of a person stays at the top of the conversation, smaller, while what follows it is read. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, close, errors, login, mouse, open, opens, press, still, value, write } = createBrowser(guri);
const paragraphs = (many, words) => Array.from({ length: many }, (_, i) => `${words} ${i}.`).join("\n\n");
const frames = () => value("(async () => { for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame); })()");
const size = (width, height) => cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
const stays = (words) => `[...document.querySelectorAll("#thread .message.asked")].find((one) => one.querySelector(".text").textContent.includes(${JSON.stringify(words)}))`;

/** Scrolls until the top of the screen is this far past where a message begins. */
async function past(words, by) {
  await value(`((scroll, section) => { scroll.scrollTop += section.getBoundingClientRect().top - scroll.getBoundingClientRect().top + ${by}; })(document.querySelector("#scroll"), ${stays(words)}.parentElement)`);
  await frames();
}
/** From the top of the screen: where its foot, its first line and what follows it are. */
const places = (words) => value(`((node, top) => ({ foot: Math.round(node.getBoundingClientRect().bottom - top), line: Math.round(node.querySelector(".text").getBoundingClientRect().top - top), next: Math.round(node.parentElement.children[1].getBoundingClientRect().top - top), all: document.querySelector("#scroll").scrollHeight, small: node.classList.contains("stuck") }))(${stays(words)}, document.querySelector("#scroll").getBoundingClientRect().top)`);

beforeAll(async () => {
  guri.create("sales", "emilia");
  const talk = (author, text) => guri.dispatch({ channel: guri.channelId("sales"), author, content: { text } });
  talk("emilia", paragraphs(5, "a question"));
  talk("guri", paragraphs(20, "an answer"));
  talk("emilia", "another question");
  talk("guri", paragraphs(20, "more"));
  talk("emilia", paragraphs(40, "a very long one"));
  talk("guri", paragraphs(30, "the end"));
  await open();
  await size(1300, 760);
  await login();
  await write("#sales");
  await opens("#sales");
  await still();
}, 30_000);
afterAll(close);

test("it gets smaller with the scroll, and nothing below it jumps", async () => {
  await past("a question", 0);
  const whole = await places("a question");
  const seen = [];
  for (const by of [30, 60, 90]) {
    await past("a question", by);
    seen.push(await places("a question"));
  }
  expect(seen.map(({ foot }) => whole.foot - foot)).toEqual([30, 60, 90]);
  expect(seen.map(({ next }) => whole.next - next)).toEqual([30, 60, 90]);
  expect(seen.map(({ line, all }) => [line, all])).toEqual(Array(3).fill([whole.line, whole.all])); // the same line, and the same height of it all
  await past("a question", 400);
  const small = await places("a question");
  expect(small).toMatchObject({ line: whole.line, small: true, all: whole.all });
  expect(small.foot).toBeLessThan(70);
  await past("a question", 0);
  expect(await places("a question")).toEqual(whole);
});

test("it stays in step while the answer under it grows, and when the window changes", async () => {
  const talk = (author, text) => guri.dispatch({ channel: guri.channelId("sales"), author, content: { text } });
  talk("emilia", paragraphs(5, "a late question"));
  talk("guri", "it starts");
  await until(() => value(`Boolean(${stays("a late question")})`), "it is there");
  const moved = async (by) => {
    await past("a late question", by);
    return value(`parseFloat(getComputedStyle(${stays("a late question")}.querySelector(".body")).translate.split(" ")[1] ?? "0")`);
  };
  for (let i = 0; i < 3; i++) talk("guri", paragraphs(20, `and it goes on ${i}`));
  await until(() => value(`${stays("a late question")}.parentElement.textContent.includes("goes on 2")`), "it grew");
  expect(Math.abs(await moved(40) - 40)).toBeLessThan(1); // the scroll can end between two pixels
  await size(1300, 600);
  await frames();
  expect(Math.abs(await moved(70) - 70)).toBeLessThan(1); // the scroll can end between two pixels
  await size(1300, 760);
  await frames();
  expect(Math.abs(await moved(30) - 30)).toBeLessThan(1); // the scroll can end between two pixels
});

test("the next one pushes it out, and it is never there twice", async () => {
  await past("another question", -30);
  expect((await places("a question")).foot).toBe(30);
  expect(await value('[...document.querySelectorAll("#conversation *")].filter((one) => !one.children.length && one.textContent === "a question 0.").length')).toBe(1);
});

test("a click on the small one goes to its place", async () => {
  await past("a question", 400);
  const at = await value(`(({ x, y }) => ({ x: x + 20, y: y + 8 }))(${stays("a question")}.querySelector(".text").getBoundingClientRect())`);
  for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, at);
  await until(async () => !(await places("a question")).small, "it is in its place");
});

test("one that is longer than the screen is read to its end before it gets small", async () => {
  await past("a very long one", 600);
  const middle = await places("a very long one");
  expect(middle.small).toBe(false);
  expect(middle.line).toBeLessThan(-500);
  await past("a very long one", 1_900);
  const small = await places("a very long one");
  expect(small.small).toBe(true);
  expect(small.line).toBeGreaterThan(0);
});

const whole = (words) => value(`((node, scroll) => { const a = node.getBoundingClientRect(), b = scroll.getBoundingClientRect(); return !node.classList.contains("stuck") && a.top >= b.top - 1 && node.contains(document.elementFromPoint(a.left + 80, Math.max(a.top, b.top) + 12)); })(${stays(words)}, document.querySelector("#scroll"))`);

test("a quote goes to one that is older than what is loaded, and shows it whole", async () => {
  guri.create("long", "emilia");
  const talk = (author, content) => guri.dispatch({ channel: guri.channelId("long"), author, content });
  talk("emilia", { text: "the oldest one\n\nwith a second line\n\nand a third" });
  for (let i = 0; i < 520; i++) talk(i % 40 ? "guri" : "emilia", { text: `later ${i}` });
  talk("guri", { text: "about that", quote: guri.find("m.content ->> '$.text' LIKE ?", "the oldest one%")[0].id });
  talk("guri", { text: paragraphs(30, "and more") });
  await write("#long");
  await opens("#long");
  await until(() => value('document.querySelector("#thread").textContent.includes("and more 29")'), "it is there");
  await still();
  expect(await value(`Boolean(${stays("the oldest one")})`)).toBe(false);
  await value('document.querySelector("#thread button.quoted:not([hidden])").click()');
  await until(() => value(`Boolean(${stays("the oldest one")})`), "older ones came");
  await until(() => whole("the oldest one"), "it is in view");
  await write("#sales");
  await opens("#sales");
  await still();
});

test("Latest messages goes to the end from one that is stuck", async () => {
  await past("a question", 400);
  await value('document.querySelector("#latest").click()');
  await until(() => value('((s) => s.scrollHeight - s.clientHeight - s.scrollTop < 2)(document.querySelector("#scroll"))'), "it is at the end");
});

test("one that is being changed comes back measured", async () => {
  await value(`document.querySelector("#scroll").scrollTop = document.querySelector("#scroll").scrollHeight`);
  guri.send("to be changed\n\nsecond line\n\nthird line", { channel: guri.channelId("sales"), author: "emilia" });
  guri.dispatch({ channel: guri.channelId("sales"), author: "guri", content: { text: paragraphs(30, "after it") } });
  await until(() => value(`Boolean(${stays("to be changed")})`), "it is there");
  await past("to be changed", 0);
  await value(`${stays("to be changed")}.querySelector(".edit").click()`);
  await until(() => value('Boolean(document.querySelector("#thread .body.writing textarea, #thread .body.writing [contenteditable]"))'), "it is written");
  await past("to be changed", 100);
  expect((await places("to be changed")).foot).toBeGreaterThan(100); // it went on as any other, with what is being written in it
  await press("Escape");
  await until(() => value('!document.querySelector("#thread .body.writing")'), "it is left");
  await past("to be changed", 500);
  expect((await places("to be changed")).foot).toBeLessThan(70);
});

test("with less motion it changes at once, without moving", async () => {
  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await past("a question", 40);
  const before = await places("a question");
  expect(before.small).toBe(false);
  await past("a question", 80);
  expect((await places("a question")).line).toBe(before.line - 40);
  expect(await value(`getComputedStyle(${stays("a question")}.querySelector(".body")).animationName`)).toBe("none");
  await cdp("Emulation.setEmulatedMedia", { features: [] });
  expect(errors).toEqual([]);
});
