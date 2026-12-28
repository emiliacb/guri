/** The wiki in the browser, with the mouse and with the keyboard. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../browser.js";
import { addChats, createGateway, until } from "../setup.js";

const guri = createGateway();
const { cdp, click, close, errors, gone, has, login, ofPart, open, opens, press, settled, unfold, value, write } = createBrowser(guri);
const type = (text) => cdp("Input.insertText", { text });
const names = async (text) => {
  await has("#left .small");
  await value('document.activeElement.select?.()');
  await write(text);
};
const mode = async (name) => {
  await click("#header .more");
  await click(".menu .item", name);
  await gone(".menu");
};
/** What a Mac does with these keys, which the browser has to be told. */
const cmd = (command) => cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Unidentified", commands: [command] });
/** Goes to the end of the page that is open, to write. */
const writes = async (how = "Live preview") => {
  await mode(how);
  await click(".writer > .rubric > div > div");
  await cmd("moveToEndOfDocument");
};
const saves = async () => {
  await click(".turns .mode");
  await until(() => value('document.querySelector(".turns .mode").ariaLabel === "Edit"'), "it is saved");
};
/** Writes the page that is open, after what it says. */
const adds = async (text) => {
  await writes();
  await type(text);
  await saves();
  await mode("Preview");
};
const written = () => value('[...document.querySelectorAll(".writer > .rubric > div > div")].map((line) => line.textContent).join("\\n")');
const title = (text) => has(".wiki h1", text);

beforeAll(async () => {
  await open();
  await login();
}, 30_000);
afterAll(close);

test("a page is written in its place, and is read with its links", async () => {
  await click("#left .view-link", "Wiki");
  await click(".stop.button", "New page");
  await until(() => value('document.activeElement.matches(".small")'), "the field of its name");
  await write("notes");
  await title("Notes");
  await unfold("Wiki");
  await has(".wiki .quiet", "Nothing here yet.");
  expect(await value('getComputedStyle(document.querySelector("footer")).opacity')).toBe("0");
  await type("lost"); // there is nowhere to write
  expect(await value('document.querySelector("#field").value')).toBe("");
  await has(".mode[aria-label=Edit]");
  await adds("We go to [[Lisbon trip]] in `[[code]]`");
  await has(".part", "We go to Lisbon trip in [[code]]");
  await gone(".wiki .quiet", "Nothing here yet");
  await click(".page-link.missing", "Lisbon trip");
  await title("Lisbon trip");
  await opens("Lisbon trip");
  await has(".lists", "Links to this page");
  expect(await value('document.querySelector(".wiki article").innerText')).toMatch(/Nothing here yet[^]*Links to this page/);
  await click("#left .row .open", "Notes");
  await has(".page-link:not(.missing)", "Lisbon trip");
});

test("a page is made from the list, alone or inside another one, and gets another name", async () => {
  await ofPart("Wiki", "New page");
  await names("prices");
  await title("Prices");
  await click("#left .row .open", "Lisbon trip");
  await title("Lisbon trip");
  await click("#left .row.current .open");
  await click("#left .row.current [aria-label='What to do with it']");
  await click(".menu .item", "New page inside");
  await names("museums");
  await title("Museums");
  await click("#left .row.current .open");
  await click("#left .row.current [aria-label='What to do with it']");
  await click(".menu .item", "Rename");
  await names("where to eat");
  await title("Where to eat");
  await opens("Where to eat");
});

