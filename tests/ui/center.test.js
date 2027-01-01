/** What opens in the center of the terminal, with the keys and with the mouse. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { addPlugin, addRoutine, createGateway, listView, say, showsSince, until } from "../setup.js";
import { DOWN, ESCAPE, LEFT, RIGHT, UP, createTerminal, inkOf } from "../terminal.js";

const guri = createGateway();
const terminal = createTerminal(guri);
const { chooses, click, listed, press, seen, sees } = terminal;
const columnOf = globalThis.columnsForTests = { 1: 0, 2: 1 }; // where each card of the board is, for the plugin
const NOTES = ` Notes${" ".repeat(12)}`; // its row, and not its name over the page
const at = Date.now();
const place = () => seen().split("\n").at(-1);
const goes = (name) => until(() => place().includes(name), () => `${name} in the input:\n${seen()}`);

/** A page has its title over it, with what can be done. */
const reads = (title) => until(() => new RegExp(`│ ${title} +Edit`).test(seen()), () => `the page ${title}:\n${seen()}`);

/** To a row of the left sidebar, with the keys. */
async function opens(link) {
  await press(ESCAPE, LEFT);
  await until(async () => { await press(UP); return terminal.chosen().includes(link); });
  await press("\r");
}

setDefaultTimeout(20_000);
beforeAll(async () => {
  guri.create("sales", "emilia");
  addPlugin(guri.dir, "board", `const cards = [{ id: 1, title: "prices", text: "the page", note: "Which one do people see first?", agent: "claude", mark: true, actions: [{ title: "open", path: "GET /channels/:channel", input: { channel: "sales" } }] }, { id: 2, title: "header", text: "the logo and three links", agent: "guri", live: true, since: ${at - 65_000}, actions: [{ title: "open", path: "GET /channels/:channel", input: { channel: "terminal" } }] }];
    export const read = () => ({ kind: "board", title: "Board", columns: ["Needs attention", "Working now", "Waiting", "Archived"].map((title, i) => ({ title, drop: { path: "POST /moves", input: { column: i }, as: "card" }, cards: cards.filter(({ id }) => globalThis.columnsForTests[id] === i) })) });
    export const move = ({ card, column }) => { globalThis.columnsForTests[card] = column; return {}; };`, { "POST /moves": { function: "move", by: "member", params: ["card", "column"], help: "moves one" }, "GET /board": { function: "read", by: "member", help: "the work", view: "Board", kind: "board", icon: "board", place: "center", order: 0 } });
  guri.readPaths();
  await terminal.open();
});
afterAll(() => terminal.screen.kill());

test("a list opens in the center, over the conversation, and its rows do what they say", async () => {
  await press("#sales\r");
  await opens("Routines");
  await sees("Nothing here yet. Ask an agent for it");
  expect(place()).not.toContain("#sales");
  await addRoutine(guri);
  await sees("check the mail");
  await press(DOWN);
  await chooses("check the mail");
  await press("\r");
  await goes("#routines");
  await sees("for later");
  await press("#sales\r");
  await goes("#sales");
  await opens("Routines");
  await sees("check the mail");
  await press(DOWN);
  await chooses("check the mail");
  await press("s");
  await sees("It will not be written again");
  await press(ESCAPE);
  await chooses("check the mail");
  await press("s");
  await click("Stop", { after: "╭" });
  await sees("Nothing here yet");
  await press(ESCAPE);
  await goes("#sales");
});

test("a board has its columns, and the arrows go from one card to another", async () => {
  await click("Board");
  await chooses("prices");
  await sees("Which one do people");
  await showsSince(at - 65_000, seen);
  await press(RIGHT);
  await chooses("header");
  await press(LEFT);
  await chooses("prices");
  await press("\r");
  await goes("#sales");
  await click("Board");
  await click("the logo and");
  await goes("#terminal");
});

test("a card goes to another column with the keys, and with the mouse", async () => {
  await click("Board");
  await chooses("prices");
  await press("m", RIGHT, RIGHT);
  await sees("Enter leaves it there");
  await sees("↔");
  await press(ESCAPE);
  await sees("m takes it");
  expect(columnOf[1]).toBe(0);
  await press("m", RIGHT, RIGHT, "\r");
  await until(() => columnOf[1] === 2);
  await sees("m takes it");
  await terminal.drag("header", "Which one do");
  await until(() => columnOf[2] === 2);
  await sees("Board");
  await press("m", LEFT, "\r");
  await until(() => columnOf[2] === 1 || columnOf[1] === 1);
  await press(ESCAPE);
});

