/** A message of a person stays at the top of the conversation, smaller, while what follows it is read. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, mouse, open, opens, press, still, value, write } = createBrowser(guri);
const paragraphs = (many, words) => Array.from({ length: many }, (_, i) => `${words} ${i}.`).join("\n\n");
const control = async (key, code) => { for (const type of ["rawKeyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key, code: `Key${key.toUpperCase()}`, windowsVirtualKeyCode: code, modifiers: 2 }); };
const frames = () => value("(async () => { for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame); })()");
const size = (width, height) => cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
const stays = (words) => `[...document.querySelectorAll("#thread .message.asked")].find((one) => one.querySelector(".text").textContent.includes(${JSON.stringify(words)}))`;

/** Scrolls until the top of the screen is this far past where a message begins. */
async function past(words, by) {
  for (let i = 0; i < 20 && !await value(`Boolean(${stays(words)})`); i++) { // only what is near is drawn
    await value('document.querySelector("#scroll").scrollTop -= 1000');
    await frames();
  }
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
  await Bun.sleep(300);
  await value('document.querySelector("#scroll").scrollTop = 1e9'); // only what is near is drawn
  await frames();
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

test("of several in a row the first one stays, also with a quiet line between them", async () => {
  guri.create("row", "emilia");
  const talk = (author, content) => guri.dispatch({ channel: guri.channelId("row"), author, content });
  talk("emilia", { text: "the first of three" });
  talk("emilia", { text: "the second" });
  talk("guri", { text: "emilia stopped guri.", system: true });
  talk("emilia", { text: "the third" });
  talk("guri", { text: paragraphs(30, "one answer for all") });
  await write("#row");
  await opens("#row");
  await still();
  expect(await value('[...document.querySelectorAll("#thread .message.asked .text")].map((one) => one.textContent)')).toEqual(["the first of three"]);
  await past("the first of three", 400);
  expect((await places("the first of three")).small).toBe(true);
  await write("#sales");
  await opens("#sales");
  await still();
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

test("a field that is open keeps the keys when something before it goes away", async () => {
  guri.create("edits", "emilia");
  const say = (text) => guri.send(text, { channel: guri.channelId("edits"), author: "emilia" }).id;
  const [first] = [say("the first one"), say("the second one")];
  await write("#edits");
  await opens("#edits");
  await has(".message .text", "the second one");
  await click(".message .text", "the second one");
  await click(".message:hover .edit");
  await has(".message textarea");
  const channel = guri.channelId("edits");
  guri.sql("DELETE FROM messages WHERE id = $first", { first });
  guri.onChange({ id: first, channel });
  await gone(".message .text", "the first one");
  expect(await value("document.activeElement.tagName + document.activeElement.value")).toBe("TEXTAREAthe second one");
  await press("Escape");
  await write("#sales");
  await opens("#sales");
  await still();
});

test("an answer that is changed keeps the keys and what was selected when the message over it goes away", async () => {
  guri.create("answers", "emilia");
  const channel = guri.channelId("answers");
  guri.send("an earlier question", { channel, author: "emilia" });
  const { id } = guri.send("the question over it", { channel, author: "emilia" });
  guri.dispatch({ channel, author: "guri", content: { text: "its answer" } });
  await write("#answers");
  await opens("#answers");
  await has(".message .text", "its answer");
  await click(".message .text", "its answer");
  await click(".message:hover .edit");
  await has(".message textarea");
  await value('document.activeElement.setSelectionRange(4, 10)');
  guri.sql("DELETE FROM messages WHERE id = $id", { id });
  guri.onChange({ id, channel });
  await gone(".message .text", "the question over it");
  expect(await value("((field) => [field.tagName, field.value.slice(field.selectionStart, field.selectionEnd)])(document.activeElement)")).toEqual(["TEXTAREA", "answer"]);
  await press("Escape");
  await write("#sales");
  await opens("#sales");
  await still();
});

test("the keys do not choose a reply under the one that is stuck", async () => {
  guri.create("keys", "emilia");
  const talk = (author, text) => guri.dispatch({ channel: guri.channelId("keys"), author, content: { text } });
  talk("emilia", "```js\nconst first = 1;\nconst second = 2;\n```"); // one that stays higher than the others
  talk("guri", paragraphs(30, "its answer"));
  talk("guri", "the short reply");
  talk("emilia", "the next question");
  talk("guri", paragraphs(30, "the next answer"));
  talk("emilia", "the third question");
  talk("guri", paragraphs(30, "the third answer"));
  await write("#keys");
  await opens("#keys");
  await still();
  await past("the third question", 0);
  await click("#field");
  await control("x", 88);
  await until(() => value('Boolean(document.querySelector(".message.chosen"))'), "one is chosen");
  for (let i = 0; i < 5 && !(await value('document.querySelector(".message.chosen").textContent.includes("the next question")')); i++) await press("ArrowUp");
  await past("the third question", 400); // the person scrolls with the mouse, and then goes on with the keys
  await press("ArrowUp");
  await frames();
  expect(await value('((chosen) => { const { left, top, height } = chosen.querySelector(".text").getBoundingClientRect(); return [chosen.textContent.includes("the short reply"), chosen.contains(document.elementFromPoint(left + 5, top + height / 2))]; })(document.querySelector(".message.chosen"))')).toEqual([true, true]);
  await press("Escape");
  await write("#sales");
  await opens("#sales");
  await still();
});

test("a link that gets the keys in the part that is not seen is brought into view", async () => {
  guri.create("links", "emilia");
  const talk = (author, text) => guri.dispatch({ channel: guri.channelId("links"), author, content: { text } });
  talk("emilia", "a question with a link\n\nanother line\n\n[the far link](https://example.com)");
  talk("guri", paragraphs(30, "an answer"));
  await write("#links");
  await opens("#links");
  await still();
  await past("a question with a link", 300);
  await press("Shift"); // the keys are in use, and not the pointer
  await value('document.querySelector("#thread .message.asked a").focus({ focusVisible: true })');
  await frames();
  expect(await value('((link) => { const { x, y, width, height } = link.getBoundingClientRect(); return link.contains(document.elementFromPoint(x + width / 2, y + height / 2)); })(document.querySelector("#thread .message.asked a"))')).toBe(true);
  await click("#field");
  await write("#sales");
  await opens("#sales");
  await still();
});

test("a chosen one that is stuck or not adds no scroll, and its ring is not cut", async () => {
  await past("a question", 0);
  const all = () => value('document.querySelector("#scroll").scrollHeight');
  const before = await all();
  await value(`${stays("a question")}.classList.add("chosen")`);
  expect([await value(`getComputedStyle(${stays("a question")}).overflow`), await all()]).toEqual(["visible", before]);
  await value(`${stays("a question")}.classList.remove("chosen")`);
});

test("a conversation that fits in the screen does not scroll", async () => {
  guri.create("short", "emilia");
  for (const text of ["one", "two", "three"]) guri.dispatch({ channel: guri.channelId("short"), author: "emilia", content: { text } });
  await write("#short");
  await opens("#short");
  await still();
  expect(await value('((s) => s.scrollHeight - s.clientHeight)(document.querySelector("#scroll"))')).toBe(0);
  await write("#sales");
  await opens("#sales");
  await still();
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
