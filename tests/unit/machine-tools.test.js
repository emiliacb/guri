/** The wait for the tools of Apple, with a macOS that is made up: what its real window does can only be seen in a Mac. */
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { askTools } from "../../plugins/machine/helper.js";
import { RELEASE } from "../../src/nono.js";
import { newFolder } from "../folders.js";
import { REAL } from "../nono.js";
import { until } from "../setup.js";

const { LINUX } = await import("../../plugins/machine/linux.js"); // it imports "guri", which setup.js has to register first

const LOOKS = ["/usr/bin/xcode-select -p", "/usr/bin/xcrun --sdk macosx --find swiftc"];
let now;
let there; // which of the two looks go well, at each time
let asked;
let said;
let spies;
const sockets = newFolder();
const { platform } = process;
beforeEach(() => {
  Object.defineProperty(process, "platform", { value: "darwin" });
  [now, asked, said] = [0, 0, []];
  spies = [
    spyOn(Date, "now").mockImplementation(() => now),
    spyOn(Bun, "sleep").mockImplementation(async (ms) => { now += Number(ms); }),
    spyOn(Bun, "spawnSync").mockImplementation(/** @type {any} */ ((command) => {
      const line = command.join(" ");
      if (line === "/usr/bin/xcode-select --install") return { success: Boolean(++asked) };
      if (line === "/usr/bin/getconf DARWIN_USER_TEMP_DIR") return { stdout: sockets };
      if (!LOOKS.includes(line)) throw new Error(`nobody expected ${line}`);
      return { success: there().includes(line) };
    })),
  ];
});
afterEach(() => {
  Object.defineProperty(process, "platform", { value: platform });
  spies.forEach((one) => one.mockRestore());
});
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

test("who comes while it waits is told the same, and the window opens again", async () => {
  there = () => [];
  let isOver = false;
  const { files } = RELEASE;
  RELEASE.files = REAL.files; // other tests leave the ones of a nono that is made up
  spies.push(spyOn(Bun, "sleep").mockImplementation(async () => {
    await new Promise((done) => setTimeout(done, 1));
    if (isOver) now = 30 * 60_000;
  }));
  try {
    const [dir, heard] = [newFolder(), []];
    const first = LINUX.open(dir, (text) => said.push(text), []);
    first.catch(() => {});
    await until(() => said.length);
    const second = LINUX.open(dir, (text) => heard.push(text), []);
    second.catch(() => {});
    expect(heard).toEqual(said);
    expect(asked).toBe(2);
    isOver = true;
    await expect(first).rejects.toThrow("are not there yet");
    await expect(second).rejects.toThrow("are not there yet");
  } finally { RELEASE.files = files; }
});
