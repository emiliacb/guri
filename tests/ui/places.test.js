/** Where to go and what to do with a row, in the two screens. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { createGateway, until } from "../setup.js";
import { DOWN, ESCAPE, LEFT, createTerminal, inkOf } from "../terminal.js";

const guri = createGateway();
const browser = createBrowser(guri);
const terminal = createTerminal(guri);
const field = () => browser.value('document.querySelector("#field").value');
const said = () => browser.value('document.querySelector(".places .problem:not([hidden])")?.innerText || document.querySelector(".toasts").innerText');

beforeAll(async () => {
  for (const path of ["sales", "terminal/trip"]) guri.create(path, "emilia");
  await terminal.open(); // one after the other: the gateway makes a second login of the same person wait while the first one is checked
  await browser.open();
  await browser.login();
}, 30_000);
afterAll(async () => {
  terminal.screen.kill();
  await browser.close();
});

test("while there is no channel, its place over the field is gray", async () => {
  const colors = () => browser.value('(({ color }) => [color, getComputedStyle(document.querySelector("#where")).color].join("|"))(getComputedStyle(document.querySelector("#where .place")))');
  await browser.still();
  const [text, quiet] = (await colors()).split("|");
  expect(text).toBe(quiet);
  await shot("label-none");
  await terminal.sees("Choose a place");
  expect(terminal.shown().split("\n").at(-3)).toContain("Message…");
  expect([...terminal.rows].sort(([a], [b]) => a - b).at(-3)[1]).toMatch(new RegExp(`\\x1b\\[(38;5;244|90|${inkOf("quiet")})m ?Choose a place ▾`)); // the prompt of who runs this has its own gray
  await browser.write("#terminal");
  await browser.opens("#terminal");
  await browser.still(); // it changes its color little by little
  expect((await colors()).split("|")[0]).not.toBe(text);
});

test("in the browser a place that is written is created, also with spaces", async () => {
  await browser.write("#terminal/'new trip'");
  await browser.opens("#terminal/new trip");
  await browser.write("#terminal/'other");
  await until(async () => (await said()).includes("a quote is not closed"), "the error");
  expect(await field()).toBe("#terminal/'other");
  await browser.value('document.querySelector("#field").value = ""');
  await browser.write("#nothing/x");
  await until(async () => (await said()).includes("there is no channel #nothing"), "the other error");
  await browser.write("#terminal");
  await browser.opens("#terminal");
});

test("in the terminal too", async () => {
  await terminal.press("#'my sales'\r");
  await until(() => guri.exists("my sales"));
  await until(() => terminal.shown().split("\n").at(-1).includes("#my sales"));
  await terminal.press("#sales/'new");
  await terminal.press("\r");
  await terminal.sees("a quote is not closed");
  await terminal.sees("#sales/'new");
  await terminal.press("\x05\x15", "#terminal/'n");
  await terminal.sees("#terminal/new trip");
  await terminal.press("\t");
  await terminal.sees("#terminal/'new trip'");
  await terminal.press("\r", "@nobody\r");
  await terminal.sees("there is nobody called nobody");
  expect(terminal.shown().split("\n").at(-1)).toContain("#terminal/new trip");
});

/** A picture of the page, with SHOTS as the folder. */
async function shot(name) {
  if (!process.env.SHOTS) return;
  for (const theme of ["light", "dark"]) {
    await browser.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
    await Bun.sleep(250);
    await Bun.write(`${process.env.SHOTS}/${name}-${theme}.png`, Buffer.from((await browser.cdp("Page.captureScreenshot")).data, "base64"));
  }
}
const small = () => browser.value('document.activeElement.matches(".small") ? document.activeElement.value : null');
const fieldHas = (text) => until(async () => await small() === text, () => `the small field has ${text}`);
const isClosed = () => until(() => browser.value('![...document.querySelectorAll(".small")].some((one) => one.offsetWidth) && document.activeElement.id === "field"'), "the small field is closed, and the input has the keys");

test("in the browser a channel gets its name in its row, also with a key", async () => {
  await browser.press("ArrowLeft");
  await until(async () => (await browser.rows("left")).includes(">"), "the sidebar has the keys");
  while (!(await browser.rows("left")).includes(">·trip")) await browser.press("ArrowDown");
  await browser.cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "r", code: "KeyR", windowsVirtualKeyCode: 82, modifiers: 2 });
  await fieldHas("trip");
  await shot("rename");
  await browser.write("Lоng");
  await until(async () => (await said()).includes("cannot mix"), "the error");
  await browser.value("document.activeElement.select()");
  await browser.write("long trip");
  await until(() => guri.exists("terminal/long trip"));
  await until(async () => (await browser.rows("left")).includes(">·long trip"), "its row is still chosen");
  await browser.press("Escape");
});

