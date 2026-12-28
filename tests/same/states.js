/** The states where the page and the window have to be the same picture, each one with how to get to it from the start screen, so that none needs another. */
import { PASSWORD } from "../setup.js";
import { LEFT, all, click, drag, go, invite, menuOf, mouse, ofPart, options, press, section, view, wheel, write } from "./both.js";

const down = (times) => press(...Array(times).fill("ArrowDown")), up = (times) => press(...Array(times).fill("ArrowUp"));
/** Shows the page of the wiki that is open in another mode, and gives the keys to its field. */
const writes = (name) => [click("#header .more"), click(".menu .item", name), press("e")];
/** Goes from the field to the messages. */
const above = (page, window) => Promise.all([page.cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "x", code: "KeyX", windowsVirtualKeyCode: 88, modifiers: 2 }), window.key("ctrl+x")]);
const job = (name) => [go("#sales"), click("#right .job .open", name)];
const lisbon = go("#wiki/lisbon trip");
const pick = async (page, window) => {
  for (const [type, x, y] of [["mousePressed", 400, 379], ["mouseMoved", 700, 402], ["mouseReleased", 700, 402]]) await page.mouse(type, { x, y });
  await window.ask({ do: "drag", x: 400, y: 379, tox: 700, toy: 402 });
};
const say = (who, what) => [click("#door input"), all, write(who), click("#door input[type=password]"), all, write(what)];

