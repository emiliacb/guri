import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PASSWORD, PORT, ROOT, createGateway, provider, until } from "../setup.js";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const URL = `http://127.0.0.1:${PORT}`;
const CODES = { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Backspace: 8, Enter: 13, Escape: 27, Tab: 9 };
const guri = createGateway();
const errors = [];
let server;
let chrome;
let cdp; // sends a command to Chrome

/** The value of an expression in the page. */
const value = async (expression) => (await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.value;
const TITLE = `((row) => ((row.querySelector(":scope > .icon")?.style.getPropertyValue("--icon").match(/right|down/)[0] ?? "").replace("right", "▸ ").replace("down", "▾ ")) + row.querySelector("span").textContent)`;
const rows = (side) => value(`[...document.querySelectorAll("#${side} .row")].map((row) => (row.classList.contains("chosen") ? ">" : "") + ${TITLE}(row)).join()`);
const shows = (side, text) => until(async () => await rows(side) === text, `${text} at the ${side}`);
const place = () => value('document.querySelector("#prompt").innerText');

async function press(key, text) {
  await cdp("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", key, code: key, windowsVirtualKeyCode: CODES[key], text });
  await cdp("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: CODES[key] });
  await Bun.sleep(60);
}

async function write(text) {
  await cdp("Input.insertText", { text });
  await press("Enter", "\r");
}

const mouse = (type, { x, y }, button = "left") => cdp("Input.dispatchMouseEvent", { type, x, y, button, buttons: type === "mouseReleased" || button === "none" ? 0 : button === "right" ? 2 : 1, clickCount: button === "none" ? 0 : 1 });
const boxOf = (text) => value(`(() => { const { x, y, height } = [...document.querySelectorAll("#left .row")].find((row) => ${TITLE}(row) === "${text}").getBoundingClientRect(); return { x: x + 30, y: y + height / 2 }; })()`);

beforeAll(async () => {
  for (const path of ["sales", "terminal/trip", "terminal/trip/hotel"]) guri.create(path, "emilia");
  guri.saveAgent({ name: "helper", model: "mine", password: null });
  guri.config.channels["/"].bots = ["guri", "helper"];
  guri.saveConfig(guri.config);
  if (!existsSync(CHROME)) throw new Error("these tests need Google Chrome");
  server = Bun.spawn([process.execPath, join(ROOT, "src", "main.js"), "wui", "--dir", guri.dir], { stdout: "ignore", stderr: "inherit" });
  await until(() => fetch(URL).then(() => true, () => false), "the page is served");

  chrome = Bun.spawn([CHROME, "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${mkdtempSync(join(tmpdir(), "guri-test-"))}`, "--window-size=1300,760", "--no-first-run", "about:blank"], { stdout: "ignore", stderr: "pipe" });
  let said = "";
  for await (const part of chrome.stderr) {
    said += new TextDecoder().decode(part);
    if (/DevTools listening on \S+\s/.test(said)) break;
  }
  const { host } = new globalThis.URL(said.match(/DevTools listening on (\S+)/)[1]);
  const { webSocketDebuggerUrl } = await until(async () => (await (await fetch(`http://${host}/json`)).json()).find(({ type }) => type === "page"), "Chrome has a page");
  const socket = new WebSocket(webSocketDebuggerUrl);
  const waiting = new Map();
  await new Promise((done) => { socket.onopen = done; });
  socket.onmessage = ({ data }) => {
    const { id, method, params, result, error } = JSON.parse(data);
    if (method === "Runtime.exceptionThrown") errors.push(params.exceptionDetails.exception?.description);
    if (method === "Log.entryAdded" && params.entry.source === "security") errors.push(params.entry.text);
    waiting.get(id)?.(result ?? error);
  };
  cdp = (method, params = {}) => new Promise((done) => {
    const id = waiting.size + 1;
    waiting.set(id, done);
    socket.send(JSON.stringify({ id, method, params }));
  });
  await cdp("Runtime.enable");
  await cdp("Log.enable");
  await cdp("Page.navigate", { url: URL });
  await until(() => value('Boolean(document.querySelector("#door input[type=password]"))'), "the login");
}, 30_000);

afterAll(() => {
  chrome?.kill();
  server?.kill();
});

test("it only answers to its own page", async () => {
  const status = async (path, headers) => (await fetch(URL + path, { headers })).status;
  expect(await status("/", { host: `evil.com:${PORT}` })).toBe(403);
  expect(await status("/socket", { origin: "http://evil.com" })).toBe(403);
  for (const path of ["/guri.js", "/src/guri.js", "/.env", "/plugins/../.env", "/%2e%2e/.env"]) expect(await status(path)).toBe(404);
});

test("it asks for the password", async () => {
  await value('document.querySelector("#door input").focus()');
  await cdp("Input.insertText", { text: "emilia" });
  await value('document.querySelector("#door input[type=password]").focus()');
  await write(PASSWORD);
  await until(async () => (await place()).includes("no channel"), "the chat");
  expect(await value('document.querySelector(".empty").innerText')).toContain("No channel is open");
  await write("hello");
  await until(() => value('document.querySelector("#status").innerText.includes("go to a channel first")'), "the notice");
  expect(await value('document.querySelector("#field").value')).toBe("hello");
  await value('document.querySelector("#field").value = ""');
  await write("#terminal");
  await until(async () => (await place()).includes("#terminal"), "#terminal is open");
});

test("it shows what people write as text, and the answers", async () => {
  provider.answers = ["the answer"];
  await write("@guri <b>a question</b><script>window.broken = true</script>");
  await until(() => value('document.querySelector("#thread").innerText.includes("the answer")'), "the answer");
  expect(await value('document.querySelector("#thread").innerText')).toContain("<b>a question</b>");
  expect(await value("window.broken")).toBeUndefined();
});

test("the arrows move between the sidebars and their levels", async () => {
  await shows("left", "#sales,#terminal,trip");
  await press("ArrowLeft");
  await shows("left", "#sales,>#terminal,trip");
  await press("ArrowRight");
  await shows("left", ">trip");
  await press("ArrowLeft");
  await press("Escape");
  await press("ArrowRight");
  await shows("right", ">@guri,@helper");
  await press("Escape");
  expect(await value("document.activeElement.id")).toBe("field");
});

test("Tab goes to the other sidebar, and Space opens channels without leaving it", async () => {
  const opens = (name) => until(async () => (await place()).endsWith(name), `${name} is open`);
  await press("ArrowLeft");
  await press("Tab");
  await shows("right", ">@guri,@helper");
  await press("Tab");
  await shows("left", "#sales,>#terminal,trip");
  await press("ArrowUp");
  await opens("#terminal");
  await press(" ", " ");
  await opens("#sales");
  await shows("left", ">#sales,#terminal");
  await press("ArrowDown");
  await opens("#terminal");
  await press("ArrowDown");
  await opens("trip");
  await shows("left", "#sales,#terminal,>trip,hotel");
  await press("Enter", "\r");
  await press("ArrowLeft");
  await press("ArrowUp");
  await Bun.sleep(100);
  await opens("trip");
  await press("Escape");
  await write("#terminal");
});

test("the conversation on the screen is open in the sidebar, with what it has inside", async () => {
  await write("#terminal/trip");
  await shows("left", "#sales,#terminal,trip,hotel");
  await press("ArrowLeft");
  await shows("left", "#sales,#terminal,>trip,hotel");
  await press("ArrowLeft");
  await shows("left", "#sales,>#terminal,trip,hotel");
  await press("Escape");
  await write("#sales");
  await shows("left", "#sales,#terminal");
  await write("#terminal");
  await shows("left", "#sales,#terminal,trip");
});

test("two Backspaces with nothing written leave the channel, and holding it down does not", async () => {
  await cdp("Input.insertText", { text: "abc" });
  for (let i = 0; i < 9; i++) await press("Backspace");
  expect(await place()).toContain("#terminal");
  for (let i = 0; i < 2; i++) { await Bun.sleep(150); await press("Backspace"); }
  await until(async () => (await place()).includes("no channel"), "no channel is open");
  await shows("left", "#sales,#terminal");
  if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/empty.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64"));
  await write("#terminal");
  await shows("left", "#sales,#terminal,trip");
  if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/open.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64"));
});

test("a status is given with its key, and by dragging", async () => {
  for (const name of ["todo", "doing"]) guri.editStatus(name, { key: name[0] });
  await press("ArrowLeft");
  await press("d", "d");
  await shows("left", "#sales,▾ doing,>#terminal,trip");
  await press("Escape");
  const drag = async (from, to, below) => {
    const [start, end] = [await boxOf(from), await boxOf(to)];
    await mouse("mousePressed", start);
    await mouse("mouseMoved", { ...start, y: start.y + 8 });
    await mouse("mouseMoved", { ...start, y: end.y + below });
    await mouse("mouseReleased", { ...start, y: end.y + below });
  };
  await drag("#sales", "▾ doing", 10);
  await shows("left", "▾ doing,#sales,#terminal,trip");
  await press("Escape");
});

test("a channel or a private conversation is under working while a bot answers in it", async () => {
  const slow = () => { provider.answers = [[["bash", { command: "sleep 1" }]], "slow answer"]; };
  slow();
  await write("@guri slow");
  await shows("left", "▾ doing,#sales,▾ working,#terminal,trip");
  await shows("left", "▾ doing,#sales,#terminal,trip");
  await write("@guri");
  await until(async () => (await place()).endsWith("@guri"), "@guri is open");
  slow();
  await write("slow");
  await shows("right", "@helper,▾ working,@guri");
  await shows("right", "@guri,@helper");
  await write("#terminal");
  await until(async () => (await place()).includes("#terminal"), "#terminal is open");
});

test("a click folds a status and opens a channel", async () => {
  const click = async (text) => { const box = await boxOf(text); await mouse("mousePressed", box); await mouse("mouseReleased", box); };
  await click("▾ doing");
  await until(async () => (await rows("left")).endsWith("▸ doing,#terminal"), "doing is folded, with only the channel on the screen");
  const below = 'document.querySelector("#left").getBoundingClientRect().bottom - document.querySelector("#left").lastChild.getBoundingClientRect().bottom';
  expect(await value(below)).toBeLessThan(20);
  expect((await fetch(`${URL}/plugins/wui/icons/pin.svg`)).headers.get("content-type")).toBe("image/svg+xml");
  if (process.env.SHOTS) await Bun.write(`${process.env.SHOTS}/folded.png`, Buffer.from((await cdp("Page.captureScreenshot")).data, "base64"));
  await click("▸ doing");
  await shows("left", "▾ doing,#sales,#terminal,trip");
  await click("#sales");
  await until(async () => (await place()).includes("#sales"), "#sales is open");
});

test("the buttons of the sidebars say what they do, and go on saying it when somebody writes", async () => {
  const hint = () => value('document.querySelector(".tooltip[data-open]")?.textContent');
  const over = async (act) => mouse("mouseMoved", await value(`(() => { const row = [...document.querySelectorAll("#left .row")].find((row) => row.innerText.includes("doing")); const { x, y, width, height } = [...row.querySelectorAll(".act")].find((one) => one.act === "${act}").getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; })()`), "none");
  await mouse("mouseMoved", await boxOf("▾ doing"), "none");
  await over("pin");
  await until(async () => await hint() === "Keep it above the others", "the hint of the first one");
  guri.send("hello", { channel: guri.enter("terminal", "emilia"), author: "emilia" });
  await Bun.sleep(150);
  expect(await hint()).toBe("Keep it above the others");
  await over("default");
  await until(async () => (await hint())?.startsWith("Now it is unfolded"), "the hint of the next one");
  expect(await value('document.querySelector("#left .status .act").getAttribute("aria-label")')).toBe("Keep it above the others");
  await mouse("mouseMoved", { x: 650, y: 300 }, "none");
  await until(async () => !await hint(), "no hint");
});

test("the menu of a row does what the keys and the commands do, and gives the keys back", async () => {
  const items = () => value('[...document.querySelectorAll(".menu .item")].filter((one) => one.checkVisibility()).map((one) => one.innerText.trim().replace(/\\s+/g, " ")).join()');
  const chosen = (text) => until(() => value(`document.querySelector(".menu [data-highlighted]")?.innerText.includes("${text}")`), `${text} is chosen`);
  const open = async (text) => {
    const box = await boxOf(text);
    for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, box, "right");
    await until(items, "the menu");
  };
  const closed = () => until(() => value('!document.querySelector("ui-menu") && document.activeElement.id === "field"'), "the menu is closed, and the text has the keys");
  const evil = "<img src=x onerror=broken=1>";

  guri.editStatus(evil, {});
  await write("#terminal");
  await open("#sales");
  expect(await items()).toBe("Open,Status,New channel inside…,Rename…");
  expect(await value('document.querySelector(".menu .label").innerText')).toBe("#sales");
  guri.send("hello", { channel: guri.enter("terminal", "emilia"), author: "emilia" });
  await Bun.sleep(150);
  expect(await items()).toBe("Open,Status,New channel inside…,Rename…");
  for (let i = 0; i < 2; i++) await press("ArrowDown");
  await chosen("Status");
  await press("ArrowRight");
  await until(async () => (await items()).includes(`No status,todo t,doing d,${evil},`), "the statuses, as text");
  await press("Escape");
  await press("Escape");
  await closed();
  expect(await value("window.broken")).toBeUndefined();
  guri.editStatus(evil, { remove: true });

  await open("#sales");
  for (let i = 0; i < 2; i++) await press("ArrowDown");
  await press("ArrowRight");
  await until(async () => (await items()).includes("No status"), "the statuses");
  await press("Home");
  await press("Enter", "\r");
  await closed();
  await shows("left", "#sales,▾ doing,#terminal,trip");
  expect(await place()).toContain("#terminal");

  await open("trip");
  await press("End");
  await press("Enter", "\r");
  await closed();
  expect(await value('document.querySelector("#field").value')).toBe("/rename trip");
  await until(async () => (await place()).includes("#terminal/trip"), "the channel to rename is open");
  await value('document.querySelector("#field").value = ""');

  const box = await boxOf("#sales");
  await mouse("mouseMoved", box, "none");
  const dots = await value('(() => { const { x, y } = [...document.querySelectorAll(".more")].find((one) => one.offsetWidth).getBoundingClientRect(); return { x: x + 5, y: y + 5 }; })()');
  for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, dots);
  await until(items, "the menu of the button");
  await Bun.sleep(200);
  expect(await items()).toStartWith("Open,");
  expect(await place()).toContain("#terminal/trip");
  await press("ArrowDown");
  await press("Enter", "\r");
  await closed();
  await until(async () => (await place()).includes("#sales"), "#sales is open");
  await mouse("mouseMoved", { x: 650, y: 300 }, "none");
});

test("each thing of the menu does what it says", async () => {
  const label = () => value('[...document.querySelectorAll(".menu .label")].filter((one) => one.checkVisibility()).map((one) => one.innerText).join()');
  const rightClick = async (text) => {
    const box = await boxOf(text);
    for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, box, "right");
  };
  const choose = async (row, text) => {
    await rightClick(row);
    await until(label, "the menu");
    await Bun.sleep(200); // it is not moving anymore
    const at = await value(`(() => { const { x, y } = [...document.querySelectorAll(".menu .item")].find((one) => one.checkVisibility() && one.innerText.includes("${text}")).getBoundingClientRect(); return { x: x + 12, y: y + 8 }; })()`);
    await mouse("mouseMoved", at, "none");
    for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, at);
    await until(() => value('!document.querySelector("ui-menu") && document.activeElement.id === "field"'), "the menu is closed");
  };
  const status = () => guri.statuses().find(({ name }) => name === "doing");

  await write("#terminal");
  await shows("left", "#sales,▾ doing,#terminal,trip");
  await choose("▾ doing", "Change its key");
  await press("x", "x");
  await until(() => status().key === "x", "the key");
  await press("Escape");
  await choose("▾ doing", "Keep it above");
  await until(() => status().pinned, "it is above");
  await shows("left", "▾ doing,#terminal,trip,#sales");
  await choose("▾ doing", "Folded when");
  await until(() => status().collapsed, "it is folded when guri opens");
  await choose("▾ doing", "Folded when"); // it stays open: this screen unfolded it before
  await until(() => !status().collapsed, "it is not");
  await choose("▾ doing", "Keep it above");
  await shows("left", "#sales,▾ doing,#terminal,trip");
  await choose("#terminal", "See the channels inside");
  await shows("left", ">trip");
  await press("Escape");
  await choose("#sales", "New channel inside");
  expect(await value('document.querySelector("#field").value')).toBe("/create sales/");
  await value('document.querySelector("#field").value = ""');

  await rightClick("#terminal");
  await until(async () => await label() === "#terminal", "the menu of one row");
  await Bun.sleep(200);
  await rightClick("#sales");
  await Bun.sleep(400);
  expect(await label()).toBe("#sales");
  await press("Escape");
  await until(() => value('!document.querySelector("ui-menu") && document.activeElement.id === "field"'), "no menu");
  await mouse("mouseMoved", { x: 650, y: 300 }, "none");
}, 20_000);

