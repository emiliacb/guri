/** What the addresses of a message show in the browser, without moving the conversation. */
import { join } from "node:path";
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addPreviews, asked, at } from "../previews.js";
import { createGateway, until } from "../setup.js";
import { createTerminal } from "../terminal.js";

const guri = createGateway();
const { cdp, click, close, errors, has, login, open, opens, value, write } = createBrowser(guri);
const say = (text, channel = "sales", author = "ana") => guri.send(text, { channel, author });
const timesOf = (path) => asked.filter((one) => one.path === path).length;
const SEEN = `[...document.querySelectorAll(".message .preview")].map((one) => one.querySelector(".rubric-card")?.shadowRoot.textContent ?? (one.querySelector("img")?.naturalWidth ? "picture" : one.className.includes("waits") ? "waits" : "link"))`;
const END = '(() => { const { scrollHeight, clientHeight, scrollTop } = document.querySelector("#scroll"); return Math.round(scrollHeight - clientHeight - scrollTop); })()';
const topOf = (text) => value(`Math.round([...document.querySelectorAll(".message")].find((one) => one.textContent.includes(${JSON.stringify(text)})).getBoundingClientRect().top)`);
const shows = (wanted) => {
  let seen;
  return until(async () => JSON.stringify(seen = await value(SEEN)) === JSON.stringify(wanted), () => `${wanted}, and not ${seen}`);
};
let read;
let letGo;

/** From now on nothing is known until letGo(). */
function holdAll() {
  const held = new Promise((done) => { letGo = done; });
  globalThis.previewsForTests = async (of) => { await held; return read(of); };
}

setDefaultTimeout(60_000);
beforeAll(async () => {
  addPreviews(guri);
  read = globalThis.previewsForTests;
  for (const name of ["sales", "long"]) {
    guri.create(name, "emilia");
    for (const one of ["ana", "guri"]) guri.join(name, one);
  }
  await open();
  await login();
  await write("#sales");
  await opens("#sales");
}, 30_000);
afterAll(close);

test("of a message that stays and starts with ![words](address), the words are what stays", async () => {
  guri.create("asking", "emilia");
  guri.join("asking", "guri");
  holdAll();
  say(`![the plan of the trip](${at("/card/1-1.png")})\n\nand what I think of it`, "asking", "emilia");
  say(Array.from({ length: 40 }, (_, i) => `answer ${i}`).join("\n\n"), "asking", "guri");
  await write("#asking");
  await opens("#asking");
  const scrollTo = (top) => value(`document.querySelector("#scroll").scrollTop = ${top}, true`);
  await scrollTo(0); // it is near the screen, so it is asked for
  await until(() => value('document.querySelectorAll(".message .waits").length === 1'), "its space is there");
  await scrollTo(600);
  await until(() => value('Boolean(document.querySelector("#thread .stuck"))'), "it stays");
  await Bun.sleep(100);
  const before = await topOf("answer 20");
  letGo();
  await until(() => value('Boolean(document.querySelector(".message .preview .rubric-card"))'), "its card arrived");
  await Bun.sleep(200);
  expect(await topOf("answer 20")).toBe(before);
  expect(await value('((body) => [body.closest(".message").classList.contains("stuck"), getComputedStyle(body, "::after").content, getComputedStyle(body, "::after").opacity])(document.querySelector("#thread .stuck .body"))')).toEqual([true, '"the plan of the trip …"', "1"]);
  await write("#sales");
  await opens("#sales");
});

test("an address alone and one with words are links, and ![words](address) shows its card or its picture", async () => {
  say(`${at("/card/wide.png")} and [words](${at("/card/wide.png")})`);
  say(`Look ![the pot](${at("/card/16-9.png")}) here`);
  say(`![tall](${at("/file/9-16.png")})\n\n![gone](${at("/nowhere")})`, "sales", "guri");
  await shows(["Tomatoesin a pot", "picture", "link"]);
  expect(await value('[...document.querySelector(".message .text").querySelectorAll("a")].map((one) => one.textContent)')).toEqual([at("/card/wide.png"), "words"]);
  expect(timesOf("/card/wide.png")).toBe(0);
  const [width, height] = await value('(() => { const { width, height } = document.querySelector(".message .preview img").getBoundingClientRect(); return [width, height]; })()');
  expect([Math.round(height), Math.round(width / height * 100)]).toEqual([236, 56]);
});