/** The steps of each one, by its world: `door` is for who is out, and `accounts` the same gateway for who is in. An object as the last one says more of it: `over` is where the mouse is then, `width` the one of the screen, and `marks` that it leaves something behind, so what comes after it opens again. */
const STATES = {
  demo: {
    "no channel": [],
    "a place that is missing": [write("hello"), press("Enter")],
    "who the next message goes to": [click("button.place")],
    "a channel with nothing": [go("#sales")],
    "a conversation": [go("#ideas")],
    "a message that is changed": [go("#ideas"), mouse(".message", "maybe", "move"), click(".message .edit")],
    "what a message said before": [go("#ideas"), click(".changed")],
    "the names that fit": [go("#ideas"), write("@")],
    "a place that is found": [go("#ideas"), click("button.place"), write("wi")],
    "a new channel": [go("#ideas"), ofPart("Channels", "New channel")],
    "a text that is picked": [go("#ideas"), pick],
    "a line of chats": [go("#website")],
    "the menu of a row": [go("#website"), menuOf("website")],
    "what a menu has inside": [go("#website"), menuOf("website"), click(".menu .item", "Notify")],
    "a name that is changed": [go("#website"), menuOf("website"), click(".menu .item", "Rename")],
    "the menu of the header": [go("#website"), options],
    "all the keys": [go("#website"), press("?")],
    "a key that is found": [go("#website"), press("?"), write("conv")],
    "what changed in a channel": [go("#website"), options, click(".menu .item", "Changes")],
    "the menu of the person": [go("#website"), click(".me")],
    "where to go": [go("#website"), click("button.place")],
    "a page of the wiki": [view("Wiki")],
    "a part of a page with the mouse over it": [view("Wiki"), { over: { x: 700, y: 130 } }],
    "the menu of a page in its header": [view("Wiki"), options],
    "another page": [lisbon],
    "the menu of another page": [lisbon, mouse(LEFT, "Lisbon", "move"), click("#left .channel.current [aria-label='What to do with it']")],
    "the menu of another page in its header": [lisbon, options],
    "a page that is created": [view("Wiki"), ofPart("Wiki", "New page")],
    "the board": [view("Board")],
    "the routines": [view("Routines")],
    "what is done": [view("Routines"), click("#right .status .open", "Done"), { marks: true }],
    "what a chat asks": [go("@claude/prices page")],
    "the menu of a chat": [go("@claude/prices page"), options],
    "a message that waits": [go("@helper/test on phones")],
    "what went wrong": [go("#website"), menuOf("website"), click(".menu .item", "Rename"), all, write("WRONG!"), press("Enter")],
    "what a routine asked": [go("#terminal")],
    ...Object.fromEntries(["Profile", "Notifications", "Shortcuts", "Agents", "People", "Plugins", "Advanced"].map((name) => [`the settings, ${name}`, [section(name)]])),
    "a text of the settings that is written": [section("Profile"), click("#page .page button", "Edit")],
    "a question before an action": [section("People"), click("#page .page button", "@ana"), click("#page .page button", "Remove")],
    "what a form asks": [section("Profile"), click("#page .page button", "Change")],
    "a narrow conversation": [go("#ideas"), { width: 1000 }],
    "a narrow line of chats": [go("#website"), { width: 1000 }],
    "a narrow board": [view("Board"), { width: 1000 }],
    "a narrow page of the wiki": [view("Wiki"), { width: 1000 }],
    "what the agents do, over the conversation": [go("#ideas"), click('#header button[aria-label$="right sidebar"]'), { width: 1000 }],
  },
  more: {
    "a row that the keys chose": [go("#ideas"), press("ArrowLeft"), down(1), { marks: true }],
    "a view that the keys chose": [go("#ideas"), press("ArrowLeft"), up(12), { marks: true }],
    "the last row, that the keys chose": [go("#ideas"), press("ArrowLeft"), down(20), { marks: true }],
    "a message that the keys chose": [go("#links"), above],
    "a message of the person that the keys chose": [go("#links"), above, up(4)],
    "a long conversation": [go("#long")],
    "a long conversation, above": [go("#long"), press("PageUp", "PageUp")],
    "a long conversation, a little above": [go("#long"), wheel("#scroll", -40)],
    "links, and what failed": [go("#links")],
    "the second of two messages of somebody with the mouse over it": [go("#links"), { over: { x: 700, y: 700 } }],
    "a text of four lines": [go("#links"), write("one line\nand another\n\nand the last")],
    "a text of four lines, below a long conversation": [go("#long"), write("one line\nand another\n\nand the last")],
    "the commands": [go("#ideas"), write("/")],
    "a channel inside another": [go("#ideas/trip")],
    "the line of a channel": [go("#ideas")],
    "nothing with a person": [go("@ana")],
    "nothing with an agent": [go("@helper")],
    "a question": job("costs"),
    "an answer that the keys chose": [...job("costs"), down(1)],
    "a question with many answers": [...job("costs"), press("1"), press("2", "4")],
    "a button of a question that the keys chose": [...job("costs"), up(2)],
    "ten answers": job("ten"),
    "the eighth of ten answers": [...job("ten"), down(7)],
    "a question about what failed": job("broken"),
    "a chat that waits": [go("#sales"), click("#right .status .open", "To do"), click("#right .job .open", "waits"), { marks: true }],
    "a chat that the keys chose": [go("#sales"), press("ArrowRight"), down(1), { marks: true }],
    "another chat that the keys chose": [go("#sales"), press("ArrowRight"), down(2), { marks: true }],
    "the line of chats that the keys chose": [go("#sales"), up(1)],
    "the list of chats": [go("#sales"), click(".opened-go"), { marks: true }],
    "an agent that the keys chose": [go("#sales"), press("ArrowRight"), up(4), { marks: true }],
    "the keys after a click in a section": [section("Profile"), press("Tab")],
    "the keys after a field and a click in a section": [section("Advanced"), click("#page input"), click(".sections .open", "People"), press("Tab")],
    "an agent of the settings": [section("Agents"), click("#page .setting", "@helper")],
    "the choices of a setting": [section("Agents"), click("#page .setting", "@claude"), click("#page .choose")],
    "the plugins, further down": [section("Plugins"), wheel("#page .page", 200)],
    "a shortcut that waits": [section("Shortcuts"), click("#page .setting button", "⌘K")],
    "a color that is written": [section("Profile"), click("#page .setting button", "Another")],
    "the place that the mouse was over": [go("#ideas"), click("button.place"), mouse(".popup .option", "sales", "move")],
    "the place after the one that the mouse was over": [go("#ideas"), click("button.place"), mouse(".popup .option", "sales", "move"), down(1)],
    "the key that the mouse was over": [go("#ideas"), press("?"), mouse(".keys .option", "sidebar", "move")],
    "the keys on what comes after the field": [go("#ideas"), press("Tab")],
    "a routine that the keys chose": [view("Routines"), down(1)],
    "a card of the board that the keys chose": [view("Board"), press("ArrowRight"), { marks: true }],
    "the filters of the board that the keys chose": [view("Board"), up(1)],
    "the filters of the board": [view("Board"), click(".filter-button"), { marks: true }],
    "a filter that the mouse is over": [view("Board"), mouse(".choice", "helper", "move"), { marks: true }],
    "a board with a filter, and the days of another": [view("Board"), click(".choice", "guri"), click(".choice", "Between two dates"), { marks: true }],
    "a board where nothing fits": [view("Board"), click(".date:not(.out)", "10"), click(".date:not(.out)", "20"), { marks: true }],
    "a board with its filters closed": [view("Board"), click("#header .filter-bar .link"), click(".choice", "Needs you"), click(".filter-button"), { marks: true }],
    "a board without its filters": [view("Board"), click("#header .filter-bar .link"), { marks: true }],
    "the text of a page that the keys chose": [view("Wiki"), above],
    "the modes of a page": [view("Wiki"), click("#header .more")],
    "the first page, with what was opened and edited below": [view("Wiki")],
    "a page without anything": [lisbon],
    "a page with headings": [go("#wiki/museums")],
    "the last heading of a page": [go("#wiki/museums"), click("#left .channel .open", "Money")],
    "the pages that are found": [view("Wiki"), click("#header .find"), write("river")],
    "what changed in a page": [view("Wiki"), click(".part .changed"), click(".change .open")],
    "a number that is wrong": [section("Advanced"), click("#page input"), all, write("31"), press("Enter")],
  },
  busy: {
    "what starts again": [go("@claude")],
    "a message that waits for an agent that works": [go("@guri")],
    "the machines": [go("#ideas")],
    "a switch that is not on yet": [section("Plugins")],
    "a board that failed": [view("Board")],
    "a view that failed": [view("Routines")],
    "a page that is written": [view("Wiki"), ...writes("Live preview")],
    "the source of a page": [view("Wiki"), ...writes("Source")],
    "the names of pages that fit": [lisbon, ...writes("Live preview"), write("See [[mus")],
  },
  crowd: {
    "a long sidebar, and long names": [go("#ideas")],
    "a long sidebar, a little down": [go("#ideas"), wheel("#left .list", 100)],
    "a long sidebar, at the end": [go("#ideas"), wheel("#left .list", 9000)],
    "a long sidebar, at its beginning again": [go("#ideas"), wheel("#left .list", 9000), wheel("#left .list", -9000)],
    "many agents": [go("#ideas")],
    "many agents, after the mouse dragged them": [go("#ideas"), drag(".agents", -60), { marks: true }],
    "many agents, back": [go("#ideas"), drag(".agents", -60), drag(".agents", 200), { marks: true }],
    "a code and a table that are wide": [go("#aside")],
    "a long name inside another channel": [go("#aside"), press("ArrowLeft", "ArrowRight", "ArrowDown"), { marks: true }],
    "tables that need more than one line": [go("#a-table")],
    "tables whose columns share the room": [go("#b-table")],
    "images": [go("#images")],
    "a long board": [view("Board")],
    "a long board, down": [view("Board"), wheel(".of-board", 100)],
    "what fits, further down": [go("#ideas"), write("#"), press(...Array(12).fill("ArrowDown"))],
    "where to go, further down": [go("#ideas"), click("button.place"), press(...Array(14).fill("ArrowDown"))],
  },
  door: {
    "the door": [],
    "the door with a name": [click("#door input"), write("emilia")],
    "the door, with a wrong password": [...say("emilia", "wrong"), press("Enter")],
    "the door while it checks": [...say("slow", "wrong"), press("Enter")],
    "the door when it could not": [...say("full", "wrong"), press("Enter")],
    "an invitation": [invite],
    "an invitation that is not valid": [invite, ...say("bea", "bea's word"), press("Enter")],
  },
  accounts: {
    "the accounts": [section("Accounts")],
    "a link that asks for the password": [section("Accounts"), click("#page .setting button", "Link")],
    "a link with a wrong password": [section("Accounts"), click("#page .setting button", "Link"), write("wrong"), press("Enter")],
    "nothing needs the person": [go("#sales")],
  },
};