test("a page is written where it is read, and its links go to other pages, or make them", async () => {
  await click("Wiki");
  await sees("There are no pages yet.");
  await click("+ new page");
  await press("notes\r");
  await reads("Notes");
  await press("xyz"); // there is nowhere to write
  expect(seen()).not.toContain("xyz");
  await click("Edit");
  await sees("Writing Notes · Enter saves");
  await press("the plan is in [[Lisbon trip]]\r");
  await sees("the plan is in Lisbon trip");
  await sees("Edited and verified by emilia, ");
  await until(() => !seen().includes("Writing Notes"));
  await click("Verify");
  await sees("· Verified by emilia, ");
  const channel = guri.channelId("wiki/notes");
  const { page } = await guri.call("GET /wiki", { channel }, { person: "emilia" });
  await guri.call("POST /wiki/pages/verify", { channel, from: page.body.from }, { bot: "guri", tool: true, starter: "emilia", channel: guri.enter("guri/emilia", "emilia") });
  await sees("· Verified by guri, ");
  await press("v");
  await sees("· Verified by emilia, ");
  await until(() => !seen().includes("Writing Notes"));
  await until(async () => { await press(DOWN); return seen().includes("Enter goes to Lisbon trip"); });
  await press("\r");
  await reads("Lisbon trip");
  await listView(guri);
  await until(() => seen().split("\n").some((row) => row.startsWith(NOTES)), seen);
  await click(NOTES);
  await sees("the plan is in Lisbon trip");
  await click("Lisbon trip", { after: "the plan is in" });
  await reads("Lisbon trip");
  expect(listed()).not.toContain("#wiki");
});

