/** Writing by voice in the page, with the microphone of Chrome that plays a file, and in place of what hears it one that says what the test wants. */
import { afterAll, beforeAll, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FILES } from "../../plugins/voice/files.js";
import { MAIN, createBrowser } from "../browser.js";
import { newFolder } from "../folders.js";
import { addPlugin, createData, createGateway, until } from "../setup.js";

const RATE = 16_000;
/** A note of a second, and a second without it. */
function createSound() {
  const data = Buffer.alloc(RATE * 4);
  for (let i = 0; i < RATE; i++) data.writeInt16LE(Math.round(9_000 * Math.sin(2 * Math.PI * 440 * i / RATE)), i * 2);
  const head = Buffer.alloc(44);
  head.write("RIFF");
  head.writeUInt32LE(36 + data.length, 4);
  head.write("WAVEfmt ", 8);
  for (const [at, size, value] of [[16, 4, 16], [20, 2, 1], [22, 2, 1], [24, 4, RATE], [28, 4, RATE * 2], [32, 2, 2], [34, 2, 16]]) head.writeUIntLE(value, at, size);
  head.write("data", 36);
  head.writeUInt32LE(data.length, 40);
  const path = join(newFolder(), "sound.wav");
  writeFileSync(path, Buffer.concat([head, data]));
  return path;
}