test("what arrives where it is read moves nothing", async () => {
  for (let i = 0; i < 20; i++) say(`line ${i}`);
  holdAll();
  say(`![a photo](${at("/file/16-9.png")})\n\n![a card](${at("/video")})\n\nthe last words`);
  await has(".message", "the last words");
  await until(() => value('document.querySelectorAll(".message .waits").length === 2'), "their spaces are there");
  await Bun.sleep(200);
  const before = [await topOf("line 18"), await topOf("the last words"), await value(END)];
  expect(before[2]).toBe(0);
  letGo();
  await shows(["Tomatoesin a pot", "picture", "link", "picture", "Grow"]);
  expect([await topOf("line 18"), await topOf("the last words"), await value(END)]).toEqual(before);
});

test("it is asked once, also when the conversation is drawn again", async () => {
  await write("#long");
  await opens("#long");
  await write("#sales");
  await opens("#sales");
  await shows(["Tomatoesin a pot", "picture", "link", "picture", "Grow"]);
  expect(["/card/16-9.png", "/file/9-16.png", "/nowhere", "/video"].map(timesOf)).toEqual([1, 1, 1, 1]);
  expect(await value(END)).toBe(0);
});

test("a quote, a search and what is over the conversation have only the words", async () => {
  const [x, y] = await value('(() => { const one = [...document.querySelectorAll(".message .text")].find((one) => one.textContent.startsWith("Look")); one.closest(".exchange").scrollIntoView(); const { left, top } = one.getBoundingClientRect(); return [left + 5, top + 5]; })()');
  await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await click(".message:hover .quote");
  await has("#quoting", "ana Look the pot here");
  expect(await value('document.querySelector("#quoting").textContent.includes("http")')).toBe(false);
  await click("#quoting .icon-button");
  const found = await guri.call("GET /search", { q: "pot" }, { person: "emilia" });
  expect(found.flatMap(({ items }) => items).map(({ title }) => title)).toContain("Look the pot here");
});

test("of a long conversation only what is near the screen is asked for, and what is above it moves nothing", async () => {
  globalThis.previewsForTests = read;
  const pictures = ["16-9.png", "9-16.png", "wide.png", "tall.png"];
  for (let i = 0; i < 500; i++) say(i % 10 ? `line ${i} with **some** words` : `number ${i} ![one](${at(`/${i % 20 ? "file" : "card"}/${pictures[i / 10 % 4]}?${i}`)})`, "long");
  asked.length = 0;
  await write("#long");
  await opens("#long");
  await until(() => value(`${SEEN}.at(-1) !== "waits"`), "the last one");
  await Bun.sleep(500);
  const few = await value(`${SEEN}.filter((one) => one !== "waits").length`);
  expect(few).toBeGreaterThan(0);
  expect(few).toBeLessThan(15);
  expect(await value(END)).toBe(0);

  const moved = await value(`(async () => {
    const scroll = document.querySelector("#scroll");
    const { top } = scroll.getBoundingClientRect();
    const frame = () => new Promise(requestAnimationFrame);
    let most = 0;
    for (let i = 0; i < 60; i++) {
      scroll.scrollTop -= 200;
      await frame();
      const node = [...document.querySelectorAll(".message")].find((one) => one.getBoundingClientRect().top > top);
      const at = node.getBoundingClientRect().top;
      for (let j = 0; j < 4; j++) { await frame(); most = Math.max(most, Math.abs(node.getBoundingClientRect().top - at)); }
    }
    return most;
  })()`);
  expect(moved).toBeLessThan(2);
});