test("a link to a page that does not exist is greyer than one to a page that does", async () => {
  await guri.call("POST /wiki/pages", { name: "greys", text: "[[Lisbon trip]] and [[Nowhere at all]]" }, { person: "emilia" });
  await press("#wiki/greys\r");
  await sees("Nowhere at all");
  const look = (words) => [...terminal.rows.values()].join("\n").match(new RegExp(`\\x1b\\[([\\d;]+)m${words}`))?.[1];
  await until(() => look("Nowhere at all") === inkOf("quiet"), () => `gray, and not ${look("Nowhere at all")}`);
  expect(terminal.seen()).toContain("Lisbon trip and Nowhere at all");
  expect([...terminal.rows.values()].join("\n")).toMatch(/\x1b\[1mLisbon trip\x1b\[[\d;]*m and /);
});

test("what is half written in a page stays on the screen, which says that it is not saved", async () => {
  await click(NOTES);
  await sees("the plan is in Lisbon trip");
  await click("Edit");
  await sees("Writing Notes");
  await press("half ");
  await sees("half");
  await click("Lisbon trip", { after: "Direct messages" }); // the row of the left
  await reads("Lisbon trip");
  await click(NOTES);
  await sees("Not saved");
  expect(seen()).toContain("half");
  await click("Edit");
  await sees("Writing Notes");
  await click("Cancel");
  await until(() => !seen().includes("half"));
  const channel = guri.channelId("wiki/notes");
  const { page } = await guri.call("GET /wiki", { channel }, { person: "emilia" });
  await guri.call("POST /wiki/pages/verify", { channel, from: page.body.from }, { bot: "guri", tool: true, starter: "emilia", channel: guri.enter("guri/emilia", "emilia") });
  await sees("· Verified by guri, ");
  await press("v");
  await sees("· Verified by emilia, ");
  await click("Lisbon trip", { after: "the plan is in" });
  await reads("Lisbon trip");
});

test("a page that is emptied says that there is nothing", async () => {
  const save = async (text) => {
    const { page } = await guri.call("GET /wiki", { channel: guri.channelId("wiki/notes") }, { person: "emilia" });
    await guri.call("PATCH /wiki/pages", { channel: page.channel, text, from: page.body.from }, { person: "emilia" });
    return page.body.text;
  };
  await click(NOTES);
  await sees("the plan is in Lisbon trip");
  const before = await save("");
  await sees("Nothing here yet");
  await save(before);
  await sees("the plan is in Lisbon trip");
  await click("Lisbon trip", { after: "the plan is in" });
  await reads("Lisbon trip");
});

test("[[ completes the name of a page while one is written", async () => {
  await click("Edit");
  await sees("Writing Lisbon trip");
  await press("Back to [[no");
  await until(() => seen().split("\n").some((row) => row.trim().endsWith("Notes") && row.includes("›")) || terminal.chosen().includes("Notes"), () => `the page that fits:\n${seen()}`);
  await press("\t", "\r");
  await sees("Back to Notes");
  await reads("Lisbon trip");
});

test("a new page gets its name in the list of the pages", async () => {
  await click("+", { after: "Direct messages   +" }); // of the title of the wiki
  await press("museums\r");
  await reads("Museums");
  await click("Edit");
  await press("the tile one\r");
  await reads("Museums");
  await sees("the tile one");
});

test("Ctrl+O shows the options of the page that is open", async () => {
  await press("\x0f");
  await sees("New page inside");
  await press(ESCAPE);
});

test("Ctrl+O shows the options of the page that the keys chose in the list", async () => {
  await press(LEFT); // to the pages, which are at the left
  await until(async () => { await press(UP); return terminal.chosen().includes("Lisbon trip"); });
  await press("\x0f");
  await click("Rename");
  await until(() => seen().includes("Enter renames it") && /^ Lisbon trip/m.test(seen()), seen); // its name, and not where it is
  await press(ESCAPE, ESCAPE);
  await until(() => !seen().includes("Escape goes back"));
});

test("a page gets another name, and one inside it, from its options", async () => {
  await press("\x0f");
  await sees("Rename");
  await click("Rename");
  await sees("Enter renames it");
  await press("\r");
  await until(() => !seen().includes("Enter renames it")); // it has that name already
  await press("\x0f");
  await click("Rename");
  await sees("Enter renames it");
  await press("Tiles\r");
  await reads("Tiles");
  await until(() => !seen().includes("Museums"));
  await press("\x0f", DOWN, DOWN, DOWN, DOWN, DOWN); // under the two ways to see it
  await chooses("New page inside");
  await press("\r");
  await sees("Enter creates it");
  await press("blue\r");
  await until(() => seen().includes("Wiki/Tiles/Blue"));
  await click("Tiles", { after: "Direct messages" });
  await reads("Tiles");
  await press("\x0f", DOWN, DOWN, DOWN, DOWN, DOWN, DOWN);
  await chooses("Rename");
  await press("\r", "museums\r");
  await reads("Museums");});

test("a page is found by its title, and nothing says that it is a channel", async () => {
  expect(seen()).toMatch(/Wiki\/Museums/);
  await click("⌕ Search");
  await sees("channel or @agent");
  await press("museu");
  await chooses("Museums");
  expect(seen()).toMatch(/Museums +Wiki/);
  expect(seen()).not.toContain("#wiki");
  await press("\r");
  await until(() => !seen().includes("Enter chooses") && !/Museums +Wiki/.test(seen()));
});

test("a notification says the title of a page", async () => {
  await press("#sales\r");
  await goes("#sales");
  await say(guri, "@guri how much is it", "wiki/museums", "emilia");
  await until(() => terminal.output.includes("notify;guri answered in Museums"), "the title");
});

test("a page opens at its start, wherever the other one was left", async () => {
  for (const name of ["museums", "Lisbon trip"]) guri.save({ channel: guri.channelId(`wiki/${name}`), author: "emilia", content: { text: Array.from({ length: 60 }, (_, i) => `${name} ${i}.`).join("\n\n") } });
  await press("#'wiki/lisbon trip'\r");
  await sees("Lisbon trip 0.");
  await press("\x1b[6~", "\x1b[6~");
  await until(() => !seen().includes("Lisbon trip 0."));
  await press("#wiki/museums\r");
  await sees("museums 0.");
});

test("the headings of a page go to their place, and below it is who links to it", async () => {
  const lines = (name) => Array.from({ length: 40 }, (_, i) => `${name} ${i}.`).join("\n\n");
  const channel = guri.channelId("wiki/Lisbon trip");
  const { page } = await guri.call("GET /wiki", { channel }, { person: "emilia" });
  await guri.call("PATCH /wiki/pages", { channel, text: `# Flights\n\n${lines("flight")}\n\n# Hotel\n\nIt is near the [[museums]]\n\n${lines("hotel")}`, from: page.body.from }, { person: "emilia" });
  await until(async () => { await press("\x1b[6~"); return seen().includes("Links to this page"); });
  await click("Lisbon trip  It is near the museums");
  await sees("flight 0.");
  await press("\x1b[A"); // the last heading
  await press("\r");
  await sees("hotel 3.");
  expect(seen()).not.toContain("flight 39.");
  await press("#wiki/museums\r");
  await sees("museums 0.");
});

test("the titles of a page are at its right, or behind a row over its text, and the read one is marked", async () => {
  const channel = guri.channelId("wiki/museums");
  /** Saves it from outside, and comes back to it. */
  const save = async (text) => {
    await press("#sales\r");
    await goes("#sales");
    await guri.call("PATCH /wiki/pages", { channel, text, from: (await guri.call("GET /wiki", { channel }, { person: "emilia" })).page.body.from }, { person: "emilia" });
    await press("#wiki/museums\r");
  };
  const before = (await guri.call("GET /wiki", { channel }, { person: "emilia" })).page.body.text;
  const lines = (name) => Array.from({ length: 30 }, (_, i) => `${name} ${i}.`).join("\n\n");
  await save("# Alone\n\nmuseums 0.");
  await sees("Alone");
  expect(seen()).not.toContain("On this page");
  await save(`# Old\n\n${lines("old")}\n\n## New\n\n${lines("new")}`);
  await sees("On this page");
  const buttons = () => seen().split("\n").find((row) => /Edit +≡/.test(row))?.indexOf("≡");
  const open = buttons();
  await press("\x1b[6~", "\x1b[6~");
  await until(() => !/old 0\./.test(seen()), "the text scrolls");
  expect([buttons(), seen().includes("│ Museums")]).toEqual([open, true]);
  await click("≡"); // closes the list at its side
  await until(() => !seen().includes("On this page"));
  expect(buttons()).toBe(open);
  await click("≡");
  await sees("On this page");
  await click("Edit"); // while it is written, its title gets another name in its place
  await sees("Cancel");
  await click("Museums", { after: "│ " });
  await press("\x15", "halls\r");
  await until(() => /│ Halls +Cancel/.test(seen()), () => `the new name over the text:\n${seen()}`);
  await click("Halls", { after: "│ " });
  await press("\x15", "museums\r");
  await until(() => /│ Museums +Cancel/.test(seen()), () => `the old name again:\n${seen()}`);
  await click("Cancel");
  await sees("Edit");
  await click("Old", { after: "On this page" });
  await sees("▎Old");
  await click("New", { after: "▎Old" });
  await sees("▎New");
  const drawn = seen().split("\n");
  const top = drawn.findIndex((row) => row.includes("On this page"));
  const begins = ["Old", "New"].map((title) => drawn.slice(top + 1).map((row) => row.indexOf(title, drawn[top].indexOf("On this page") - 2)).find((at) => at >= 0));
  expect(begins).toEqual([expect.any(Number), begins[0]]); // a deeper title begins where the others do
  await sees("new 3.");
  await click("Old", { after: "On this page" });
  await sees("▎Old");
  terminal.screen.terminal.resize(70, 24);
  await until(() => !seen().includes("▎Old"));
  await click("≡");
  await sees("▎Old");
  await press(DOWN);
  await press("\r");
  await until(() => !seen().includes("▎")); // the list is not needed any more
  await sees("new 3.");
  terminal.screen.terminal.resize(160, 24);
  await sees("▎New");
  await save(before);
});

test("a link goes to its heading, from a page and from a message, and the copy of one that stays at the top has only its words", async () => {
  const channel = guri.channelId("wiki/museums");
  const { page } = await guri.call("GET /wiki", { channel }, { person: "emilia" });
  await guri.call("PATCH /wiki/pages", { channel, text: `Sleep at [[lisbon trip#Hotel|the hotel]].\n\n${page.body.text}`, from: page.body.from }, { person: "emilia" });
  await sees("Sleep at the hotel.");
  await click("the hotel");
  await sees("hotel 3.");
  expect(seen()).not.toContain("flight 39.");
  await press("#sales\r");
  await goes("#sales");
  await say(guri, `fly [[lisbon trip#Flights|soon]]\n${Array.from({ length: 60 }, (_, i) => `line ${i}`).join("\n")}`, "sales", "emilia");
  await sees("line 59");
  await until(() => /fly soon[^]*… \+/.test(seen()), () => `the copy:\n${seen()}`);
  expect(seen()).not.toContain("[[");
  await click("soon");
  await sees("flight 3.");
  await press("#wiki/museums\r");
  await sees("Sleep at");
});

test("the pages are found by what they say", async () => {
  await press("/");
  await sees("Enter goes");
  await press("near the museums");
  await sees("Lisbon trip");
  await sees("Pages");
  await press("\r");
  await sees("◧ Wiki/Lisbon trip");
  await click("⌕ Search");
  await press("nowhere at all");
  await sees("Create nowhere at all"); // with the wiki open it would be a page
  await press(ESCAPE);
  await press("#wiki/museums\r");
  await sees("museums 0.");
});

test("in a narrow terminal a page has all the width, and the columns one below the other", async () => {
  terminal.rows.clear();
  terminal.screen.terminal.resize(80, 24);
  await until(() => seen().includes("the tile one"));
  await press("\x0f");
  await click("New page inside");
  await sees("Routines"); // the field is in the left bar, which there is no room for
  await press("small\r");
  await sees("◧ Wiki/Museums/Small");
  await click("◧");
  await click("Board");
  await sees("Which one do people see first?");
  await press(DOWN);
  await sees("Nothing");
});

test("a page is deleted from its options, once it is asked, and the ones inside it go one level up", async () => {
  terminal.rows.clear();
  terminal.screen.terminal.resize(160, 24);
  await press("#wiki/museums\r");
  await reads("Museums");
  await press("\x0f", UP);
  await chooses("Delete");
  await press("\r");
  await sees("The 2 pages inside it go");
  await click("Delete", { after: "╭" });
  await until(() => !guri.exists("wiki/museums") && guri.exists("wiki/blue") && guri.exists("wiki/small"));
  await press("#wiki/blue\r");
  await sees("◧ Wiki/Blue");
});