test("a page is read by its title everywhere, and is never called a channel", async () => {
  expect(await value('document.querySelector("#chat").innerText.toLowerCase().includes("wiki/lisbon")')).toBe(false);
  expect(await value('document.querySelector("#header h1").textContent + "|" + document.title')).toBe("Wiki/Lisbon trip/Where to eat|Where to eat · guri");
  await click(".find");
  await type("where to");
  await has(".option", "Where to eat");
  expect(await value('[...document.querySelectorAll(".option")].some((one) => one.textContent.includes("#wiki"))')).toBe(false);
  expect(await value('[...document.querySelectorAll(".option")].find((one) => one.textContent.includes("Where to eat")).querySelector(".icon").getAttribute("style")')).toContain("/book.svg");
  await press("Escape");
  await gone(".option");
  await click("#header [aria-label='What to do with it']");
  await has(".menu", "Notify me of");
  expect(await value('document.querySelector(".menu .label")')).toBeNull();
  await press("Escape");
  await gone(".menu");
});

test("a page is changed where it is, with its changes", async () => {
  await adds("Two places near the river");
  await has(".part .changed", "Edited and verified by emilia, ");
  await writes();
  await type(", open on Mondays");
  await press("Enter", "\r"); // a line more
  await saves();
  await mode("Preview");
  await has(".part .text", "Two places near the river, open on Mondays");
  await click(".part .changed", "Edited and verified by emilia");
  await click(".change .open", "emilia changed the text");
  await has(".change .rubric-changes", "Two places near the river");
  await click(".change .button", "Restore what it said before");
  await until(async () => { const text = await value('document.querySelector(".part .text")?.innerText'); return text === "Two places near the river"; }, "the page as it was");
});

test("what is half written in a page waits there while another one is open", async () => {
  await writes();
  await cmd("selectAll");
  await type("Closed in autumn");
  await click("#left .row .open", "Lisbon trip");
  await title("Lisbon trip");
  await gone(".part.writable");
  await click("#left .row .open", "Where to eat");
  await title("Where to eat");
  await has(".part.writable .writer", "Closed in autumn");
  await saves();
  await mode("Preview");
  await has(".part .text", "Closed in autumn");
});

test("who saves over a page that somebody else changed is told, and nothing is lost", async () => {
  const channel = guri.channelId("wiki/lisbon trip/where to eat");
  await writes();
  await type(" and in winter");
  const { page } = await guri.call("GET /wiki", { channel }, { person: "emilia" });
  await guri.call("PATCH /wiki/pages", { channel, text: "By ana", from: page.body.from }, { person: "emilia" });
  await click(".turns .mode");
  await has(".part .problem", "changed it while you were writing");
  await saves();
  await mode("Preview");
  await has(".part .text", "and in winter");
  await click(".part .changed", "Edited and verified by emilia");
  await until(() => value('document.querySelectorAll(".change .open").length === 5'), "all the changes");
  await press("Escape");
});

test("the headings of a page go to their place, and below it is who links to it", async () => {
  const save = async (name, text) => {
    const channel = guri.channelId(name);
    const { page } = await guri.call("GET /wiki", { channel }, { person: "emilia" });
    await guri.call("PATCH /wiki/pages", { channel, text, from: page.body.from }, { person: "emilia" });
  };
  const lines = Array.from({ length: 40 }, (_, i) => `line ${i}`).join("\n\n");
  await save("wiki/prices", `# Flights\n\n${lines}\n\n## Hotel\n\nFor the [[Lisbon trip]]\n\n${lines}`);
  await click("#left .row .open", "Prices");
  await has(".wiki .text h2", "Hotel");
  await press("ArrowDown"); // the text
  await press("ArrowUp"); // the last heading
  await press("Enter", "\r");
  const top = 'Math.round(document.querySelector(".wiki .text h2").getBoundingClientRect().top - document.querySelector(".wiki").closest(".page").getBoundingClientRect().top)';
  await until(async () => { const at = await value(top); return at >= 0 && at < 60; }, "the heading is at the top");
  await press("c", "c"); // it went there, so nothing is chosen
  await gone(".wiki .stop.chosen");
  await click("#left .row .open", "Lisbon trip");
  await click(".linked", "For the Lisbon trip");
  await title("Prices");
  await click("#left .row .open", "Lisbon trip");
  await click("#left .row .open", "Where to eat");
  await title("Where to eat");
});

