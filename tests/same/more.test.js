/** The same as states.test.js, for what is seen less: what the keys choose, what went wrong, the questions of an agent, long conversations. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addPlugin, addChats, provider } from "../setup.js";
import { RUNS, all, clear, click, go, mouse, openBoth, press, section, view, wheel, write } from "./both.js";

const down = (times) => press(...Array(times).fill("ArrowDown")), up = (times) => press(...Array(times).fill("ArrowUp"));
/** Shows the page that is open in another mode, and gives the keys to its field. */
const writes = (name) => [click("#header .more"), click(".menu .item", name), press("e")];
/** Goes from the field to the messages. */
const above = (page, window) => Promise.all([page.cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "x", code: "KeyX", windowsVirtualKeyCode: 88, modifiers: 2 }), window.key("ctrl+x")]);
/** Once, and not from both. */
const say = (channel, text) => () => both.guri.call("POST /messages", { channel, text }, { person: "emilia" });
const job = (name) => [go("sales"), click("#right .job .open", name)];

const chats = {
  costs: { agent: "helper", state: "needs", needs: { id: 77, failed: false, text: "Which price?", questions: [
    { text: "Which price do people see first, in the page that opens after the one with all the plans?", why: "It changes the order of the page.", many: false, options: [{ title: "Month", note: "What most pages do" }, { title: "Year", note: "Two months free, but the number looks big, and the people who come from the other page do not know what it is" }, { title: "Both of them" }] },
    { text: "Which plans go in?", many: true, options: [{ title: "Free" }, { title: "Team", note: "For ten people" }, { title: "Big" }, { title: "Four" }, { title: "Five" }, { title: "Six" }] },
  ] } },
  ten: { agent: "helper", state: "needs", needs: { id: 79, failed: false, text: "Which?", questions: [{ text: "Which one?", options: Array.from({ length: 10 }, (_, i) => ({ title: `Option ${i}`, note: i % 2 ? "with a note" : undefined })) }] } },
  broken: { agent: "helper", state: "needs", needs: { id: 78, failed: true, text: "The disk is full", questions: [{ text: "The disk is full", options: [{ title: "Try again" }, { title: "Stop" }] }] } },
  waits: { agent: "guri", state: "todo", step: "After costs" },
};

let machines;

/** What the states need, beside what both.js has. */
function fill(guri) {
  const put = (channel, author, text, more) => guri.dispatch({ channel: guri.channelId(channel), author, content: { text, ...more } });
  for (const name of ["long", "links", "ideas/trip"]) guri.create(name, "emilia");
  for (let i = 0; i < 40; i++) put("long", i % 5 ? "ana" : "emilia", `the line number ${i} of a conversation that is long\n\nwith a second part, that makes it taller`);
  put("links", "emilia", "look at [the page](https://example.com/a) and https://example.com/b");
  put("links", "guri", "it could not go on: [there](https://example.com/c) is no network", { system: true, failed: true });
  for (let i = 0; i < 3; i++) put("links", "ana", `line ${i}`);
  put("ideas", "emilia", "opened a channel", { child: guri.channelId("ideas/trip") });
  put("ideas/trip", "ana", "we **leave** at nine");
  put("@claude", "emilia", "hello");
  put("@claude", "claude", "hello to you");
  const filler = "The first night is near the river, and the rest in the same hotel. ".repeat(12);
  guri.call("POST /wiki/pages", { name: "museums", text: `Before [[Lisbon trip]].\n\n## Flights\n\n${filler}\n\n## Hotel\n\n${filler}\n\n### Rooms\n\n${filler}\n\n## Money\n\n${filler}` }, { person: "emilia" });
  const all = {};
  addChats(guri, all);
  for (const [name, chat] of Object.entries(chats)) {
    const path = `${chat.agent}/emilia/${name}`;
    all[path] = { by: "guri", from: guri.channelId("sales"), step: "", since: Date.now(), waits: [], result: "", ...chat };
    const child = guri.channelId(path);
    guri.editChannel(child, { goal: `${name} is ready` });
    put("sales", "guri", "opened a chat", { child });
  }
  globalThis.machinesNow = () => machines;
  machines = [];
  addPlugin(guri.dir, "machines", "export const machines = () => globalThis.machinesNow();", { "agent/machines": "machines" });
  guri.readPaths();
}

