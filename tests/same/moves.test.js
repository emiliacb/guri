/** What moves in the page and in the window has to be the same picture at the same instants, and to end at the same time. The time is stopped in both, and the test moves it. */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { CLOSING, MOVING } from "./same.js";
import { LEFT, RUNS, click, go, menuOf, mouse, openBoth, openChrome, openWorld, options, press, section, view } from "./both.js";

const { PICTURES } = process.env;
const IS_ASKED = RUNS && Boolean(PICTURES); // they take minutes, so they are for who asks for them, with the folder for the pictures
if (IS_ASKED) mkdirSync(PICTURES, { recursive: true });

const INSTANTS = [0, 0.1, 0.25, 0.45, 0.7, 0.95, 1]; // parts of what the longest one lasts

/** With less motion Rune fades what closes with a curve of its own, and what takes 200 ms in 180, so only the first and the last instant of them are the same. */
const OF_RUNE = /closes|notice goes|dialog opens|comes up|filters/;

const away = async (page, window) => { for (const [type, what] of [["mousePressed", "down"], ["mouseReleased", "up"]]) await Promise.all([page.mouse(type, { x: 1100, y: 500 }), window.ask({ do: what, x: 1100, y: 500 })]); };
const sidebar = (page, window) => Promise.all([page.cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "b", code: "KeyB", windowsVirtualKeyCode: 66, modifiers: 4 }), window.key("cmd+b")]);
const notice = () => world.notice("the disk of the gateway is almost full");

/** What the person does before, with the time running, then how long the longest thing that moves lasts in the page, and what begins it. The hints are not here: Rune has one curve for them, which is not the one of the page. */
const MOVES = {
  "a menu opens": [[go("#ideas")], 150, options],
  "a menu closes": [[go("#ideas"), options], 150, away],
  "the menu of a row opens": [[go("#ideas"), mouse(LEFT, "website", "move")], 150, menuOf("website")],
  "where to go opens": [[go("#ideas")], 150, click("button.place")],
  "where to go closes": [[go("#ideas"), click("button.place"), mouse(".popup input", "", "move")], 150, away],
  "the menu of the person opens": [[go("#ideas")], 150, click(".me")],
  "a menu inside another opens": [[go("#ideas"), options], 150, click(".menu .item", "Notify")],
  "a dialog opens": [[section("Profile")], 200, click("#page .page button", "Change")],
  "a dialog closes": [[section("Profile"), click("#page .page button", "Change")], 125, click(".dialog button", "Cancel"), CLOSING],
  "a notice comes": [[go("#ideas")], 200, notice],
  "a notice goes": [[go("#ideas"), notice], 125, click(".toast button"), CLOSING],
  "a switch turns on": [[section("Plugins")], 180, click("[role=switch]")],
  "one of a list opens": [[section("Shortcuts")], 150, click("button.setting", "More shortcuts")],
  "what is inside a channel opens": [[go("#ideas"), mouse(LEFT, "terminal", "move")], 150, click("#left .turn")],
  "an agent asks": [[go("#ideas")], 200, click("#right .job", "prices page")],
  "the sidebar beside the conversation goes": [[go("#ideas")], 200, click('#header button[aria-label$="right sidebar"]')],
  "the sidebar beside the conversation comes": [[go("#ideas"), click('#header button[aria-label$="right sidebar"]')], 200, click('#header button[aria-label$="right sidebar"]')],
  "the filters open": [[view("Board")], 200, click(".filter-button")],
  "the filters close": [[view("Board"), click(".filter-button")], 200, click(".filter-button")],
  "a button goes down": [[section("Profile")], 160, mouse("#page .page button", "Change", "move", "down")],
  "a button comes up": [[section("Profile"), mouse("#page .page button", "Change", "move", "down")], 200, mouse("#page .page button", "Change", "up")],
};

/** What is there at once: what the keys do, and the way to another channel. */
const AT_ONCE = {
  "all the keys, with the keys": [[go("#ideas"), mouse("#where", "", "move"), press("Backspace")], press("?")],
  "no keys any more, with the keys": [[go("#ideas"), mouse("#where", "", "move"), press("Backspace"), press("?")], press("Escape")],
  "no menu any more, with the keys": [[go("#ideas"), options], press("Escape")],
  "the sidebar beside the conversation, with the keys": [[go("#ideas"), sidebar], sidebar],
  "another channel": [[go("#ideas")], click(LEFT, "terminal")],
};

/** Where the right sidebar goes over the conversation. */
const NARROW = {
  "the sidebar comes": [[go("#ideas")], 476, click('#header button[aria-label$="right sidebar"]')],
  "the sidebar goes": [[go("#ideas"), click('#header button[aria-label$="right sidebar"]'), mouse("#right h2", "", "move")], 476, click(".backdrop")],
};