test("the titles of a page are at its side, or behind a button, and the read one is marked", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1512, height: 900, deviceScaleFactor: 1, mobile: false });
  await click("#left .row .open", "Prices");
  await has(".outline h2", "On this page");
  const reading = (name) => until(async () => await value('document.querySelector(".outline .reading")?.textContent') === name, `${name} is marked`);
  await reading("Flights");
  await value('document.querySelector(".wiki").closest(".page").scrollTop = 1e6');
  await reading("Hotel");
  await click(".outline-title", "Flights");
  await reading("Flights");
  for (const how of ["Live preview", "Source"]) {
    await mode(how);
    await click(".outline-title", "Hotel");
    await reading("Hotel");
    await click(".outline-title", "Flights");
    await reading("Flights");
  }
  await writes();
  await type("\n\n# Salt");
  await has(".outline-title", "Salt"); // before it is saved
  await click(".turns button", "Cancel");
  await gone(".outline-title", "Salt");
  await mode("Preview");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 900, height: 700, deviceScaleFactor: 1, mobile: false });
  await click(".outline-button");
  await has(".menu .item", "Hotel");
  expect(await value('[...document.querySelectorAll(".menu .item")].map((one) => one.textContent)')).toEqual(["Flights", "Hotel"]); // a deeper one begins where the others do
  await press("Escape");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1512, height: 900, deviceScaleFactor: 1, mobile: false });
  await click("#left .row .open", "Lisbon trip");
  await title("Lisbon trip");
  expect(await value('document.querySelector(".outline").hidden')).toBe(true);
  await click("#left .row .open", "Where to eat");
  await title("Where to eat");
});

test("the pages are found by what they say", async () => {
  await press("/");
  await has(".places .small");
  await type("for the lisbon");
  await until(() => value('[...document.querySelectorAll(".places .option:has(mark)")].map((one) => one.children[1].textContent).join() === "Prices"'), "only that page is found"); // all of them are listed before
  await press("Enter");
  await title("Prices");
  await click(".find");
  await has(".places .option");
  await type("nowhere at all");
  await until(() => value('[...document.querySelectorAll(".places .options > *")].map((one) => one.textContent).join() === "No results,Create nowhere at all"'), "there is none, and with the wiki open it would be a page");
  await press("Escape");
  await click("#left .row .open", "Lisbon trip");
  await click("#left .row .open", "Where to eat");
  await title("Where to eat");
});

test("a chat that was asked for in a page is at its end until it is done", async () => {
  const chat = { agent: "guri", state: "working", step: "", result: "", since: Date.now() };
  await value("window.loaded = true");
  addChats(guri, { "guri/emilia/hours": chat });
  await until(() => value("!window.loaded && Boolean(window.settled)"), "the screen is loaded again, as the plugins are others");
  const child = guri.channelId("guri/emilia/hours");
  guri.dispatch({ channel: guri.channelId("wiki/lisbon trip/where to eat"), author: "guri", content: { text: "opened a chat", child } });
  await has(".wiki .goal-line", "Working now");
  chat.state = "done";
  guri.onChange();
  await gone(".wiki .goal-line");
});

