/** The list of the keys, and what a person changes of it. */
import { expect, test } from "bun:test";
import { nameOf } from "../../plugins/tui/pressed.js";
import { changed, createShortcuts, hint, textOf, warningOf } from "../../src/keys.js";

const titles = (shortcuts, text) => shortcuts.listOf(text, { master: "m", press() {} }).map(({ title }) => title);

test("the list goes by parts, says what is written, and does the shortcut that is chosen", () => {
  const did = [];
  const [terminal, browser] = [true, false].map((is) => createShortcuts({ mine: () => ({}), terminal: is }));
  expect(titles(terminal, "conversation")).toEqual(["Anywhere", "Alt+↑ or Ctrl+P", "Alt+↓ or Ctrl+N"]);
  expect(titles(browser, "conversation")).toEqual(["Anywhere", "Alt+↑", "Alt+↓"]);
  expect(titles(terminal, "nothing like this")).toEqual([]);
  for (const text of ["searches", "sends", "renames"]) terminal.listOf(text, { master: "m", press: (key) => did.push(key) })[1].run(); // "sends" is not a shortcut, and there is no row to rename
  expect(did).toEqual(["ctrl+k"]);
  expect(["alt+shift+up", "up down", "?", "enter"].map(textOf)).toEqual(["Alt+Shift+↑", "↑ ↓", "?", "Enter"]);
});

test("a key is said as it is pressed, and only one that is alone can be clicked", () => {
  expect(hint("up down", "choose")).toEqual({ text: "↑ ↓ choose" });
  expect(hint("space", "stays")).toEqual({ text: "Space stays", key: " " });
});

test("each person has their own, which the code calls by the usual ones", () => {
  let mine = { search: "main+j", sidebar: "alt+s" };
  const [terminal, mac] = [createShortcuts({ mine: () => mine, terminal: true }), createShortcuts({ mine: () => mine, usual: () => "cmd" })];
  expect(["ctrl+j", "cmd+j", "alt+s", "ctrl+k", "ctrl+b"].map(terminal.read)).toEqual(["ctrl+k", undefined, "ctrl+b", "", ""]);
  expect(["cmd+j", "ctrl+j", "ctrl+o"].map(mac.read)).toEqual(["ctrl+k", undefined, undefined]);
  expect(titles(mac, "searches")).toEqual(["Anywhere", "Cmd+J"]);
  expect([titles(mac, "options"), titles(mac, "chooses a message")]).toEqual([["Anywhere", "Ctrl+O"], ["Text", "Ctrl+X"]]);
  expect([terminal, mac].map((one) => titles(one, "saves a change")[1])).toEqual(["Ctrl+Enter", "Cmd+Enter"]);
  expect(terminal.hintsOf("Text", "enter", "search")).toEqual([{ text: "Enter sends", key: "enter" }, { text: "Ctrl+J searches", key: "ctrl+j" }]);
  mine = { main: "cmd" };
  expect([terminal.read("ctrl+k"), mac.kept("cmd+j"), terminal.kept("ctrl+j"), terminal.kept("alt+j")]).toEqual(["ctrl+k", "main+j", "main+j", "alt+j"]);
  mine = { main: "option" };
  expect([terminal.read("alt+k"), mac.read("alt+k"), mac.textOf("main+k")]).toEqual(["ctrl+k", "ctrl+k", "Alt+K"]);
});

test("only what is not the usual is kept, and what cannot be is refused with the reason", () => {
  let mine = changed({}, "search", "main+u");
  expect(mine).toEqual({ search: "main+u" });
  expect(changed(mine, "search", "main+k")).toEqual({});
  expect(changed(mine, "search")).toEqual({});
  mine = changed(mine, "main", "option");
  expect([mine, changed(mine, "main"), changed(mine)]).toEqual([{ search: "main+u", main: "option" }, { search: "main+u" }, {}]);
  const wrong = (keys, name = "search") => { try { changed({}, name, keys); } catch ({ message }) { return message; } };
  for (const keys of ["ctrl+c", "main+d", "main+m"]) expect(wrong(keys)).toMatch(/^Ctrl\+[CDM] (closes the terminal|is Enter)/);
  for (const keys of ["j", "enter", "escape", "up", "tab", "main+enter", "main+j "]) expect(wrong(keys)).toContain("with the main key");
  expect([wrong("main+b"), wrong("ctrl+b"), wrong("alt+up")]).toEqual(["shows or hides the left sidebar", "shows or hides the left sidebar", "goes to the conversation above"].map((does) => `those keys are already of the one that ${does}`));
  expect([wrong("shift", "main"), wrong("main+u", "nothing")]).toEqual(["the main key can be ctrl, cmd, option", "there is no shortcut called nothing"]);
  expect(() => changed({ search: "alt+b" }, "main", "option")).toThrow("of the one that shows or hides the left sidebar");
});

test("a combination that a program usually keeps works, with a word about it", () => {
  const about = (keys, name = "search", main) => warningOf({ main, [name]: keys }, name);
  expect([about("main+t"), about("alt+j"), about("main+j", "search", "option")]).toEqual([expect.stringContaining("browser"), expect.stringContaining("Meta"), expect.stringContaining("Meta")]);
  expect([about("main+j"), about("main+w", "options"), about("alt+up"), warningOf({}, "search")]).toEqual([undefined, undefined, undefined, undefined]);
});

test("a terminal says each combination its own way", () => {
  const all = { "\x0b": "ctrl+k", "\x1b[1;3A": "alt+up", "\x1b\x1b[B": "alt+down", "\x1b[1;4A": "alt+shift+up", "\x1b[1;5C": "ctrl+right", "\x1bk": "alt+k", "\x1bK": "alt+shift+k", "\x1b[Z": "shift+tab", "\t": "tab", "\x1bOA": "up", "\x1b": "escape", "k": "k", "\x03": "\x03", "\x04": "\x04" };
  for (const [part, name] of Object.entries(all)) expect([part, nameOf(part)]).toEqual([part, name]);
});
