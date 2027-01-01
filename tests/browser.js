/** The page of a gateway in a Chrome without a window, with a person that writes and uses the mouse. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newFolder } from "./folders.js";
import { listView, newPort, PASSWORD, ROOT, until } from "./setup.js";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = newPort();
const URL = `http://127.0.0.1:${PORT}`; // of the server apart, which passes everything on to the gateway
const CODES = { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Backspace: 8, Enter: 13, Escape: 27, Tab: 9 };
const TITLE = `((row) => (row.matches(".status") ? row.matches(".folded") ? "▸ " : "▾ " : "") + (row.querySelector(".name")?.textContent ?? ""))`;

const PREFERENCES = { credentials_enable_service: false, profile: { password_manager_enabled: false, password_manager_leak_detection: false } }; // its window about the password takes the keys and the mouse from the page

const MOUSE = "--blink-settings=primaryPointerType=4,availablePointerTypes=4,primaryHoverType=2,availableHoverTypes=2"; // as in a computer that has one, which a Linux without a screen does not
const FASTER = 20; // what moves in the page

export const MAIN = process.platform === "darwin" ? 4 : 2; // Cmd or Ctrl, as the modifier of a key

export { FASTER, PORT, URL };

/** The server apart of a gateway, which serves the page. */
export const servePage = (guri, port = newPort()) => ({
  url: `http://127.0.0.1:${port}`,
  server: Bun.spawn([process.execPath, "--preload", join(ROOT, "tests", "orphan.js"), join(ROOT, "src", "main.js"), "wui", "--dir", guri.dir], { stdout: "ignore", stderr: "inherit", env: { ...process.env, GURI_LISTEN: `127.0.0.1:${port}` } }),
});

/** Waits for what a program does when it starts, while it runs: a slow computer only makes it wait more, up to the limit of the test. */
async function starts(program, check, what) {
  while (!await check()) {
    if ((program?.exitCode ?? program?.signalCode ?? null) !== null) throw new Error(`it ended before ${what}`);
    await Bun.sleep(20);
  }
}

/** Talks with a Chrome, or with one of its pages. @param {(method: string, params: any) => void} [hear] gets what it says without being asked */
export async function connect(url, hear) {
  const waiting = new Map(); // what it has to answer
  const socket = new WebSocket(url);
  await new Promise((done) => { socket.onopen = done; });
  socket.onmessage = ({ data }) => {
    const { id, method, params, result, error } = JSON.parse(data);
    if (method) hear?.(method, params);
    waiting.get(id)?.(result ?? error);
    waiting.delete(id);
  };
  let last = 0;
  return {
    cdp: (method, params = {}) => new Promise((done) => {
      waiting.set(++last, done);
      socket.send(JSON.stringify({ id: last, method, params }));
    }),
    close: () => socket.close(),
  };
}

/** A Chrome without a window. @param {string[]} [more] what it gets */
export async function startChrome(more = []) {
  if (!existsSync(CHROME)) throw new Error("these tests need Google Chrome");
  const profile = newFolder();
  const downloads = newFolder(); // instead of the ones of who runs this
  mkdirSync(join(profile, "Default"));
  writeFileSync(join(profile, "Default", "Preferences"), JSON.stringify({ ...PREFERENCES, download: { default_directory: downloads, prompt_for_download: false } }));
  const chrome = Bun.spawn([CHROME, "--headless=new", "--remote-debugging-port=0", "--remote-debugging-pipe", `--user-data-dir=${profile}`, "--window-size=1300,760", "--no-first-run", MOUSE, ...more, ...(more.some((one) => one.startsWith("--app=")) ? [] : ["about:blank"])], { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] }); // the last two are of --remote-debugging-pipe: Chrome ends when they close, as they do when the tests are killed
  let said = "";
  for await (const part of chrome.stderr) {
    said += new TextDecoder().decode(part);
    if (/DevTools listening on \S+\s/.test(said)) break;
  }
  return {
    url: said.match(/DevTools listening on (\S+)/)[1],
    downloads,
    async close() {
      chrome.kill();
      await chrome.exited; // it writes in its folder until it ends
    },
  };
}

