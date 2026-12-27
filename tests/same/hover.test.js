/** What has the mouse over it has to look the same in the page and in the window, with its hint, which comes when the mouse stays. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { LEFT, RUNS, click, go, mouse, openBoth, options, placeOf, section } from "./both.js";

/** What there is on the screen, and what the mouse goes over in it, with its text if it is not the first one. */
const PLACES = [
  ["a conversation", [go("ideas")], [["#left .view-link", "Board"], [".find"], ["#left .plain button"], [LEFT, "ideas"], [LEFT, "sales"], [LEFT, "terminal"], [LEFT, "ana"], [".me"],
    ['#header button[aria-label$="right sidebar"]'], ['#header button[aria-label^="What to do"]'], ["#right .agent", "All"], ['#right .agent[aria-label="The work of claude"]'], ["#right .job", "prices page"], ["#right .job", "new header"], ["#right .archive button"],
    [".message", "maybe"], [".changed"], [".code"], ["button.place"], ["#box .add"], ["#under button"], [".send"]]],
  ["a message", [go("ideas"), mouse(".message", "maybe", "move")], [[".message .edit"]]],
  ["the menu of a channel", [go("ideas"), options], [[".menu .item", "Notify"], [".menu .item", "Rename"]]],
  ["where to go", [go("ideas"), click("button.place")], [[".popup .option", "sales"]]],
  ["a card of chats", [go("website")], [[".together"]]],
  ["a message of a chat", [go("website"), mouse(".message", "", "move")], [[".message .icon-button"]]],
  ["the wiki", [click("#left .view-link", "Wiki")], [["#left .links .row", "Lisbon"], ["#left .links ui-tooltip-trigger button"], [".page-link"], [".page-link.missing"], [".mode"], [".part .changed"], [".part .verify"]]],
  ["the board", [click("#left .view-link", "Board")], [[".goal-card"]]],
  ["the routines", [click("#left .view-link", "Routines")], [[".entry"]]],
  ["what a chat asks", [click("#right .job", "prices page")], [["#question .option", "Year"], ["#question button", "Month"], ["#right .job", "prices page"]]],
  ["the profile", [section("Profile")], [[".sections button", "People"], ["#page .page button", "Change"], ["#page .page button", "Another"], [".dot-choice"]]],
  ["the people", [section("People")], [["button.setting", "@ana"]]],
  ["the plugins", [section("Plugins")], [["[role=switch]"]]],
];

describe.skipIf(!RUNS).each([["light"], ["dark"]])("in %s", (mode) => {
  let sides;

  beforeAll(async () => { sides = await openBoth(mode, 1440); }, 30_000);
  afterAll(() => sides?.close());

  describe.each(PLACES)("%s", (name, before, all) => {
    test.each(all)("%s %s", async (selector, text = "") => {
      await sides.goTo(...before);
      expect(await sides.look(`over ${name} ${selector.replace(/\W+/g, " ").trim()} ${text}`, await placeOf(sides.page, selector, text))).toEqual([]);
    }, 20_000);
  });
});