test("the keys are in the page", async () => {
  const control = async (key, code) => { for (const type of ["rawKeyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key, code: `Key${key.toUpperCase()}`, windowsVirtualKeyCode: code, modifiers: 2 }); };
  await press("ArrowLeft"); // to the pages, which are at the left
  await until(async () => { await press("ArrowUp"); return value('document.querySelector("#left .row.chosen")?.textContent.includes("Lisbon trip")'); }, "Lisbon trip is chosen");
  await control("o", 79);
  await until(() => value('Boolean(document.querySelector(".menu .item"))'), "the options of the chosen one");
  await click(".menu .item", "Rename");
  await until(() => value('document.querySelector("#left .small")?.value === "Lisbon trip"'), "its name");
  await press("Escape");
  await gone("#left .small");
  await press("ArrowLeft");
  await until(async () => { await press("ArrowUp"); return value('document.querySelector("#left .row.chosen")?.textContent.includes("Lisbon trip")'); }, "Lisbon trip is chosen");
  await press("Enter");
  await title("Lisbon trip");
  await until(async () => { await press("ArrowDown"); return value('Boolean(document.querySelector(".part.chosen"))'); }, "the text is chosen");
  await press("m", "m");
  await press("e", "e");
  await press("c", "c");
  await Bun.sleep(100);
  await has(".mode[aria-label=Edit]");
  expect(await value('document.activeElement.matches(".writer > .rubric")')).toBe(false);
  await mode("Source");
  await press("Escape"); // nothing is chosen
  await press("ArrowDown");
  await press("Enter", "\r");
  await until(() => value('document.activeElement.matches(".writer > .rubric")'), "the field has the keys");
  await type("to write");
  await press("m", "m");
  expect(await written()).toStartWith("to writem");
  await press("Escape");
  await has(".part.chosen");
  await click(".turns button", "Cancel");
  await mode("Preview");
  expect(errors).toEqual([]);
});

test("a letter does nothing on a page, and neither a click nor a letter draws a frame", async () => {
  await click("#left .row .open", "Prices");
  await title("Prices");
  await click(".wiki h1");
  const seen = () => value('[document.querySelectorAll(".wiki .chosen").length, document.querySelector(".mode").ariaLabel, document.activeElement.matches(".writer > .rubric"), document.body.innerText.includes("copied")]');
  const before = await seen();
  expect(before[0]).toBe(0);
  for (const letter of "abcdefghijklmnopqrstuvwxyz") await press(letter, letter);
  await Bun.sleep(100);
  expect(await seen()).toEqual(before);
  await press("ArrowDown");
  await has(".part.chosen");
  for (const letter of "cemhv") await press(letter, letter);
  await Bun.sleep(100);
  expect((await seen()).slice(1)).toEqual(before.slice(1));
  await click(".wiki h1");
  await press("c", "c");
  await gone(".wiki .chosen");
  await click("#header [aria-label='What to do with it']");
  console.log("MENU", await value('document.querySelector(".menu")?.innerText'), JSON.stringify(await value('location.pathname')));
  await has(".menu .item", "Copy the page");
  await press("Escape");
  await gone(".menu");
  expect(errors).toEqual([]);
});

test("[[ completes the name of a page, with the keys and with the mouse", async () => {
  await click("#left .row .open", "Lisbon trip");
  await title("Lisbon trip");
  await writes();
  await cmd("selectAll");
  await type("See [[wher");
  await has(".rubric-options [aria-selected=true]", "Where to eat");
  await press("Enter", "\r");
  await gone(".rubric-options [role=option]");
  await type(" and [[");
  await has(".rubric-options [role=option]", "Prices");
  await press("Escape");
  await gone(".rubric-options [role=option]");
  await type("pri");
  for (const _ of "[[pri") await press("ArrowLeft");
  for (const _ of "[[pri") await press("ArrowRight");
  await gone(".rubric-options [role=option]");
  await type("c");
  await click(".rubric-options [role=option]", "Prices");
  expect(await written()).toBe("See [[Where to eat]] and [[Prices]]");
  await saves();
  await mode("Preview");
  await has(".part .page-link:not(.missing)", "Prices");
});

/** Where the title and the first line of the page are, how that line looks, and what has a frame around the field. */
const seen = () => value(`(() => {
  const area = document.querySelector(".part.writable .rubric");
  const line = area?.querySelector(":scope > div > div") ?? document.querySelector(".part .text p");
  const box = (one) => (({ x, y, width }) => [x, y, width])(one.getBoundingClientRect());
  const { fontFamily, fontSize, fontWeight, lineHeight, letterSpacing, color } = getComputedStyle(line);
  const frames = [];
  for (let one = area; one?.closest(".part"); one = one.parentElement) {
    const { outlineStyle, boxShadow, borderWidth, backgroundColor } = getComputedStyle(one);
    if (outlineStyle !== "none" || boxShadow !== "none" || borderWidth !== "0px" || backgroundColor !== "rgba(0, 0, 0, 0)") frames.push(one.className || one.localName);
  }
  return { title: box(document.querySelector(".wiki h1")), line: box(line), look: { fontFamily, fontSize, fontWeight, lineHeight, letterSpacing, color }, frames };
})()`);

test.each([[1440, 900], [390, 844]])("a page is written exactly where it is read, in a window of %d", async (width, height) => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1512, height: 900, deviceScaleFactor: 1, mobile: false }); // the pages are in a drawer in a narrow window
  const name = `${width} ${"places to see near the river ".repeat(3)}`.slice(0, 80).trim();
  const { join: channel } = await guri.call("POST /wiki/pages", { name, text: "The first night is near the river. ".repeat(9).trim() }, { person: "emilia" });
  await click("#left .row .open", String(width));
  await title(String(width));
  await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await until(async () => { await press("ArrowDown"); return value('Boolean(document.querySelector(".part.chosen"))'); }, "the text is chosen");
  const isRead = await seen();
  await mode("Source");
  await has(".page-bar");
  const read = await seen(); // the bar moves the text down once, and nothing else moves it
  const down = read.line[1] - isRead.line[1] - await value('document.querySelector(".page-bar").offsetHeight');
  expect(down).toBeGreaterThan(0);
  expect(down).toBeLessThan(9);
  expect(read.title[1] - isRead.title[1]).toBe(read.line[1] - isRead.line[1]); // the bar is over the title
  expect({ ...read, title: isRead.title, line: isRead.line }).toEqual(isRead);
  for (const how of ["Source", "Live preview"]) {
    await writes(how);
    expect(await seen()).toEqual(read);
  }
  await type(" More.");
  const { page } = await guri.call("GET /wiki", { channel }, { person: "emilia" });
  await guri.call("PATCH /wiki/pages", { channel, text: "By ana", from: page.body.from }, { person: "emilia" });
  await click(".turns .mode");
  await has(".part .problem", "changed it while you were writing");
  expect(await seen()).toEqual(read);
  await type(" [[");
  await has(".rubric-options [role=option]");
  expect(await seen()).toEqual(read);
  await saves();
  await mode("Preview");
  await has(".part .text", "More.");
  expect(await seen()).toEqual(isRead);
});

