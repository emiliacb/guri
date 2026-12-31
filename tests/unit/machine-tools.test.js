/** The wait for the tools of Apple, with a macOS that is made up: what its real window does can only be seen in a Mac. */
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { askTools } from "../../plugins/machine/helper.js";

const LOOKS = ["/usr/bin/xcode-select -p", "/usr/bin/xcrun --sdk macosx --find swiftc"];
let now;
let there; // which of the two looks go well, at each time
let asked;
let said;
let spies;
beforeEach(() => {
  [now, asked, said] = [0, 0, []];
  spies = [
    spyOn(Date, "now").mockImplementation(() => now),
    spyOn(Bun, "sleep").mockImplementation(async (ms) => { now += Number(ms); }),
    spyOn(Bun, "spawnSync").mockImplementation(/** @type {any} */ ((command) => {
      const line = command.join(" ");
      if (line === "/usr/bin/xcode-select --install") return { success: Boolean(++asked) };
      if (!LOOKS.includes(line)) throw new Error(`nobody expected ${line}`);
      return { success: there().includes(line) };
    })),
  ];
});
afterEach(() => spies.forEach((one) => one.mockRestore()));
const ask = () => askTools((text) => said.push(text));

test("a Mac that has the tools is asked nothing", async () => {
  there = () => LOOKS.slice(0, 1);
  await ask();
  expect([asked, said, now]).toEqual([0, [], 0]);
});

test("without them macOS is asked once, and guri goes on when the compiler is there, not only its folder", async () => {
  there = () => LOOKS.slice(0, now < 60_000 ? 0 : now < 90_000 ? 1 : 2);
  await ask();
  expect([asked, said.length, now]).toEqual([1, 1, 90_000]);
  expect(said[0]).toContain("click Install");
});

test("if nobody installs them it ends, and says what to do where no window opens", async () => {
  there = () => [];
  await expect(ask()).rejects.toThrow(/are not there yet.*ssh.*log in to the desktop of that Mac and run xcode-select --install/);
  expect([asked, now]).toEqual([1, 30 * 60_000]);
});