test("in the terminal a channel gets its name in its row", async () => {
  await terminal.press("#terminal\r", LEFT);
  await until(async () => { await terminal.press(DOWN); return terminal.chosen().includes("new trip"); });
  await terminal.sees("Ctrl+O options · Ctrl+R renames");
  await terminal.press("\x12");
  await terminal.sees("Enter renames it · Escape cancels");
  await terminal.press(`X${LEFT.repeat(5)}Y`, ESCAPE);
  await until(() => terminal.listed().includes("new trip"), () => terminal.shown());
  await terminal.press("\x12", "\x15", "\x1b[200~old\n trip\x1b[201~");
  await until(() => terminal.listed().includes("old trip"), () => terminal.shown());
  await terminal.press("\r");
  await until(() => guri.exists("terminal/old trip"));
  await terminal.chooses("old trip");
  await terminal.press(ESCAPE);
});

const drawer = () => browser.value('[...document.querySelectorAll(".option")].filter((one) => one.checkVisibility()).map((one) => (one.matches(".chosen, [data-highlighted]") ? ">" : "") + one.innerText.trim()).join()');
const lists = (text) => until(async () => await drawer() === text, async () => `${text}, and not ${await drawer()}`);
const erase = () => browser.value('document.activeElement.select()');

test("in the browser a click on the place finds another one, or creates it", async () => {
  await browser.write("#terminal");
  await browser.opens("#terminal");
  await browser.cdp("Input.insertText", { text: "a draft" });
  await shot("label-channel");
  await browser.clickOn("#where .place", "terminal");
  await fieldHas("terminal");
  expect((await drawer()).split(",").length).toBeGreaterThan(4);
  expect((await drawer()).split(",").at(-1)).toBe(">terminal"); // next to the name
  await browser.cdp("Input.insertText", { text: "trip" });
  await lists("Create #trip,terminal/old trip,>terminal/long trip");
  await browser.press("ArrowUp");
  await lists("Create #trip,>terminal/old trip,terminal/long trip");
  await shot("place-list");
  await browser.press("Enter", "\r");
  await browser.opens("#terminal/old trip");
  await isClosed();
  expect(await field()).toBe("a draft");

  await browser.cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "g", code: "KeyG", windowsVirtualKeyCode: 71, modifiers: 2 });
  await browser.settled();
  await isClosed(); // it has no shortcut
  await browser.click(".find");
  await fieldHas("");
  await browser.cdp("Input.insertText", { text: "terminal/a new place" });
  await lists(">Create #terminal/a new place");
  await browser.settled(); // an Enter before the search answers creates nothing
  await browser.press("Enter", "\r");
  await browser.opens("#terminal/a new place");
  expect([guri.exists("terminal/a new place"), await field()]).toEqual([true, "a draft"]);

  await browser.clickOn("#where .place", "terminal");
  await fieldHas("terminal/a new place");
  await browser.write("#terminal/Not] this");
  await until(() => browser.value('document.querySelector(".places .options").innerText === "Nothing has that name"'), "a name that cannot be made is not offered");
  expect(await small()).toBe("#terminal/Not] this");
  await erase();
  await browser.cdp("Input.insertText", { text: "sales" });
  await until(async () => (await drawer()).endsWith(">sales"), drawer);
  await browser.clickOn(".option", "sales");
  await browser.opens("#sales");
  await browser.clickOn("#where .place", "sales");
  await fieldHas("sales");
  for (const type of ["mousePressed", "mouseReleased"]) await browser.mouse(type, { x: 650, y: 200 });
  await isClosed();
  expect([await browser.place(), await field()]).toEqual([expect.stringContaining("#sales"), "a draft"]);
  await browser.value('document.querySelector("#field").value = ""');
});