/** With less motion what is below a channel that opens fades for longer than what it has inside. */
const CALM = { ...MOVES, "what is inside a channel opens": MOVES["what is inside a channel opens"].with(1, 300) };

/** The same with less motion, where it does not come from the side. */
const FADING = Object.fromEntries(Object.entries(NARROW).map(([name, [before, , begin]]) => [name, [before, 150, begin]]));

/** A menu that moves in another way in the page, to know that it would be found. */
const WRONG = {
  "a menu that takes 50 ms more": "transition-duration: 200ms",
  "a menu that does not move": "transition: none",
  "a menu with another curve": "transition-timing-function: linear",
  "a menu that only fades": "transform: none",
};

let chrome;
let world;

beforeAll(async () => { if (IS_ASKED) [chrome, world] = await Promise.all([openChrome(), openWorld("demo")]); }, 30_000);
afterAll(() => Promise.all([chrome?.close(), world?.close()]));

describe.skipIf(!IS_ASKED).each([["light", 1440, false, MOVES], ["light", 1000, false, NARROW], ["dark", 1440, false, MOVES], ["dark", 1000, false, NARROW], ["light", 1440, true, CALM], ["light", 1000, true, FADING]])("in %s, %i wide, less motion: %p", (mode, width, still, moves) => {
  let sides;

  beforeAll(async () => { sides = await openBoth(chrome.url, world, { mode, width, still }); }, 30_000);
  afterAll(() => sides?.close());

  /** What is wrong in each instant of something that begins with the time stopped. */
  async function wrongIn(name, [before, lasts, begin, ...known], parts = still && OF_RUNE.test(name) ? [0, 1] : INSTANTS) {
    await sides.goTo(before);
    const { page, window } = sides;
    const wrong = [];
    let last = 0;
    const pass = async (time) => {
      const moves = await sides.pass(time, time - last);
      last = time;
      return moves;
    };
    await sides.hold();
    try {
      await begin(page, window);
      await Bun.sleep(300);
      for (const part of parts) {
        const time = part * lasts + (part === 1 ? 10 : 0);
        const moves = await pass(time);
        if (still ? moves.page && part === 1 : moves.page !== part < 1) wrong.push(`the page ${moves.page ? "still moves" : "is still"} at ${time} ms`);
        if (!still && part <= 0.7 && !moves.window) wrong.push(`the window is still at ${time} ms`); // near the end it has nothing left to draw
        for (const one of await sides.differ(`${name} ${Math.round(time)}`, part > 0 && part < 1 ? MOVING : undefined, known)) wrong.push(`at ${time} ms: ${one}`);
        if (wrong.length > 20) return wrong;
      }
      if ((await pass(lasts + 110)).window) wrong.push("the window draws when nothing moves");
    } finally {
      await sides.goOn();
    }
    if (wrong.length && !wrong.some((one) => one.includes(": see "))) wrong.push(`see ${join(PICTURES, name)} *.png`);
    return wrong;
  }

  test.each(Object.entries(moves))("%s", async (name, move) => { expect(await wrongIn(name, move)).toEqual([]); }, 30_000);
  if (width < 1440 || still) return;

  test.each(Object.entries(AT_ONCE))("%s", async (name, [before, begin]) => {
    await sides.goTo(before);
    await sides.hold();
    try {
      await begin(sides.page, sides.window);
      await Bun.sleep(300);
      for (const time of [0, 300]) {
        await sides.pass(time, time);
        expect(await sides.differ(`${name} ${time}`)).toEqual([]);
      }
    } finally {
      await sides.goOn();
    }
  }, 30_000);

  test("the dot of who works", async () => {
    await sides.goTo([click("#right .job", "test on phones"), mouse("#where", "", "move")]);
    await sides.hold();
    try {
      for (let time = 0; time <= 1600; time += 200) {
        await sides.pass(time, time && 200);
        expect(await sides.differ(`the dot of who works ${time}`)).toEqual([]);
      }
    } finally {
      await sides.goOn();
    }
  }, 30_000);

  test.each(Object.entries(WRONG))("it finds %s", async (name, style) => {
    const [before, lasts, begin] = moves["a menu opens"];
    const wrong = [before, lasts, async (page, window) => {
      await page.value(`wrong = new CSSStyleSheet(); wrong.replaceSync(".menu { ${style} !important }"); document.adoptedStyleSheets.push(wrong)`);
      await begin(page, window);
    }];
    expect(await wrongIn("a menu as it is", moves["a menu opens"], [0, 0.25, 0.45, 1])).toEqual([]);
    try {
      expect(await wrongIn(name, wrong, [0, 0.25, 0.45, 1])).toContainEqual(expect.stringMatching(/pixels|moves|still/));
    } finally {
      await sides.page.value("document.adoptedStyleSheets = document.adoptedStyleSheets.filter((one) => one !== wrong); undefined");
    }
  }, 30_000);
});