/** What the mouse goes over in each place, with its text if it is not the first one. */
const OVER = [
  ["a conversation", [go("#ideas")], [["#left .part-top", "Board"], ["#left .part-more"], ["#left .part-top", "Channels"], [".find"], [LEFT, "ideas"], [LEFT, "sales"], [LEFT, "terminal"], [LEFT, "ana"], [".me"],
    ['#header button[aria-label$="right sidebar"]'], ['#header button[aria-label^="What to do"]'], ["#right .agent", "All"], ['#right .agent[aria-label="The work of claude"]'], ["#right .job", "prices page"], ["#right .job", "new header"], ["#right .status .open"],
    [".message", "maybe"], [".changed"], [".code"], ["button.place"], ["#box .add"], [".send"]]],
  ["a message", [go("#ideas"), mouse(".message", "maybe", "move")], [[".message .edit"]]],
  ["the menu of a channel", [go("#ideas"), options], [[".menu .item", "Notify"], [".menu .item", "Rename"]]],
  ["where to go", [go("#ideas"), click("button.place")], [[".popup .option", "sales"]]],
  ["the channels that were opened", [go("#website")], [[".opened-go"]]],
  ["a message of a chat", [go("#website"), mouse(".message", "", "move")], [[".message .icon-button"]]],
  ["the wiki", [view("Wiki")], [["#left .channel", "Lisbon"], ["#left .part-top", "Wiki"], [".page-link"], [".page-link.missing"], [".mode"], [".part .changed"], [".part .verify"]]],
  ["the board", [view("Board")], [[".goal-card"]]],
  ["the routines", [view("Routines")], [[".entry"]]],
  ["what a chat asks", [go("@claude/prices page")], [["#question .option", "Year"], ["#question button", "Month"], ["#right .job", "prices page"]]],
  ["the profile", [section("Profile")], [[".sections button", "People"], ["#page .page button", "Change"], ["#page .page button", "Another"], [".dot-choice"]]],
  ["the people", [section("People")], [["button.setting", "@ana"]]],
  ["the plugins", [section("Plugins")], [["[role=switch]"]]],
];

