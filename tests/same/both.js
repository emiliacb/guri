/** The page and the window of guri, open side by side with the same things in them, and what differs between both. */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { addressOf } from "../../plugins/wui/address.js";
import { findProgram } from "../../plugins/desktop/window.js";
import { createBrowser, startChrome } from "../browser.js";
import { createDesktop, createSecrets } from "../desktop.js";
import { newFolder } from "../folders.js";
import { until } from "../setup.js";
import { COLORS, KNOWN, LIMITS, boxesOf, elements, failing } from "./same.js";

const HEIGHT = 900;
const MOST_ROUNDS = 50; // of what goes on for ever, like the seconds of an agent that works

/** They need the window built from the same code. */
export const RUNS = Boolean(findProgram());

/** The Chrome of the pages, with two pixels for each point as the window. */
export const openChrome = () => startChrome(["--force-device-scale-factor=2", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--disable-background-timer-throttling"]); // only one of its windows is in front

/** Opens a gateway of world.js. @returns {Promise<any>} what world.js says of it, with `notice` and `close` */
export const openWorld = (name) => new Promise((done, fail) => {
  const child = Bun.spawn([process.execPath, join(import.meta.dir, "world.js"), name], {
    stdout: "inherit", stderr: "inherit", onExit: () => fail(new Error(`the world ${name} ended`)),
    ipc: (said) => done({ ...said, notice: (text) => child.send(text), async close() {
      child.disconnect();
      await child.exited;
    } }),
  });
});

export const LEFT = "#left .channel";

/** The middle of what the page shows, once nothing is over it: a click in another thing would be the same in both, and nobody would know. */
export const placeOf = (page, selector, text) => until(() => page.value(`(() => {
  const node = [...document.querySelectorAll(${JSON.stringify(selector)})].find((one) => one.checkVisibility() && one.textContent.includes(${JSON.stringify(text)}));
  if (!node) return;
  const { x, y, width, height } = node.getBoundingClientRect();
  const at = { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
  const top = document.elementFromPoint(at.x, at.y);
  return top && (top.contains(node) || node.contains(top)) ? at : undefined;
})()`), `the mouse gets to ${selector} ${text}`);

/** Does something with the mouse where the page has it, which is where the window has it too. */
export const mouse = (selector, text, ...what) => async (page, window) => {
  const at = await placeOf(page, selector, text);
  for (const one of what) await Promise.all([page.mouse({ move: "mouseMoved", down: "mousePressed", up: "mouseReleased" }[one], at, one === "move" ? "none" : "left"), window.ask({ do: one, ...at })]);
};
/** Turns the wheel over something, to go down. */
export const wheel = (selector, by) => async (page, window) => {
  const at = await placeOf(page, selector, "");
  await Promise.all([page.cdp("Input.dispatchMouseEvent", { type: "mouseWheel", ...at, deltaX: 0, deltaY: by }), window.ask({ do: "wheel", ...at, by: -by })]);
};
/** Holds the button of the mouse over something and takes it to the side, slowly, so it stays where the mouse leaves it. */
export const drag = (selector, by) => async (page, window) => {
  const at = await placeOf(page, selector, "");
  const both = (type, what, x) => Promise.all([page.mouse(type, { x, y: at.y }), window.ask({ do: what, x, y: at.y })]);
  await both("mouseMoved", "move", at.x);
  await both("mousePressed", "down", at.x);
  for (let i = 1; i <= 6; i++) await both("mouseMoved", "move", at.x + by * i / 6);
  await both("mouseReleased", "up", at.x + by);
};
export const click = (selector, text = "") => mouse(selector, text, "move", "down", "up");
/** Opens a view. */
export const view = (name) => async (page, window) => {
  if (name === "Wiki") return go("#wiki")(page, window);
  await page.value(`location.hash = "/${name.toLowerCase()}"`);
  const link = await until(() => window.nodes().find((node) => node.do && node.label === name), `the window has ${name}`);
  await window.hear({ act: link.do });
};
/** Chooses an option of a part of the left sidebar. */
export const ofPart = (title, option) => (page, window) => Promise.all([page.ofPart(title, option), window.press(`More of ${title}`).then(() => window.press(option))]);
export const press = (...keys) => async (page, window) => { for (const key of keys) await Promise.all([page.press(key, key === "Enter" ? "\r" : undefined), window.key(key.toLowerCase().replace("arrow", ""))]); };
/** The first letter is a key, which is what the page looks at to show again what Escape hid. */
export const write = (text) => (page, window) => Promise.all([page.press(text[0], text[0]).then(() => text.length > 1 && page.cdp("Input.insertText", { text: text.slice(1) })), window.write(text)]);
/** Chooses all the text of the field that has the keys. */
export const all = (page, window) => Promise.all([page.value("document.activeElement.select()"), window.key("cmd+a")]);
export const section = (name) => async (page, window) => {
  await page.value(`location.hash = "/settings/${name.toLowerCase()}"`);
  await window.hear({ act: ["settings"] });
  await until(() => window.nodes().some(({ key }) => key === `section ${name.toLowerCase()}`), `the window has ${name}`);
  await window.hear({ act: ["set", "section", name.toLowerCase()] });
};
/** Goes to a channel, or to a chat like @claude/prices page. */
export const go = (name) => async (page, window) => {
  const place = await until(() => window.app.places().find((one) => one.name === name), `the window has ${name}`);
  await page.value(`location.hash = ${JSON.stringify(`/${addressOf(name)}`)}`);
  await window.hear({ act: ["go", place.id] });
};
export const options = click('#header button[aria-label^="What to do"]');
/** The options of a row, with the right button of the mouse. */
export const menuOf = (name) => async (page, window) => {
  const at = await placeOf(page, LEFT, name);
  const { id } = window.app.places().find((one) => one.name === `#${name}`);
  await Promise.all([page.mouse("mousePressed", at, "right").then(() => page.mouse("mouseReleased", at, "right")), window.hear({ act: ["options", id, undefined, "left"], ...at })]);
};
/** Opens the link of an invitation. */
export const invite = async (page, window) => {
  const link = `${await page.value("location.origin")}/#invite=${"x".repeat(43)}`;
  await page.cdp("Page.navigate", { url: "about:blank" });
  await page.cdp("Page.navigate", { url: link });
  await page.has("#door button", "Choose it");
  await window.hear({ act: ["focus", "name"] });
  await window.key("cmd+a");
  await window.write(link);
  await window.sees("Welcome to guri");
};

/** Stops the time of a page or of a program at `now`. */
function freeze(now) {
  const Real = Date;
  globalThis.Date = class extends Real {
    constructor(...given) { super(...(given.length ? given : [now])); }
    static now() { return now; }
  };
}

/** What is for less than a second later is done at once, and `soon()` says how much of it is left. While there is a list in `held`, what is for later waits in it. */
function hurry() {
  const { setTimeout: later, clearTimeout: never } = globalThis;
  const waits = new Set();
  const SILENT_MS = 45_000; // after these client.js says that the gateway stopped, and the page loads again, so its timer is never held
  globalThis.soon = () => waits.size;
  globalThis.setTimeout = Object.assign((run, wait = 0, ...given) => {
    if (globalThis.held && wait >= 100 && wait < SILENT_MS) return globalThis.held.push(run);
    if (wait >= 1000) return later(run, wait, ...given);
    const id = later(() => {
      waits.delete(id);
      run(...given);
    }, Math.min(wait, 20));
    waits.add(id);
    return id;
  }, later);
  globalThis.clearTimeout = (id) => {
    waits.delete(id);
    never(id);
  };
}

const moving = "document.getAnimations().filter((one) => one.timeline === document.timeline)"; // and not what goes with a scroll
/** Whatever ends in the page. What never does is the dot, which has the clock of the window. */
const ending = `${moving}.filter((one) => one.effect.getTiming().iterations !== Infinity)`;

const { setTimeout: realTimeout, clearTimeout: realClear, Date: RealDate } = globalThis;

/** @param {string} chrome the `url` of openChrome() @param {any} first what openWorld() gives @param {{ mode?: "light" | "dark", width?: number, still?: boolean, out?: boolean }} [how] `still` is whether the person asked for less motion, and `out` if nobody is logged in */
export async function openBoth(chrome, first, { mode = "light", width = 1440, still = false, out = false } = {}) {
  const page = createBrowser(first, [], { url: first.url, chrome });
  let window;
  let isOut;
  const picture = join(newFolder(), "page.png");
  freeze(first.now);
  hurry();

  function closeWindow() {
    window?.stop?.();
    window?.close();
  }

  async function close() {
    closeWindow();
    await page.close();
    Object.assign(globalThis, { setTimeout: realTimeout, clearTimeout: realClear, Date: RealDate, held: undefined });
  }

  const resize = (width) => page.cdp("Emulation.setDeviceMetricsOverride", { width, height: HEIGHT, deviceScaleFactor: 0, mobile: false });
  const paint = (mode) => page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: mode }, ...(still ? [{ name: "prefers-reduced-motion", value: "reduce" }] : [])] });

  /** Both in a world from the beginning, with nothing of what was done before. */
  async function start(world, out) {
    isOut = out;
    closeWindow();
    const token = out ? null : world.token; // both are the same session, or each one would be the first of the list
    window = createDesktop(world, { ...createSecrets(), get: async () => token }, [String(width), String(HEIGHT)]);
    async function load() {
      await page.cdp("Page.navigate", { url: world.url });
      await page.value(`localStorage.clear(); sessionStorage.clear(); ${token ? `sessionStorage.setItem("guri", ${JSON.stringify(JSON.stringify({ token }))})` : ""}`);
      await page.cdp("Page.navigate", { url: "about:blank" });
      await page.cdp("Page.navigate", { url: world.url });
      await page.has(out ? "#door button" : LEFT);
    }
    await Promise.all([load(), window.open().then(() => window.sees(out ? "Log in" : "Channels"))]);
    const { clock: isNew } = await window.ask({ do: mode });
    if (isNew === undefined) throw new Error("the window was built from another version: build it again");
    if (still) await window.ask({ do: "still" });
  }

  try {
    await page.open();
    await resize(width);
    await page.cdp("Emulation.setTimezoneOverride", { timezoneId: Intl.DateTimeFormat().resolvedOptions().timeZone });
    await paint(mode);
    await page.cdp("Browser.grantPermissions", { browserContextId: page.context, permissions: ["notifications", "clipboardSanitizedWrite"] }); // the window needs nobody to allow them
    await page.cdp("Emulation.setFocusEmulationEnabled", { enabled: true }); // another Chrome can take it away
    await page.cdp("Emulation.setScrollbarsHidden", { hidden: true }); // they are there for a moment after each turn of the wheel
    await page.cdp("Animation.setPlaybackRate", { playbackRate: 1 }); // browser.js has it faster, and UI SDK takes what begins behind that time as something that ended
    await page.cdp("Page.addScriptToEvaluateOnNewDocument", { source: `(${freeze})(${first.now}); (${hurry})(); document.addEventListener("DOMContentLoaded", () => document.body.style.caretAnimation = "manual")` });
    await start(first, out);
  } catch (error) { // nobody else can close what opened
    await close();
    throw error;
  }

  /** What differs between the two pictures. If something does, they stay in the folder PICTURES, side by side with the difference. */
  async function differ(name, limits, known = []) {
    const all = JSON.stringify([...known, ...KNOWN]);
    const shot = page.cdp("Page.captureScreenshot", { format: "png", optimizeForSpeed: true });
    const { found, shifted } = await page.value(`(${elements})(${all})`);
    writeFileSync(picture, Buffer.from((await shot).data, "base64"));
    const asked = { page: picture, elements: found.map(({ x, y, width, height, seen }) => [x, y, width, height, Number(seen)]), shifted, few: LIMITS.word, ...COLORS };
    const { differs } = await window.ask({ compare: asked });
    const said = found.map(({ kind, name, x, y }, i) => ({ kind, name, place: [Math.floor(x * 2) / 2, Math.floor(y * 2) / 2], moved: differs.elements[i].slice(0, 2), count: differs.elements[i][2] }));
    const boxes = differs.lines.length ? await page.value(`(${boxesOf})(${JSON.stringify(differs.lines)}, ${all})`) : [];
    const wrong = [...failing([...said, ...boxes], limits).map(({ kind, name, place, count, moved }) => `${kind} "${name}" at ${place}: ${count} pixels, ${moved} away`), ...page.errors.splice(0).map((error) => `the page failed: ${error}`)];
    if (!wrong.length) return [];
    const file = join(process.env.PICTURES, `${name}.png`);
    await window.ask({ compare: { ...asked, elements: [], save: file } });
    return [...wrong, `see ${file}`];
  }

  /** Until the page has nothing left to do or to draw. What moves goes to its end, and what never ends to the instant `clock`. */
  const settle = (clock) => page.value(`(async () => {
    for (let i = 0; i < ${MOST_ROUNDS}; i++) {
      await settled();
      const all = ${ending};
      all.forEach((one) => one.finish());
      if (!all.length && !soon()) break;
    }
    await Promise.all(${moving}.map((one) => {
      one.pause();
      one.currentTime = ${clock * 1000};
      return one.ready;
    }));
  })()`);

  /** The same in both. */
  async function rest() {
    for (let i = 0; i < MOST_ROUNDS; i++) {
      const { length } = window.sent;
      const { clock } = await window.ask({});
      await settle(clock);
      if (window.sent.length === length && !globalThis.soon()) return;
      await Bun.sleep(1);
    }
  }

  /** The mouse stays there, without pressing. */
  async function hover(at) {
    for (let i = 0; i < 2; i++) await page.mouse("mouseMoved", at, "none"); // a button that the first one shows is only under the mouse with the next one
    await window.ask({ do: "move", ...at });
    await rest();
  }

  /** Back to the start screen, with nothing open or written. */
  async function leave() {
    await page.value(`location.hash = ""; document.querySelectorAll(".list").forEach((one) => one.scrollTop = 0)`); // before Escape, which stops the work of a chat
    await window.hear({ act: ["home"] });
    for (let i = 0; i < 2; i++) await Promise.all([page.press("Escape"), window.key("escape")]); // a menu, and what it has inside
    await rest();
    if (await page.value('(() => { const field = document.querySelector("#field"); field.focus(); field.setSelectionRange(0, field.value.length); return Boolean(field.value); })()')) await page.press("Backspace");
    const { field, write } = window.window();
    if (field("draft").text) {
      write("draft", "");
      await window.hear({ typed: "draft", ...field("draft") });
    }
    const empty = { x: width / 2, y: 2 }; // the last thing that was used was the mouse, and not the keys
    for (const [type, what] of [["mouseMoved", "move"], ["mousePressed", "down"], ["mouseReleased", "up"]]) await Promise.all([page.mouse(type, empty, type === "mouseMoved" ? "none" : "left"), window.ask({ do: what, ...empty })]);
    for (const x of [100, width - 100]) await window.ask({ do: "wheel", x, y: 400, by: 9_000 });
    await rest();
  }

  return {
    page, differ, close, start, rest,
    get window() { return window; },
    /** Light or dark, without going anywhere. */
    async paint(next) {
      mode = next;
      await Promise.all([paint(mode), window.ask({ do: mode })]);
      await rest();
    },
    async resize(next) {
      if (next === width) return;
      width = next;
      await Promise.all([resize(width), window.ask({ do: "size", x: width, y: HEIGHT })]);
    },
    /** Stops the time in both: what begins to move stays in its first instant. The page takes away what closes after a while even if it did not end, so what it does later waits too. */
    async hold() {
      await rest();
      await page.value("globalThis.held = []; undefined");
      globalThis.held = [];
      await page.cdp("Animation.setPlaybackRate", { playbackRate: 0 });
      await window.ask({ do: "hold" });
    },
    /** Goes some milliseconds on, to the instant `time` since hold(), and says whether each one still moves. */
    async pass(time, by) {
      const { clock, moves } = await window.ask({ pass: by });
      const left = await page.value(`(() => {
        const ending = ${ending};
        const left = Math.max(0, ...ending.map((one) => one.effect.getComputedTiming().endTime - ${time}));
        for (const one of ${moving}) one.currentTime = ending.includes(one) ? ${time} : ${clock * 1000};
        return left;
      })()`);
      return { page: left > 0, window: moves };
    },
    async goOn() {
      await page.value(`(() => { const all = held; held = undefined; ${ending}.forEach((one) => one.finish()); all.forEach((run) => run()); })()`);
      const { held } = globalThis;
      globalThis.held = undefined;
      held.forEach((run) => run());
      await page.cdp("Animation.setPlaybackRate", { playbackRate: 1 });
      await window.ask({ do: "go on" });
    },
    /** Goes to a state by its steps, from the start screen, whatever there was before. At the door only start() forgets it. */
    async goTo(...steps) {
      if (!isOut) await leave();
      for (const step of steps) {
        await step(page, window);
        await rest();
      }
    },
    /** Compares them, with the mouse in a place, or over something. */
    async look(name, mouse = { x: width / 2, y: 2 }, limits = undefined) {
      await hover(Array.isArray(mouse) ? await placeOf(page, ...mouse) : mouse);
      return differ(name, limits);
    },
  };
}