test("in a narrow page the sidebars open from the header", async () => {
  await browser.cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 2, mobile: false });
  await until(() => browser.value("innerWidth === 390 && !document.querySelector('#left').offsetWidth && document.querySelector('#header [aria-label=\"Show the left sidebar\"]').offsetWidth > 0"), "it is narrow");
  await shot("narrow");
  const isSeen = () => browser.value('((box) => box.width > 0 && box.right > 0 && box.left < innerWidth)(document.querySelector("#left").getBoundingClientRect())');
  expect(await isSeen()).toBe(false);
  await browser.clickOn("#header [aria-label='Show the left sidebar']", "");
  await until(isSeen, "the left one");
  await shot("narrow-left");
  await browser.press("Escape");
  await until(async () => !await isSeen(), "the left one is away");
  await browser.clickOn("#where .place", "sales");
  await fieldHas("sales");
  await shot("narrow-field");
  expect(await browser.value("document.documentElement.scrollWidth")).toBe(390);
  await browser.press("Escape");
  await browser.cdp("Emulation.clearDeviceMetricsOverride");
});

test("the list of the commands has only the few that there are, in the two screens", async () => {
  const names = "/help,/clear,/compact,/settings,/quit";
  await browser.press("/", "/");
  await until(() => browser.value('Boolean(document.querySelector("#words .option"))'), "the list");
  expect(await browser.value('((list) => list.firstChild.offsetWidth > list.offsetWidth - 20)(document.querySelector("#words"))')).toBe(true);
  expect((await browser.value('[...document.querySelectorAll("#words .option span")].map((one) => one.textContent.split(" ")[0]).join()'))).toBe(names);
  await browser.value('document.querySelector("#field").value = ""');
  await terminal.press("/");
  await terminal.sees("/compact");
  expect([...terminal.shown().matchAll(/│ {1,2}(\/\w+)/g)].map(([, name]) => name).join()).toBe(names);
  await terminal.press("\x15");
});

test("a click on a subchannel opens it", async () => {
  await browser.write("#terminal");
  await browser.opens("#terminal");
  await browser.click(".opened-go", "long trip");
  await browser.click(".opened-go", "a new place");
  await browser.opens("#terminal/a new place");
});

test("what a channel has is seen while it is chosen, with the key of its options", async () => {
  guri.editChannel(guri.channelId("sales"), { goal: "sell ten boats" });
  await terminal.press("#'my sales'\r", LEFT);
  await until(async () => { await terminal.press(DOWN); return terminal.chosen().includes("#sales"); });
  await terminal.sees("sell ten boats");
  await terminal.sees("· Ctrl+O options");
  await terminal.press(ESCAPE);
});

test("the options of a row are the same in the two screens", async () => {
  await browser.write("#sales");
  await browser.opens("#sales");
  await browser.press("ArrowLeft");
  await until(async () => (await browser.rows("left")).includes(">"), "the sidebar has the keys");
  while (!(await browser.rows("left")).includes(">terminal")) await browser.press("ArrowDown");
  await browser.cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "o", code: "KeyO", windowsVirtualKeyCode: 79, modifiers: 2 });
  const titles = () => browser.value('[...document.querySelectorAll(".menu .item")].filter((one) => one.checkVisibility()).map((one) => one.querySelector("span").textContent).join()');
  await until(titles, "the menu");
  await shot("options");
  const inBrowser = await titles();
  await browser.press("Escape");

  await terminal.press("#sales\r", LEFT);
  await until(async () => { await terminal.press(DOWN); return terminal.chosen().includes("#terminal"); });
  await terminal.press("\x0f");
  await terminal.sees("Enter chooses · ↑ ↓ move · Escape goes back");
  const inTerminal = terminal.shown().split("\n").flatMap((row) => row.match(/│ {1,2}([A-Z][^│]*?)( ›)? *│/)?.[1].trim() ?? []);
  expect(inTerminal.join()).toBe("Open,See what is inside,Add to favorites,Notify me of,Task finder ›        On,People and agents,Search inside,New channel inside,Rename,Change picture"); // the last ones are below
  expect(inBrowser).toBe("Open,Add to favorites,Notify me of,Task finder,People and agents,Search inside,New channel inside,Rename,Change picture,Leave the channel"); // what is inside has a button of its own
});

test("in the terminal each option does what it says", async () => {
  await terminal.press("\x1b[B", "\r");
  await until(() => terminal.chosen().includes("#terminal") && terminal.listed().includes("made here") === false && terminal.listed().includes("old trip"));
  await terminal.press("\x0f", DOWN, DOWN, DOWN, "\r");
  await terminal.sees("✓ As usual: only what is for me");
  await terminal.press(ESCAPE);
  await terminal.sees("New channel inside");
  await terminal.press(DOWN, DOWN, DOWN, DOWN, "\r");
  await terminal.sees("Enter goes · ↑ ↓ choose · Escape cancels");
  await terminal.press("made here", "\r");
  await until(() => guri.exists("terminal/made here"));
});