/** What is wrong on purpose, to know that it is found: what the page does, how it is as before, and what has to be said. */
const WRONG = {
  "an icon that is missing": ['document.querySelector("#header .icon").style.visibility = "hidden"', 'document.querySelector("#header .icon").style.visibility = ""', 'box "icon-button side"'],
  "a word that is another": ['(one = [...document.querySelectorAll("#left .row .name")].find((one) => one.textContent === "ideas").firstChild).data = "ideos"', 'one.data = "ideas"', 'word "ideos"'],
  "one pixel of padding": ['document.querySelector("#left .me").style.paddingLeft = parseFloat(getComputedStyle(document.querySelector("#left .me")).paddingLeft) + 1 + "px"', 'document.querySelector("#left .me").style.paddingLeft = ""', "-2,0 away"],
  "another color": ['document.querySelector("#left").style.background = "rgb(238 235 228)"', 'document.querySelector("#left").style.background = ""', 'box "list"'],
};

/** Each one with its `name`, its `world`, its `steps` and what its last object says. */
export const states = [
  ...Object.entries(STATES).flatMap(([world, all]) => Object.entries(all).map(([name, steps]) => {
    const more = typeof steps.at(-1) === "object" ? steps.at(-1) : undefined;
    return { name, world: world === "accounts" ? "door" : world, out: world === "door", width: 1440, ...more, steps: more ? steps.slice(0, -1) : steps };
  })),
  ...OVER.flatMap(([name, steps, all]) => all.map(([selector, text = ""]) => ({ name: `over ${name} ${selector.replace(/\W+/g, " ").trim()} ${text}`.trim(), world: "demo", width: 1440, over: [selector, text], steps }))),
  ...Object.entries(WRONG).map(([name, wrong]) => ({ name: `it finds ${name}`, world: "demo", width: 1440, wrong, steps: [go("#website")] })),
];