test("a bot that needs an account asks for it in a pop-up, and the message goes after", async () => {
  const popup = (what) => value(`document.querySelector(".account[data-open] ${what}")?.textContent`);
  const clickOn = (label) => value(`[...document.querySelectorAll(".account button")].find((one) => one.textContent === "${label}").click()`);
  await write("@helper do it");
  await until(async () => (await popup("ui-dialog-title"))?.includes("Connect your Mine account"), "the pop-up");
  expect(await popup("code")).toBe("get a token");
  expect(await value('(() => { const { left, right, top, bottom } = document.querySelector(".account").getBoundingClientRect(); return Math.abs(left + right - innerWidth) < 3 && Math.abs(top + bottom - innerHeight) < 3; })()')).toBe(true);
  await cdp("Browser.grantPermissions", { origin: URL, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
  await clickOn("Copy");
  await until(() => value('navigator.clipboard.readText().then((text) => text === "get a token")'), "the command is copied");

  await write("hello");
  await until(async () => (await popup(".problem"))?.includes("not a token"), "what is wrong");
  provider.answers = ["with your account"];
  await cdp("Input.insertText", { text: " token- SEC\xa0R\u{200b}ET " });
  expect(await value('document.querySelector(".account input").value')).toBe("token-SECRET");
  await press("Enter", "\r");
  await until(() => value('document.querySelector("#thread").innerText.includes("with your account")'), "the answer");
  expect(provider.requests.at(-1).account).toBe("token-SECRET");
  await until(() => value('!document.querySelector("ui-dialog, .account, .backdrop")'), "the pop-up is away");
  await value('dispatchEvent(new Event("pagehide"))');
  expect(await value("JSON.stringify(sessionStorage) + document.body.innerHTML")).not.toContain("SECRET");
});

test("the pop-up gives the message back when it is cancelled", async () => {
  await guri.connect("emilia", "mine", null);
  await Bun.sleep(200); // the page has to know
  await write("@helper wait");
  await until(() => value('Boolean(document.querySelector(".account[data-open]"))'), "the pop-up");
  await cdp("Input.insertText", { text: "half" });
  for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, { x: 20, y: 400 });
  await Bun.sleep(200);
  expect(await value('document.querySelector(".account[data-open] input")?.value')).toBe("half");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 700, height: 300, deviceScaleFactor: 1, mobile: false });
  expect(await value('(() => { const box = document.querySelector(".account"); const inside = () => { const { top, bottom } = box.getBoundingClientRect(); return top >= 0 && bottom <= innerHeight; }; box.scrollTop = 1e4; const { bottom } = [...box.querySelectorAll("button")].at(-1).getBoundingClientRect(); return inside() && box.scrollTop > 0 && bottom <= box.getBoundingClientRect().bottom; })()')).toBe(true);
  await cdp("Emulation.clearDeviceMetricsOverride");
  for (let i = 0; i < 6; i++) {
    await press("Tab");
    expect(await value('Boolean(document.activeElement.closest(".account"))')).toBe(true);
  }
  await press("Escape");
  await until(() => value('!document.querySelector("ui-dialog") && document.activeElement.id === "field"'), "it is closed");
  expect(await value('document.querySelector("#field").value')).toBe("@helper wait");
  await value('document.querySelector("#field").value = ""');
});