/** How the person gets to each one, and where the mouse is then, if it is over something. */
const STATES = {
  "a row that the keys chose": [go("ideas"), press("ArrowLeft"), down(1)],
  "a view that the keys chose": [go("ideas"), press("ArrowLeft"), up(12)],
  "the last row, that the keys chose": [go("ideas"), press("ArrowLeft"), down(20)],
  "a message that the keys chose": [go("links"), above],
  "a message of the person that the keys chose": [go("links"), above, up(4)],
  "a long conversation": [go("long")],
  "a long conversation, above": [go("long"), press("PageUp", "PageUp")],
  "a long conversation, a little above": [go("long"), wheel("#scroll", -40)],
  "links, and what failed": [go("links")],
  "the second of two messages of somebody with the mouse over it": [go("links"), { x: 700, y: 700 }],
  "a text of four lines": [go("links"), write("one line\nand another\n\nand the last")],
  "a text of four lines, below a long conversation": [go("long"), write("one line\nand another\n\nand the last")],
  "the commands": [go("ideas"), write("/")],
  "a channel inside another": [go("trip")],
  "the line of a channel": [go("ideas")],
  "nothing with a person": [go("ana")],
  "nothing with an agent": [go("helper")],
  "what starts again": [go("claude"), write("/clear"), press("Enter")],
  "an agent that works": [() => { provider.answers = [new Promise(() => {})]; }, go("guri"), say("@guri", "work on it")],
  "a message that waits for it": [go("guri"), say("@guri", "and then this")],
  "the machines": [async () => {
    const at = Date.now();
    machines = [{ bot: "guri", state: "asleep" }, { bot: "claude", state: "starting" }, { bot: "helper", state: "failed", error: "there is no network, and this is a line that is long enough to need two of them in a window that is not very wide, to see where the second begins" }].map((one) => ({ channel: both.guri.channelId("ideas"), person: "emilia", at, ...one }));
    await both.guri.call("agent/machines/refresh");
  }, go("sales"), go("ideas")],
  "a question": job("costs"),
  "an answer that the keys chose": [...job("costs"), down(1)],
  "a question with many answers": [...job("costs"), press("1"), press("2", "4")],
  "a button of a question that the keys chose": [...job("costs"), up(2)],
  "ten answers": job("ten"),
  "the eighth of ten answers": [...job("ten"), down(7)],
  "a question about what failed": job("broken"),
  "a chat that waits": [go("sales"), click("#right .status .open", "To do"), click("#right .job .open", "waits")],
  "a chat that the keys chose": [go("sales"), press("ArrowRight"), down(1)],
  "another chat that the keys chose": [go("sales"), press("ArrowRight"), down(2)],
  "the line of chats that the keys chose": [go("sales"), up(1)],
  "the list of chats": [go("sales"), click(".opened-go")],
  "an agent that the keys chose": [go("sales"), press("ArrowRight"), up(4)],
  "the keys after a click in a section": [section("Profile"), press("Tab")],
  "the keys after a field and a click in a section": [section("Advanced"), click("#page input"), click(".sections .open", "People"), press("Tab")],
  "an agent of the settings": [section("Agents"), click("#page .setting", "@helper")],
  "the view of a plugin": [section("Plugins"), click('#page [aria-label="Options of Board"]')],
  "another color": [section("Profile"), click("#page .setting button", "Another")],
  "the choices of a setting": [section("Agents"), click("#page .setting", "@claude"), click("#page .choose")],
  "the plugins, further down": [section("Plugins"), wheel("#page .page", 200)],
  "a shortcut that waits": [section("Shortcuts"), click("#page .setting button", "⌘K")],
  "a color that is written": [section("Profile"), click("#page .setting button", "Another")],
  "the place that the mouse was over": [go("ideas"), click("button.place"), mouse(".popup .option", "sales", "move")],
  "the place after the one that the mouse was over": [go("ideas"), click("button.place"), mouse(".popup .option", "sales", "move"), down(1)],
  "the key that the mouse was over": [go("ideas"), press("?"), mouse(".keys .option", "sidebar", "move")],
  "the keys on what comes after the field": [go("ideas"), press("Tab")],
  "a routine that the keys chose": [view("Routines"), down(1)],
  "a card of the board that the keys chose": [view("Board"), press("ArrowRight")],
  "the filters of the board that the keys chose": [view("Board"), up(1)],
  "the filters of the board": [view("Board"), click(".filter-button")],
  "a filter that the mouse is over": [view("Board"), mouse(".choice", "helper", "move")],
  "a board with a filter, and the days of another": [view("Board"), click(".choice", "guri"), click(".choice", "Between two dates")],
  "a board where nothing fits": [view("Board"), click(".date:not(.out)", "10"), click(".date:not(.out)", "20")],
  "a board with its filters closed": [view("Board"), click("#header .filter-bar .link"), click(".choice", "Needs you"), click(".filter-button")],
  "a board without its filters": [view("Board"), click("#header .filter-bar .link")],
  "the text of a page that the keys chose": [view("Wiki"), above],
  "a page that is written": [view("Wiki"), ...writes("Live preview")],
  "the source of a page": [view("Wiki"), ...writes("Source")],
  "the modes of a page": [view("Wiki"), click("#header .more")],
  "the first page, with what was opened and edited below": [view("Wiki"), click("#left .channel .open", "Museums"), view("Wiki")],
  "a page without anything": [view("Wiki"), click("#left .channel .open", "Lisbon")],
  "a page with headings": [view("Wiki"), click("#left .channel .open", "Museums")],
  "the last heading of a page": [view("Wiki"), click("#left .channel .open", "Museums"), click("#left .channel .open", "Money")],
  "the pages that are found": [view("Wiki"), click("#header .find"), write("river")],
  "the names of pages that fit": [view("Wiki"), click("#left .channel .open", "Lisbon"), ...writes("Live preview"), write("See [[mus")],
  "what changed in a page": [view("Wiki"), view("Wiki"), click(".part .changed"), click(".change .open")],
  "a switch that is not on yet": [() => {
    const { run } = both.guri.paths.get("GET /settings");
    both.guri.paths.get("GET /settings").run = async (...given) => {
      const all = structuredClone(await run(...given));
      const switches = all.sections.flatMap(({ groups }) => groups).flatMap(({ options }) => options).filter(({ type }) => type === "switch");
      switches.forEach((one, i) => Object.assign(one, i % 3 === 0 && { now: !one.value }, i % 3 === 1 && { note: "It waits for the gateway to open again" }));
      return all;
    };
  }, section("Plugins")],
  "a number that is wrong": [section("Advanced"), click("#page input"), all, write("31"), press("Enter")],
  "a board that failed": [() => { both.guri.paths.get("GET /board").run = () => { throw new Error("the disk is full, and what it says is a text that is long enough to need more than one line in a window that is not very wide, as this one could be"); }; }, view("Board")],
  "a view that failed": [() => { both.guri.paths.get("GET /routines").run = () => { throw new Error("the disk is full"); }; }, view("Routines")],
};

let both;

describe.skipIf(!RUNS).each([["light"], ["dark"]])("in %s", (mode) => {
  beforeAll(async () => {
    both = await openBoth(mode, 1440);
    fill(both.guri);
  }, 30_000);
  afterAll(() => both?.close());

  test.each(Object.entries(STATES))("%s", async (name, steps) => {
    const mouse = typeof steps.at(-1) === "object" ? steps.at(-1) : undefined;
    await both.goTo(clear, ...(mouse ? steps.slice(0, -1) : steps));
    expect(await both.look(name, mouse)).toEqual([]);
  }, 20_000);
});