/** @param {any} guri @param {string[]} [more] what Chrome gets @param {{ url?: string, chrome?: string }} [there] where the page is served already, and the address of a Chrome that is open, where it is as in one of its own */
export function createBrowser(guri, more = [], there = {}) {
  const errors = [];
  const { url = URL } = there;
  let server;
  let chrome; // its own
  let shared; // the one of `there`
  let context; // of the page in the shared one, where nothing of the other pages is
  let page;

  const cdp = (method, params) => page.cdp(method, params);
  /** The value of an expression in the page. */
  const value = async (expression) => (await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.value;
  const settled = () => value("settled()");
  /** The notifications that there are. In the turn of inTurn(), or Chrome would forget the one that is on its way. */
  const notices = () => value('navigator.locks.request("guri.notices", async () => (await (await navigator.serviceWorker.ready).getNotifications()).map(({ title, body }) => [title, body]))');
  /** What is seen, with the row that the keys chose after a >, and a · for each one that a row is inside of. The titles are not rows. The private conversations of the left are apart, in "direct". */
  const rows = (side) => value(`[...document.querySelectorAll("#${side === "right" ? "right" : "left"} .row")].filter(({ row }) => (!row.view && (row.name ?? "").startsWith("@")) === ${side === "direct"}).map((row) => (row.classList.contains("chosen") ? ">" : "") + "·".repeat(row.row.depth ?? 0) + ${TITLE}(row)).join()`);
  const shows = (side, text) => {
    let seen;
    return until(async () => (seen = await rows(side)) === text, () => `${text} at the ${side}, and not ${seen}`);
  };
  const place = () => value('((one) => one?.matches(".none") ? one.innerText.trim() : one?.ariaLabel ?? "")(document.querySelector("#where .place"))');
  const opens = (name) => until(async () => (await place()).endsWith(name) && !await isHome(), `${name} is open`);
  const isHome = () => value('Boolean(document.querySelector(".home"))');

  async function press(key, text) {
    await cdp("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", key, code: key, windowsVirtualKeyCode: CODES[key], text });
    await cdp("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: CODES[key] });
    await settled();
  }

  async function write(text) {
    await cdp("Input.insertText", { text });
    await settled(); // nobody presses Enter in the same instant, before the options that the text opens
    await press("Enter", "\r");
  }

  /** A letter with Ctrl. */
  async function control(key) {
    const code = key.toUpperCase();
    for (const type of ["rawKeyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key, code: `Key${code}`, windowsVirtualKeyCode: code.charCodeAt(0), modifiers: 2 });
    await settled(); // the next key is for what this one shows
  }

  const mouse = (type, { x, y }, button = "left") => cdp("Input.dispatchMouseEvent", { type, x, y, button, buttons: type === "mouseReleased" || button === "none" ? 0 : button === "right" ? 2 : 1, clickCount: button === "none" ? 0 : 1 });
  const boxOf = (text) => value(`(() => { const { x, y, height } = [...document.querySelectorAll("#left .row")].find((row) => ${TITLE}(row) === "${text}").getBoundingClientRect(); return { x: x + 30, y: y + height / 2 }; })()`);
  /** Clicks on the first one that starts with a text. */
  async function clickOn(selector, text, button) {
    await settled(); // what floats goes to its place a frame after what is in it changed
    const box = await value(`(() => { const { x, y, width, height } = [...document.querySelectorAll("${selector}")].find((one) => one.textContent.startsWith("${text}")).getBoundingClientRect(); return { x: x + Math.min(20, width / 2), y: y + height / 2 }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, box, button);
  }

  /** Waits until nothing moves, because what moves is not where a click would go. */
  const still = async () => {
    await settled();
    await until(() => value('document.getAnimations().every((one) => one.timeline !== document.timeline || one.effect.getTiming().iterations === Infinity || one.playState !== "running")'), "nothing moves");
  };

  const find = (selector, text) => `[...document.querySelectorAll(${JSON.stringify(selector)})].find((one) => one.checkVisibility() && one.textContent.includes(${JSON.stringify(text)}))`;
  const has = (selector, text = "") => until(() => value(`Boolean(${find(selector, text)})`), `${selector} with ${text}`);
  const gone = (selector, text = "") => until(() => value(`!${find(selector, text)}`), `no ${selector} with ${text}`);
  /** Clicks on the first one that can be seen and has a text. */
  async function click(selector, text = "") {
    await has(selector, text);
    await still();
    const at = await until(() => value(`(() => { const one = ${find(selector, text)}; one.scrollIntoView({ block: "nearest" }); const { x, y, width, height } = one.getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; })()`), () => `${selector} with ${text} stays there`);
    await mouse("mouseMoved", at, "none");
    for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, at);
  }

  /** The same with a finger, for a phone. */
  async function tap(selector, text = "") {
    await has(selector, text);
    await still();
    // a drawer that has just opened is in its place before it takes a touch
    const at = await until(() => value(`((one) => { const { x, y, width, height } = one.getBoundingClientRect(); const at = { x: x + width / 2, y: y + height / 2 }; return one.contains(document.elementFromPoint(at.x, at.y)) && at; })(${find(selector, text)})`), `${selector} with ${text} can be touched`);
    await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }

  const headOf = (title) => `[...document.querySelectorAll(".part-top")].find((one) => one.checkVisibility() && one.textContent.includes(${JSON.stringify(title)}))`;
  /** Puts a view among the lists, where what it has is seen. */
  async function unfold(title) {
    await has(".part-top", title);
    await listView(guri, guri.views().find((one) => one.title.startsWith(title)).path);
    await until(() => value(`Boolean(${headOf(title)}?.querySelector("[aria-expanded]"))`), `${title} is a list`);
    await still();
    if (await value(`Boolean(${headOf(title)}.querySelector("[aria-expanded=false]"))`)) await click(".part-top", title);
    await until(() => value(`Boolean(${headOf(title)}.querySelector("[aria-expanded=true]"))`), `${title} is unfolded`);
  }
  /** Makes the first page of an empty wiki, and shows the pages at the left. */
  async function makes(title) {
    await click("#left .view-link", "Wiki");
    await click(".stop.button", "New page");
    await until(() => value('document.activeElement.matches(".small")'), "the field of its name");
    await write(title);
    await has(".wiki h1", title);
    await unfold("Wiki");
  }
  /** Chooses an option of the menu of a part of the sidebars. */
  async function ofPart(title, option) {
    await has(".part-of", title);
    await still();
    const alone = `document.querySelector('.part-top.bare:has([aria-label="${title}"]) + .part-body')`; // without a title, its first line has its menu
    const at = await value(`(({ x, y }) => ({ x: x + 20, y: y + 12 }))((${alone} ?? ${headOf(title)}).getBoundingClientRect())`);
    for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, at, "right");
    await click(".menu .item", option);
  }

  async function open() {
    if (!there.url) ({ server } = servePage(guri, PORT));
    await starts(server, () => fetch(url).then(() => true, () => false), "the page was served");

    const hear = (method, params) => {
      if (method === "Runtime.exceptionThrown") errors.push(params.exceptionDetails.exception?.description);
      if (method === "Log.entryAdded" && params.entry.source === "security") errors.push(params.entry.text);
    };
    if (there.chrome) {
      shared = await connect(there.chrome);
      ({ browserContextId: context } = await shared.cdp("Target.createBrowserContext", { disposeOnDetach: true }));
      const { targetId } = await shared.cdp("Target.createTarget", { url: "about:blank", browserContextId: context, newWindow: true, width: 1300, height: 760 });
      page = await connect(`ws://${new globalThis.URL(there.chrome).host}/devtools/page/${targetId}`, hear);
    } else {
      chrome = await startChrome(more);
      const { webSocketDebuggerUrl } = await until(async () => (await (await fetch(`http://${new globalThis.URL(chrome.url).host}/json`)).json()).find(({ type }) => type === "page"), "Chrome has a page");
      page = await connect(webSocketDebuggerUrl, hear);
    }
    await cdp("Runtime.enable");
    await cdp("Log.enable");
    await cdp("Page.enable");
    await cdp("Animation.enable");
    await cdp("Animation.setPlaybackRate", { playbackRate: FASTER });
    await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `{ ${readFileSync(join(ROOT, "tests", "settled.js"), "utf8")} }` });
    await cdp("Page.navigate", { url });
    await starts(server, () => value('Boolean(globalThis.settled && document.querySelector("#door input[type=password]"))'), "the login");
  }

  async function login(name = "emilia") {
    await value('document.querySelector("#door input").focus()');
    await cdp("Input.insertText", { text: name });
    await value('document.querySelector("#door input[type=password]").focus()');
    await write(PASSWORD);
    await starts(server, isHome, "the chat");
  }

  async function close() {
    shared?.close();
    await chrome?.close();
    server?.kill();
    await server?.exited; // the next page has the same port
  }

  return { boxOf, cdp, click, clickOn, close, control, get context() { return context; }, get downloads() { return chrome.downloads; }, errors, gone, has, isHome, login, makes, mouse, notices, open, opens, place, press, ofPart, rows, settled, shows, still, tap, unfold, value, write };
}