test("in the terminal the field of a new channel finds the ones that there are, and Escape leaves it", async () => {
  await terminal.press("#sales\r", LEFT);
  await until(async () => { await terminal.press(DOWN); return terminal.chosen().includes("#terminal"); });
  await terminal.press("\x0f", DOWN, DOWN, DOWN, DOWN, DOWN, DOWN, DOWN, "\r", "old", "\t", "\x12"); // the last two write nothing
  await terminal.sees("#terminal/old trip");
  await terminal.sees("Create #terminal/old");
  await terminal.press(ESCAPE);
  await until(() => !terminal.shown().includes("Create #terminal/old"));
  expect(terminal.shown().split("\n").at(-1)).toContain("#sales");
  expect(guri.exists("terminal/old")).toBe(false);
});

test("in the two screens a channel inside the conversation with an agent asks for its goal, and the agent starts", async () => {
  const progressOf = (path) => guri.chats.rowOf(guri.channelId(path));
  await browser.press("Escape"); // a sidebar had the keys
  await browser.write("@guri/plan");
  await browser.has(".dialog", "The goal of guri/plan");
  await shot("goal");
  await browser.press("Escape");
  await isClosed();
  expect(guri.exists("guri/emilia/plan")).toBe(false);
  await browser.clickOn("#where .place", "sales");
  await browser.has(".places .option");
  await browser.write("@guri/plan");
  await browser.has(".dialog", "The goal of guri/plan");
  await browser.cdp("Input.insertText", { text: "the plan is written" });
  await browser.has(".option", "the plan is written");
  await browser.press("Enter", "\r");
  await browser.opens("plan");
  expect(progressOf("guri/emilia/plan")).toMatchObject({ by: "emilia", agent: "guri" });

  await terminal.press("@guri/trip\r");
  await terminal.sees("The goal of guri/trip");
  await terminal.press("the hotel is booked");
  await terminal.sees("Create @Guri/trip");
  await terminal.press("\r");
  await until(() => terminal.shown().split("\n").at(-1).includes("guri/trip"), terminal.shown);
  expect(progressOf("guri/emilia/trip")).toMatchObject({ by: "emilia", agent: "guri" });
});

test("in the browser the plus of an agent asks for a name, and then for the goal", async () => {
  await browser.clickOn("#left .row:not(.plain) .name", "guri", "right");
  await browser.click(".menu .item", "inside");
  await browser.has("#left .naming .small");
  await browser.write("menu");
  await browser.has(".dialog", "The goal of guri/menu");
  await browser.write("the menu is chosen");
  await browser.opens("menu");
  expect(guri.chats.has(guri.channelId("guri/emilia/menu"))).toBe(true);
});

test("in a narrow page a long name leaves room for where it is, and nothing goes under the buttons", async () => {
  const long = "a very long name of a page that somebody wrote without thinking of the phones";
  for (const path of ["wiki", `wiki/${long}`, "sales/north", "sales/north/a client", "sales/north/a client/the order of march"]) guri.create(path, "emilia");
  await browser.press("Escape"); // a sidebar with the keys would open over the page
  await until(() => browser.value('document.activeElement.id === "field"'), "the text has the keys");
  await browser.cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 760, deviceScaleFactor: 2, mobile: false });
  await until(() => browser.value("innerWidth === 390 && !document.querySelector('#left').offsetWidth"), "it is narrow");
  for (const [place, title] of [["#sales/north/'a client'/'the order of march'", "the order of march"], [`#wiki/'${long}'`, `A${long.slice(1)}`]]) {
    await browser.write(place);
    await until(() => browser.value(`document.querySelector("#header .last .said")?.textContent === ${JSON.stringify(title)}`), title);
    const [isInside, isWhole, least] = await browser.value(`(() => {
      const all = [...document.querySelectorAll("#header h1 > *")];
      const [first] = all;
      const end = document.querySelector("#header .more").getBoundingClientRect().left;
      return [all.every((one) => one.getBoundingClientRect().right <= end), first.scrollWidth <= first.clientWidth, Math.min(...all.filter((one) => one.matches(".part")).map((one) => one.offsetWidth))];
    })()`);
    expect([place, isInside, isWhole]).toEqual([place, true, true]);
    expect(least, place).toBeGreaterThanOrEqual(26);
  }
  await browser.cdp("Emulation.clearDeviceMetricsOverride");
});