test("the pictures that nothing shows anymore are let go, and come again with their message", async () => {
  await value('{ window.made = new Set(); const { createObjectURL: make, revokeObjectURL: leave } = URL; URL.createObjectURL = (one) => { const address = make.call(URL, one); made.add(address); return address; }; URL.revokeObjectURL = (address) => { made.delete(address); leave.call(URL, address); }; }');
  guri.create("many", "emilia");
  guri.join("many", "ana");
  for (let i = 0; i < 100; i++) say(`![one](${at(`/${i % 2 ? "file" : "card"}/16-9.png?many${i}`)})\n\nnumber ${i}.`, "many");
  await write("#many");
  await opens("#many");
  const isIn = (text) => value(`[...document.querySelectorAll(".message")].some((one) => one.textContent.includes(${JSON.stringify(text)}))`);
  const haveAll = () => until(() => value(`(() => {
    const { top, bottom } = document.querySelector("#scroll").getBoundingClientRect();
    const seen = [...document.querySelectorAll(".message .preview")].filter((one) => { const box = one.getBoundingClientRect(); return box.bottom > top && box.top < bottom; });
    return seen.length > 0 && seen.every((one) => (one.querySelector("img") ?? one.querySelector(".rubric-card")?.shadowRoot.querySelector("img"))?.naturalWidth);
  })()`), "all that is seen has its picture");
  const asks = () => asked.filter(({ path }) => path.endsWith("/16-9.png")).length;
  const before = asks();
  await haveAll();
  for (let i = 0; i < 200 && await value('document.querySelector("#scroll").scrollTop') > 0; i++) {
    await value('document.querySelector("#scroll").scrollTop -= 600, true');
    await haveAll();
  }
  expect(asks() - before).toBeGreaterThan(90);
  expect(await value("made.size")).toBeLessThan(70);
  await value('document.querySelector("#latest").click(), true');
  await until(() => isIn("number 99."), "the end");
  await haveAll();
}, 180_000); // it goes up through a hundred pictures

test("the terminal has the title of a card with its address, and one that arrives above moves nothing", async () => {
  const terminal = createTerminal(guri);
  await terminal.open();
  await terminal.press("#sales\r");
  await terminal.sees("Grow (");

  guri.create("reading", "emilia");
  guri.join("reading", "ana");
  holdAll();
  for (let i = 0; i < 20; i++) say(`old ${i}`, "reading");
  for (let i = 0; i < 3; i++) say(`![${"many words ".repeat(30)}](${at(`/card/16-9.png?read${i}`)})`, "reading");
  for (let i = 0; i < 20; i++) say(`near ${i}.`, "reading");
  await terminal.press("\x15", "#reading\r");
  await terminal.sees("near 19.");
  while (!terminal.seen().includes("near 2.")) await terminal.wheel("near", { down: false });
  expect(terminal.seen()).not.toContain("many words");
  const lines = () => terminal.seen().split("\n").flatMap((row, i) => row.match(/near \d+\./) ? [`${i} ${row.match(/near \d+\./)}`] : []);
  const before = lines();
  letGo();
  await Bun.sleep(700);
  expect(lines()).toEqual(before);
  say("one more", "reading");
  await Bun.sleep(300);
  expect(lines()).toEqual(before);
  for (let i = 0; i < 4; i++) await terminal.wheel("near", { down: false });
  await terminal.sees("Tomatoes (");
  terminal.screen.kill();
});

test("the terminal says which address leads to a GIF or to a video, and its name, and a click opens it", async () => {
  guri.create("moving", "emilia");
  guri.join("moving", "ana");
  say(`![a bird](${at("/file/moving.gif")})`, "moving");
  say(`![a film](${at("/video")})`, "moving");
  const terminal = createTerminal(guri);
  await terminal.open();
  await terminal.press("#moving\r");
  await terminal.sees("GIF: moving.gif");
  await terminal.sees("Video: Grow");
  if (process.env.PICTURES) await Bun.write(join(process.env.PICTURES, "terminal.txt"), terminal.seen());
  await terminal.click("GIF: moving");
  await until(async () => (await Bun.file(terminal.opened).exists()) && (await Bun.file(terminal.opened).text()) === at("/file/moving.gif"), "it is opened");
  terminal.screen.kill();
});

test("nothing was refused by the page", () => expect(errors).toEqual([]));