test("what is read of a page that is scrolled stays where it was when it is written", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1512, height: 900, deviceScaleFactor: 1, mobile: false });
  await guri.call("POST /wiki/pages", { name: "Long", text: Array.from({ length: 60 }, (_, i) => `${i % 9 ? "" : `## Part ${i}\n\n`}The place ${i} is **near** the river.`).join("\n\n") }, { person: "emilia" });
  await click("#left .row .open", "Long");
  await title("Long");
  await has(".part .text", "The place 59");
  await value('document.querySelector(".of-pages").scrollTop = 900');
  const placed = () => value(`(() => {
    const all = [...document.querySelectorAll(".part.writable .rubric > div > div, .part:not(.writable) .text p")].map((one) => [one.textContent.match(/place \\d+/)?.[0], one.getBoundingClientRect().top]);
    const { top, height } = document.querySelector(".of-pages").getBoundingClientRect();
    return all.filter(([name, at]) => name && at >= top + height / 4 - 2)[0]; // the first that the title and the bar will not cover
  })()`);
  const before = await placed();
  await value('document.querySelector("#header .more").click()'); // the mouse would scroll to it
  await has(".menu .item", "Live preview");
  await value('[...document.querySelectorAll(".menu .item")].find((one) => one.textContent.includes("Live preview")).click()');
  await gone(".menu");
  await has(".part.writable .rubric");
  await settled();
  const [name, top] = await placed();
  expect(name).toBe(before[0]);
  expect(Math.abs(top - before[1])).toBeLessThan(2);
  await mode("Preview");
});

test("a narrow window shows the drawer while a new page gets its name in it", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  await click('#header [aria-label="Show the left sidebar"]');
  await until(() => value('Math.round(document.querySelector("#left").getBoundingClientRect().left) === 0'), "the drawer is in its place");
  await Bun.sleep(300); // the drawer takes no click while it comes
  await ofPart("Wiki", "New page");
  await has("#left .small");
  await names("in a drawer");
  await title("In a drawer");
});