let answer; // what the model says
const asked = [];
globalThis.hearForTests = (request) => {
  asked.push(JSON.parse(request.messages[0].content));
  return answer(JSON.parse(request.messages[0].content));
};
const data = createData();
addPlugin(data, "claude", "export const answer = () => ({ content: [{ type: 'text', text: 'ok' }], stop: 'end_turn' }); export const small = async (request) => ({ content: [{ type: 'text', text: await globalThis.hearForTests(request) }], stop: 'end_turn' });", {
  "provider/claude/ask": { function: "answer", help: "for the tests", models: ["sonnet"] },
  "provider/small/ask": { function: "small", help: "for the tests", models: ["haiku"] },
});
const guri = createGateway(data);
guri.create("sales", "emilia");
const browser = createBrowser(guri, ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-audio-capture=${createSound()}`]);
const { cdp, click, errors, gone, has, login, open, opens, press, value } = browser;
const MIC = "#box .voice";
const written = () => value('document.querySelector("#field").value');
const line = () => value('document.querySelector("#voice [role=status]").textContent');
const says = (text) => until(async () => await line() === text, async () => `the line says ${text}`);
const writes = (text) => until(async () => await written() === text, `the field has ${text}`);
const isOn = () => value(`document.querySelector("${MIC}").ariaPressed`);
/** What the one that hears says to the page. */
const tell = (data) => value(`window.ear.onmessage({ data: ${JSON.stringify(data)} })`);
/** Presses the button, which waits for the microphone. */
async function start() {
  await click(MIC);
  await until(() => value("Boolean(window.ear?.got.some((one) => one?.sound))"), "it gets sound");
  await tell({ loads: "" });
}
async function stop() {
  await click(MIC);
  await until(() => value("window.ear.got.at(-1) === null"), "it gets the end");
  await tell({ ended: true });
  await until(async () => await isOn() === "false", "it stopped");
}

setDefaultTimeout(30_000);
beforeAll(async () => {
  await open();
  await login();
  await click("#left .channel .open", "sales");
  await opens("#sales");
  await value(`window.RealWorker = Worker; window.FalseWorker = class { got = []; constructor(url) { this.url = url; window.ear = this; } postMessage(one) { this.got.push(one); } terminate() { this.isOver = true; } }; window.Worker = FalseWorker; window.asked = []; { const real = fetch; window.fetch = (url, options) => { asked.push([String(url), String(options?.body ?? "")]); return real(url, options); }; }`);
}, 40_000);
beforeEach(async () => {
  answer = ({ text }) => text;
  await value('window.ear = undefined; document.querySelector("#field").value = ""; document.querySelector("#field").dispatchEvent(new Event("input"))');
});
afterAll(async () => {
  await browser.close();
  guri.close();
});

test("what is heard goes where the cursor is, is corrected and can be brought back, and nothing is sent", async () => {
  await value('document.querySelector("#field").focus()');
  await cdp("Input.insertText", { text: "First:  And last." });
  await value('document.querySelector("#field").setSelectionRange(7, 7)');
  answer = ({ text }) => text.replace("pul", "pull");
  const before = guri.find("m.author = 'emilia'").length;
  await start();
  expect(await isOn()).toBe("true");
  expect(await value("window.ear.got[0].token.length > 10 && window.ear.got[0].language")).toBe("en");
  await tell({ words: "Open the pul request." });
  await writes("First: Open the pul request. And last.");
  await stop();
  await writes("First: Open the pull request. And last.");
  await says("Corrected");
  await click("#voice button", "Bring back what was heard");
  await writes("First: Open the pul request. And last.");
  expect(asked.at(-1).text).toBe("Open the pul request.");
  expect(guri.find("m.author = 'emilia'")).toHaveLength(before);
  const sent = await value("asked");
  expect(sent.filter(([url]) => url.includes("voice")).map(([url]) => url.slice(url.indexOf("/voice")))).toEqual(["/voice/language", "/voice/corrections"]);
  expect(Math.max(...sent.map(([, body]) => body.length))).toBeLessThan(500); // no sound
  expect(errors).toEqual([]);
});

test("what is heard does not take the keys, which would open the keyboard of a phone", async () => {
  await start();
  await value("document.activeElement.blur()");
  await tell({ words: "Here it is." });
  await writes("Here it is.");
  expect(await value("document.activeElement === document.body")).toBe(true);
  await value('document.querySelector("#field").focus()');
  await cdp("Input.insertText", { text: " And more." });
  await writes("Here it is. And more.");
  await stop();
});

test("a word that is being composed stays, and the cursor after it", async () => {
  await value('document.querySelector("#field").focus()');
  await cdp("Input.insertText", { text: "So " });
  await cdp("Input.imeSetComposition", { text: "hola", selectionStart: 4, selectionEnd: 4 });
  await start();
  await tell({ words: "Here it is." });
  await writes("So hola Here it is.");
  await cdp("Input.insertText", { text: "!" });
  await until(async () => (await written()).length === 20, "it is written too");
  expect(await written()).toMatch(/^So hola.* Here it is\.!?$/);
  await stop();
});

test("what the person corrects is kept when they send it, and is in the settings", async () => {
  await value('document.querySelector("#field").focus()');
  await start();
  await tell({ words: "Look at the doctor file." });
  await stop();
  await value('document.querySelector("#field").setSelectionRange(12, 23)');
  await cdp("Input.insertText", { text: "Dockerfile" });
  await writes("Look at the Dockerfile.");
  await press("Enter", "\r");
  const words = async () => (await guri.call("GET /voice/settings", {}, { person: "emilia" })).options.find(({ name }) => name === "words").items;
  await until(async () => (await words()).length, "it is kept");
  expect((await words()).map(({ name, title }) => [name, title])).toEqual([["doctor file", "Dockerfile"]]);
});

test("what comes from the microphone is at 16,000 a second, and it is let go at the end", async () => {
  await value("{ const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = async (what) => window.stream = await real(what); }");
  await start();
  const turns = "window.ear.got.filter((one) => one?.is).map(({ sound }) => sound.filter((one, i) => i && one >= 0 && sound[i - 1] < 0).length)";
  await until(() => value(`${turns}.filter((one) => Math.abs(one - 44) <= 2).length >= 5`), "the note is the same"); // 440 a second, in a tenth of one
  await until(() => value("window.ear.got.some((one) => one?.sound && !one.is)"), "a piece without sound");
  await stop();
  expect(await value('window.stream.getTracks().map((one) => one.readyState)')).toEqual(["ended"]);
});

test("the line says what it gets, and that it did not catch something until the next sentence", async () => {
  await start();
  await says("I hear you…");
  const status = await value('window.changes = 0; new MutationObserver((all) => window.changes += all.length).observe(document.querySelector("#voice [role=status]"), { childList: true, characterData: true, subtree: true }); 1');
  expect(status).toBe(1);
  await tell({ words: "" });
  await says("I did not catch that");
  await until(() => value("{ const from = window.ear.got.length; window.from ??= from; window.ear.got.slice(window.from).some((one) => one.is) && window.ear.got.slice(window.from).some((one) => !one.is) }"), "sound comes again, and goes");
  await tell({ words: "" });
  expect(await line()).toBe("I did not catch that");
  expect(await value("window.changes")).toBeLessThanOrEqual(2); // a screen reader reads it once
  await tell({ words: "Here it is." });
  await writes("Here it is.");
  await until(async () => await line() !== "I did not catch that", "another text");
  await stop();
  await until(async () => await line() === "", "nothing more to say");
});

test("without permission, or when what hears stops, it says what to do, and the button is ready again", async () => {
  await value('window.realMedia = navigator.mediaDevices.getUserMedia; navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("no", "NotAllowedError"); }');
  await click(MIC);
  await has("body", "Allow it in what the browser shows beside the address");
  expect(await isOn()).toBe("false");
  await value("navigator.mediaDevices.getUserMedia = window.realMedia");
  await start();
  await tell({ error: "What hears the voice stopped. Try again" });
  await has("body", "What hears the voice stopped. Try again");
  await until(async () => await isOn() === "false", "it stopped");
  expect(await value("window.ear.isOver")).toBe(true);
});

test("when the microphone is disconnected what was said before is written", async () => {
  await start();
  await value('window.stream.getTracks()[0].stop(); window.stream.getTracks()[0].dispatchEvent(new Event("ended"))');
  await until(() => value("window.ear.got.at(-1) === null"), "it gets the end");
  await tell({ words: "The end." });
  await tell({ ended: true });
  await writes("The end.");
  await until(async () => await isOn() === "false", "it stopped");
});

test("the + and its keys do the same, and the button is out of the way in what has no field", async () => {
  await click('[aria-label="Add"]');
  await click(".menu .item", "Write by voice");
  await until(() => value("Boolean(window.ear?.got.some((one) => one?.sound))"), "it gets sound");
  await stop();
  await gone("#voice button");
  await value("window.ear = undefined; 1"); // the one of before has sound already
  for (const is of ["true", "false"]) {
    await cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "E", code: "KeyE", windowsVirtualKeyCode: 69, modifiers: MAIN | 8 }); // with Shift
    await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "E", code: "KeyE", windowsVirtualKeyCode: 69 });
    await until(async () => await isOn() === is, `it is on: ${is}`);
    await until(() => value(is === "true" ? "Boolean(window.ear?.got.some((one) => one?.sound))" : "window.ear.got.at(-1) === null"), "what hears knows");
  }
  await tell({ ended: true });
  expect(errors).toEqual([]);
});

test("on the home of a phone on its side, with its keyboard, the line is seen", async () => {
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 740, height: 200, deviceScaleFactor: 2, mobile: true });
  await value('location.hash = ""');
  await until(browser.isHome, "the home");
  await value('document.querySelector("#field").focus()');
  await start();
  await says("I hear you…");
  await until(() => value('document.querySelector("#voice").getBoundingClientRect().bottom <= 200'), "it fits");
  await stop();
  await cdp("Emulation.clearDeviceMetricsOverride");
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
});

test("a file that came wrong is not kept in the browser, and it says it", async () => {
  mkdirSync(join(guri.dir, "voice"), { recursive: true });
  for (const { name } of FILES) writeFileSync(join(guri.dir, "voice", name), "half");
  await value("window.Worker = RealWorker");
  await click(MIC);
  await has("body", "came cut, so it was not kept");
  expect(await value('caches.open("guri-voice").then((one) => one.keys()).then((all) => all.length)')).toBe(0);
  await until(async () => await isOn() === "false", "it stopped");
});