test("Up takes back the messages that wait, and Escape stops the bot", async () => {
  const thread = (text) => until(() => value(`document.querySelector("#thread").innerText.includes("${text}")`), text);
  provider.answers = [new Promise(() => {}), "after it"];
  await write("@guri a long one");
  await thread("Esc stops it");
  await write("@guri another");
  await thread("@guri another");
  await press("ArrowUp");
  await until(async () => await value('document.querySelector("#field").value') === "@guri another", "the text is back");
  expect(guri.find("m.content ->> '$.text' = '@guri another'")).toHaveLength(0);
  await write(" more");
  await thread("@guri another more");
  await press("Escape");
  await thread("emilia stopped guri.");
  await thread("after it");
});

test("a narrow page hides the sidebars", async () => {
  const widths = () => value('["left", "right"].map((id) => document.getElementById(id).offsetWidth > 0).join()');
  expect(await widths()).toBe("true,true");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 700, height: 600, deviceScaleFactor: 1, mobile: false });
  await until(async () => await widths() === "false,false", "no sidebars");
  await press("ArrowRight");
  await until(async () => await widths() === "false,true", "the right one");
});

test("on a phone the statuses of the menu are inside the window", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 700, deviceScaleFactor: 1, mobile: false });
  await press("Escape");
  await press("ArrowLeft");
  await until(() => value('document.querySelector("#left").offsetWidth > 0'), "the left one");
  const box = await boxOf("#sales");
  for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, box, "right");
  await until(() => value('Boolean(document.querySelector(".menu .item"))'), "the menu");
  await Bun.sleep(200);
  for (let i = 0; i < 2; i++) await press("ArrowDown");
  await press("ArrowRight");
  await until(() => value('document.querySelector("ui-menu-sub-content .item")?.checkVisibility()'), "the statuses");
  await Bun.sleep(200);
  expect(await value('[...document.querySelectorAll(".menu")].filter((one) => one.checkVisibility()).every((one) => { const { left, right, top, bottom } = one.getBoundingClientRect(); return left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight; })')).toBe(true);
  for (let i = 0; i < 2; i++) await press("Escape");
  await until(() => value('!document.querySelector("ui-menu")'), "no menu");
});

test("nothing failed in the page, or was stopped by its security policy", () => expect(errors).toEqual([]));