test("the names that fit do not move a long page", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1512, height: 900, deviceScaleFactor: 1, mobile: false });
  await guri.call("POST /wiki/pages", { name: "many lines", text: "a line\n".repeat(200) }, { person: "emilia" });
  await click("#left .row .open", "Many lines");
  await title("Many lines");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  await mode("Live preview");
  await click(".writer > .rubric > div > div:nth-child(40)");
  await type("[");
  const top = () => value(`document.querySelector(".writer").getBoundingClientRect().top`);
  const before = await top();
  await type("[");
  await has(".rubric-options [role=option]");
  expect(await top()).toBe(before);
  await press("Escape");
  await click(".turns button", "Cancel");
  await mode("Preview");
});

test("a page is verified where its text ends, with the mouse and with v, and it does not move", async () => {
  await title("Many lines");
  await has(".about .changed", "Edited and verified by emilia, ");
  const top = () => value('document.querySelector(".part .text").getBoundingClientRect().top');
  await value('document.querySelector(".verify").scrollIntoView({ block: "center" })');
  const before = await top();
  await click(".verify", "Verify");
  await has(".about .changed", "· Verified by emilia, ");
  expect(await top()).toBe(before);
  const { page } = await guri.call("GET /wiki", { channel: guri.channelId("wiki/many lines") }, { person: "emilia" });
  await guri.call("POST /wiki/pages/verify", { channel: page.channel, from: page.body.from }, { bot: "guri", tool: true, starter: "emilia", channel: guri.enter("guri/emilia", "emilia") });
  await has(".about .changed", "· Verified by guri, ");
  await press("v", "v");
  await Bun.sleep(100);
  await has(".about .changed", "· Verified by guri, ");
  await click(".verify", "Verify");
  await has(".about .changed", "· Verified by emilia, ");
  await click(".about .changed");
  await has(".change", "guri verified it, ");
  await press("Escape");
  await writes();
  await has(".about .verify");
  await type("more");
  await until(() => value('!document.querySelector(".about").checkVisibility({ visibilityProperty: true })'), "the line hides");
  const verifiedAt = async () => (await guri.call("GET /wiki", { channel: page.channel }, { person: "emilia" })).page.verified.at;
  const last = await verifiedAt();
  await press("Escape");
  await press("v"); // what is half written is on the screen
  await Bun.sleep(100);
  expect([await verifiedAt(), (await written()).includes("more")]).toEqual([last, true]);
  await click(".turns button", "Cancel");
  await has(".about .verify");
  await click(".verify", "Verify");
  await until(async () => await verifiedAt() !== last, "it is verified");
});

test("what somebody else saves shows at once, also with the cursor in the page, and can be verified", async () => {
  const isSeen = () => value('document.querySelector(".verify").checkVisibility()');
  const channel = guri.channelId("wiki/many lines");
  await writes();
  expect(await isSeen()).toBe(true);
  await value('document.querySelector(".writer > .rubric").focus()');
  const { page } = await guri.call("GET /wiki", { channel }, { person: "emilia" });
  await guri.call("PATCH /wiki/pages", { channel, text: "theirs", from: page.body.from }, { person: "emilia" });
  await until(async () => await written() === "theirs", "theirs is seen");
  expect(await value('document.activeElement.matches(".writer > .rubric")')).toBe(true);
  await until(isSeen, "Verify is there");
  await value("document.activeElement.blur()");
  await mode("Preview");
});

