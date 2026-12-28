/** A conversation with thousands of messages in the browser: only what is seen and a margin is on the page. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, provider, until } from "../setup.js";

const N = 5_000;
const guri = createGateway();
const { click, close, errors, login, open, value, write } = createBrowser(guri);
const count = () => value('document.querySelectorAll("#scroll .message").length');
const seen = () => value(`[...document.querySelectorAll("#scroll .message .text")].filter((one) => { const box = one.getBoundingClientRect(); const view = document.querySelector("#scroll").getBoundingClientRect(); return box.top >= view.top && box.bottom <= view.bottom; }).map((one) => one.textContent)`);
const scrollBy = (pixels) => value(`new Promise((done) => { document.querySelector("#scroll").scrollTop += ${pixels}; setTimeout(done, 60); })`);
const fromEnd = () => value('(() => { const { scrollHeight, clientHeight, scrollTop } = document.querySelector("#scroll"); return Math.round(scrollHeight - clientHeight - scrollTop); })()');
const sees = (text) => until(async () => (await seen()).some((one) => one === text), async () => `${text} in ${JSON.stringify(await seen())}`);

setDefaultTimeout(90_000);
let ids;
beforeAll(async () => {
  guri.create("sales", "emilia");
  guri.join("sales", "ana");
  const insert = guri.db.query("INSERT INTO messages (at, channel, author, content) VALUES (?, ?, 'emilia', jsonb(?)) RETURNING id");
  const channel = guri.channelId("sales");
  guri.db.transaction(() => { ids = Array.from({ length: N }, (_, i) => insert.get(Date.now() - (N - i) * 60_000, channel, JSON.stringify({ text: `message ${i}` })).id); })();
  await open();
  await login();
  await write("#sales");
  await sees(`message ${N - 1}`);
  const end = guri.send("about to end", { channel: "sales", author: "emilia" }).id;
  guri.send("an answer to the end", { channel: "sales", author: "ana", quote: end });
}, 60_000);
afterAll(close);

test("it opens at the end with a few of them on the page", async () => {
  expect(await count()).toBeLessThan(120);
  expect(await fromEnd()).toBeLessThan(2);
});

test("a message that stays at the top has the color of the page behind it", async () => {
  await scrollBy(-500);
  await until(() => value('Boolean(document.querySelector("#scroll.held .message.asked.stuck"))'), "one stays");
  expect(await value('getComputedStyle(document.querySelector("#scroll .message.stuck")).backgroundColor')).toBe(await value('getComputedStyle(document.querySelector("#conversation")).backgroundColor'));
});

test("going up, more are asked for and drawn, nothing jumps, and a new one does not pull down who reads", async () => {
  for (let i = 0; i < 12; i++) await scrollBy(-500);
  const [first] = await seen();
  guri.send("one more", { channel: "sales", author: "emilia" });
  await Bun.sleep(300);
  expect((await seen())[0]).toBe(first);
  for (let i = 0; i < 80; i++) await scrollBy(-700);
  expect(Number((await seen())[0].split(" ")[1])).toBeLessThan(N - 700); // beyond what was asked for at first
  expect(await count()).toBeLessThan(200);
});

test("with messages of many heights nothing jumps, up and down, also when more are drawn and asked for", async () => {
  guri.create("mixed", "emilia");
  const insert = guri.db.query("INSERT INTO messages (at, channel, author, content) VALUES (?, ?, 'emilia', jsonb(?))");
  const channel = guri.channelId("mixed");
  guri.db.transaction(() => { for (let i = 0; i < 1_500; i++) insert.run(Date.now() - (1_500 - i) * 60_000, channel, JSON.stringify({ text: `message ${i} ${"words ".repeat((i * 37) % 90)}${i % 17 ? "" : "\n\n```\na\nb\nc\n```"}` })); })();
  await write("#mixed");
  await until(async () => await value('document.querySelector("#scroll").textContent.includes("message 1499 ")') && await fromEnd() < 2, "the other one");
  const jumps = async (by, times) => {
    const all = [];
    for (let i = 0; i < times; i++) {
      const moved = await value(`new Promise((done) => {
        const scroll = document.querySelector("#scroll");
        const view = scroll.getBoundingClientRect();
        const one = [...scroll.querySelectorAll(".message:not(.stuck)")].find((node) => { const box = node.getBoundingClientRect(); return box.bottom > view.top + 100 && box.bottom < view.bottom; });
        const at = one.getBoundingClientRect().bottom;
        const from = scroll.scrollTop;
        scroll.scrollTop += ${by};
        const asked = scroll.scrollTop - from;
        setTimeout(() => done(one.isConnected ? Math.round(one.getBoundingClientRect().bottom - at + asked) : "gone"), 60);
      })`);
      if (moved === "gone" || Math.abs(moved) > 1) all.push([i, moved]);
    }
    return all;
  };
  expect(await jumps(-400, 250)).toEqual([]);
  expect(await value('Number(/message (\\d+)/.exec(document.querySelector("#scroll .message .text").textContent)[1])')).toBeLessThan(900);
  expect(await jumps(400, 100)).toEqual([]);
  await write("#sales");
  await value('document.querySelector("#latest").click(), true');
  await sees("one more");
});

test("the bar can be taken anywhere, and the button goes to the end", async () => {
  await value('document.querySelector("#scroll").scrollTop /= 2, true');
  await until(async () => (await seen()).length > 3, "what is there is drawn");
  await value('document.querySelector("#latest").click(), true');
  await sees("one more");
  expect(await count()).toBeLessThan(120);
});

test("what is read does not move when the ones above arrive, and a selection is copied whole after scrolling far", async () => {
  const top = () => value(`(() => { const one = [...document.querySelectorAll("#scroll .message .text")].find((node) => node.textContent === window.mark); return one && Math.round(one.getBoundingClientRect().top); })()`);
  for (let i = 0; i < 9; i++) await scrollBy(-400);
  await value(`(() => { const one = document.querySelectorAll("#scroll .message .text")[20]; window.mark = one.textContent; one.scrollIntoView(); getSelection().selectAllChildren(one); return true; })()`);
  await Bun.sleep(300);
  const [first, at] = [Number((await value("window.mark")).split(" ")[1]), await top()];
  guri.send("```\nlong\n```\n" + "words ".repeat(300), { channel: "sales", author: "ana" });
  await Bun.sleep(300);
  expect(await top()).toBe(at);
  for (let i = 0; i < 12; i++) await scrollBy(-500);
  await value('(getSelection().extend(document.querySelector("#scroll .message:not(.stuck) .text"), 0), true)');
  await Bun.sleep(300); // the ones in between are drawn
  const copied = await value(`(() => { const data = new DataTransfer(); document.querySelector("#scroll").dispatchEvent(new ClipboardEvent("copy", { bubbles: true, clipboardData: data })); return data.getData("text/plain"); })()`);
  for (let i = first - 20; i < first; i += 4) expect(copied).toContain(`message ${i}`);
  await value("getSelection().removeAllRanges(), true");
});

test("further up than what a screen keeps, the other end goes, and comes back", async () => {
  await value('document.querySelector("#latest").click(), true');
  await until(async () => await fromEnd() < 2, "the end");
  for (let i = 0; i < 400 && Number((await seen())[0]?.split(" ")[1] ?? N) > N - 3_500; i++) await scrollBy(-1_400);
  expect(Number((await seen())[0].split(" ")[1])).toBeLessThanOrEqual(N - 3_500);
  const atEnd = () => value('[...document.querySelectorAll("#scroll .message .text")].some((one) => one.textContent.includes("words words"))');
  for (let i = 0; i < 400 && !(await atEnd() && await fromEnd() < 2); i++) await scrollBy(1_400);
  expect([await atEnd(), await fromEnd() < 2]).toEqual([true, true]);
  expect(await count()).toBeLessThan(150);
});

test("the quote of a message that is far brings the ones around it, and the end is one click away", async () => {
  guri.send("about that", { channel: "sales", author: "emilia", quote: ids[100] });
  await sees("about that");
  await click("#scroll .message button.quoted", "message 100");
  await sees("message 100");
  expect(await count()).toBeLessThan(120);
  await scrollBy(100_000);
  await scrollBy(100_000);
  expect(Number((await seen()).at(-1).split(" ")[1])).toBeGreaterThan(400); // the ones below were asked for
  await value('document.querySelector("#latest").click(), true');
  await sees("about that");
  expect(errors).toEqual([]);
});

test("going down to the end after a jump nothing jumps, and the answer on its way is only below the last one", async () => {
  guri.create("far", "emilia");
  const insert = guri.db.query("INSERT INTO messages (at, channel, author, content) VALUES (?, ?, 'emilia', jsonb(?)) RETURNING id");
  const channel = guri.channelId("far");
  const far = guri.db.transaction(() => Array.from({ length: 1_007 }, (_, i) => insert.get(Date.now() - (1_007 - i) * 60_000, channel, JSON.stringify({ text: `row ${i}` })).id))();
  provider.answers = [new Promise(() => {})];
  guri.send("about the row", { channel: "far", author: "emilia", quote: far[249] });
  await write("#far");
  await sees("about the row");
  guri.send("@guri wait", { channel: "far", author: "emilia" });
  const replies = () => value('document.querySelectorAll("#scroll .message.reply").length');
  await until(async () => await replies() === 1, "the answer on its way");
  await value('document.querySelector("#latest").click(), true');
  await click("#scroll .message button.quoted", "row 249");
  await sees("row 249");
  expect(await replies()).toBe(0);
  // What is below comes late, so what is seen is read before it.
  await value(`(() => { const real = window.real = fetch; window.fetch = async (address, ...rest) => (String(address).includes("after=") && await new Promise((done) => setTimeout(done, 300)), real(address, ...rest)); return true; })()`);
  for (let i = 0; i < 20 && !(await seen()).includes("@guri wait"); i++) {
    await value('new Promise((done) => { document.querySelector("#scroll").scrollTop = 1e9; setTimeout(done, 100); })');
    const before = await seen();
    if (!before.includes("@guri wait")) expect(await replies()).toBe(0);
    await Bun.sleep(900);
    expect(await seen()).toEqual(before);
  }
  expect(await seen()).toContain("@guri wait");
  await value("(window.fetch = window.real, true)");
});

test("a gateway that goes away while going to the end leaves what there is, and the person stays", async () => {
  guri.create("gone", "emilia");
  const insert = guri.db.query("INSERT INTO messages (at, channel, author, content) VALUES (?, ?, 'emilia', jsonb(?)) RETURNING id");
  const channel = guri.channelId("gone");
  const rows = guri.db.transaction(() => Array.from({ length: 1_007 }, (_, i) => insert.get(Date.now() - (1_007 - i) * 60_000, channel, JSON.stringify({ text: `row ${i}` })).id))();
  guri.send("about the row", { channel: "gone", author: "emilia", quote: rows[249] });
  await write("#gone");
  await sees("about the row");
  await click("#scroll .message button.quoted", "row 249");
  await sees("row 249");
  await value(`(() => { window.asks = 0; const real = window.real = fetch; window.fetch = (address, ...rest) => /messages\\?channel=\\d+$/.test(String(address)) ? (window.asks++, Promise.reject(new TypeError("no network"))) : real(address, ...rest); return true; })()`);
  await value('document.querySelector("#latest").click(), true');
  await Bun.sleep(500);
  expect(await value("window.asks")).toBeGreaterThan(0);
  expect(await value('document.querySelector("#scroll").textContent.includes("row ")')).toBe(true);
  expect(await count()).toBeGreaterThan(0);
  await value("(window.fetch = window.real, true)");
});

test("when what is above cannot be asked for, it is not asked for over and over", async () => {
  await write("#mixed");
  await value('document.querySelector("#latest").click(), true');
  await value(`(() => { window.asks = 0; const real = fetch; window.fetch = (address, ...rest) => String(address).includes("before=") ? (window.asks++, Promise.reject(new TypeError("no network"))) : real(address, ...rest); return true; })()`);
  for (let i = 0; i < 60 && !await value("window.asks"); i++) await scrollBy(-2_000);
  await Bun.sleep(1_000);
  expect(await value("window.asks")).toBeGreaterThan(0);
  expect(await value("window.asks")).toBeLessThan(5);
});