test("a press on a link in live preview goes to its page or opens its address, and never runs it", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1512, height: 900, deviceScaleFactor: 1, mobile: false });
  await guri.call("POST /wiki/pages", { name: "links", text: "[run](javascript:window.ran=1)\n\n[data](data:text/html,hello)\n\n[there](https://there.example/)\n\n[[Prices]]" }, { person: "emilia" });
  await click("#left .row .open", "Links");
  await title("Links");
  await mode("Live preview");
  await value("window.open = (...given) => { (window.opened ??= []).push(given); }");
  for (const [i, text] of [[1, "run"], [3, "data"], [5, "there"]]) await click(`.writer > .rubric > div > div:nth-child(${i}) *`, text);
  expect(await value("[window.ran, window.opened, document.activeElement.matches('.writer > .rubric')]")).toEqual([null, [["https://there.example/", "_blank", "noopener"]], false]);
  await click(".writer > .rubric > div > div:nth-child(7) *", "Prices");
  await title("Prices");
  await click("#left .row .open", "Lisbon trip");
  await title("Lisbon trip");
});

/** Runs in the page: random texts that go in and out of the field, and what came out different. */
async function mix(start) {
  const { core, createEditor } = await import("/plugins/wui/rubric.js");
  const module = await WebAssembly.compile(Uint8Array.from(atob(core), (letter) => letter.charCodeAt(0)));
  let seed = start;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const parts = ["a", "ñ", `e${String.fromCodePoint(769)}`, "🙂", "👩‍👩‍👧", " ", "  \n", "\n", "\r\n", "\r", "\t", "\n\n", "# ", "- ", "- [x] ", "**", "_", "[[page]]", "[a](https://b.c)", "| a | b |\n|---|---|\n", "<b>x</b>", "\n~~~js\n\n", "\\"];
  const wrong = [];
  for (let i = 0; i < 300; i++) {
    if (i % 20 === 0) await new Promise((next) => setTimeout(next)); // the browser gives back the memory of the fields that are gone
    const text = Array.from({ length: random(40) }, () => parts[random(parts.length)]).join("");
    const root = document.body.appendChild(document.createElement("div"));
    const editor = await createEditor(root, { core: module, text });
    for (const marks of [true, false]) editor.marks = marks;
    if (editor.note.text !== text) wrong.push(["opened", text, editor.note.text]);
    editor.replace(0, 0, "word");
    editor.note.undo();
    if (editor.note.text !== text) wrong.push(["undone", text, editor.note.text]);
    editor.close();
    root.remove();
  }
  return wrong.slice(0, 5);
}

test("a text that nobody changes is the same in every mode, and what is written can be undone", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1512, height: 900, deviceScaleFactor: 1, mobile: false });
  const seed = 1 + Math.floor(Math.random() * 1e9);
  expect({ seed, wrong: await value(`(${mix})(${seed})`) }).toEqual({ seed, wrong: [] });
  expect(errors).toEqual([]);
});

test("a page is deleted from its options, once it is asked, and the one inside it goes one level up", async () => {
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1512, height: 900, deviceScaleFactor: 1, mobile: false });
  await click("#left .row .open", "Lisbon trip");
  await title("Lisbon trip");
  await click("#header [aria-label='What to do with it']");
  await click(".menu .item", "Delete");
  await has(".dialog", "Delete Lisbon trip? Its text and all its versions go, and cannot be brought back. The page inside it goes one level up");
  await click(".dialog button", "Delete");
  await gone("#left .row .open", "Lisbon trip");
  await click("#left .row .open", "Where to eat");
  await title("Where to eat");
  expect(await value('document.querySelector("#header h1").textContent')).toBe("Wiki/Where to eat");
  expect(errors).toEqual([]);
});
