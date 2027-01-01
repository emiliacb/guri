/** tui in a terminal that is not on any screen, with a person that writes. */
import { cpSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inksOf } from "../src/palette.js";
import { newFolder } from "./folders.js";
import { PASSWORD, ROOT, until } from "./setup.js";

export const [UP, DOWN, RIGHT, LEFT] = ["A", "B", "C", "D"].map((letter) => `\x1b[${letter}`);
export const ESCAPE = "\x1b";
const PROGRAMS = join(ROOT, "tests", "programs"); // instead of the ones of the computer

/** What paints with one of the colors that a person has there, as in \x1b[…m. */
export const inkOf = (name, colors) => Bun.color(inksOf(colors)[name], "ansi-16m").slice(2, -1);
export const plain = (text) => text.replace(/\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07]*\x07/g, ""); // a notification is in no row

export function createTerminal(guri) {
  const code = newFolder(); // a copy, because a test changes it
  const keychain = join(code, "keychain.json");
  const copied = join(code, "copied"); // instead of the clipboard of who runs this
  const opened = join(code, "opened"); // the last address, instead of the browser of who runs this
  const rows = new Map(); // what each one shows, by number
  const decoder = new TextDecoder(); // only one: a character can arrive in two parts
  let typed = 0; // bytes
  let done = 0; // the ones that the program did, as settled-terminal.js says

  const shown = () => [...rows].sort(([a], [b]) => a - b).map(([, row]) => plain(row)).join("\n");
  const chosen = () => [...rows.values()].flatMap((row) => [...row.matchAll(/\x1b\[7m ((?:[^\x1b]|\x1b\[2?4m)*)/g)].map((match) => plain(match[1]).trim())).join(); // with the words that are underlined
  /** The rows of the left sidebar, without what they have at the end. */
  const listed = () => [...rows].sort(([a], [b]) => a - b).map(([, row]) => plain(row.split("\x1b[1G").at(-1)).split("│")[0].replace(/[ …▸▾▴+⚙]+$/, "").trim()).filter(Boolean);
  const sees = (text) => until(() => shown().includes(text), `${text} in:\n${shown()}`);
  const chooses = (text) => until(() => chosen().includes(text), `${text} chosen, and not ${chosen()}, in:\n${shown()}`);

  /** What is seen in a row, by column: the sidebars are written over it, after going to theirs. */
  function cellsOf(row) {
    const cells = [];
    let column = 0;
    for (const [, to, , text] of row.matchAll(/\x1b\[(\d+)G|(\x1b\[[0-9;?]*[a-zA-Z])|([^\x1b]+)/g)) {
      if (to) column = Number(to) - 1;
      for (const { segment } of new Intl.Segmenter().segment(text ?? "")) {
        cells[column] = segment;
        const size = Bun.stringWidth(segment);
        if (size > 1) cells[column + 1] = "";
        column += size;
      }
    }
    return Array.from(cells, (cell) => cell ?? " ");
  }
  /** The screen as a person sees it. */
  const seen = () => [...rows].sort(([a], [b]) => a - b).map(([, row]) => cellsOf(row).join("").trimEnd()).join("\n");

  /** Where a text is, for the mouse. `after` is another one that has to be before it, in its row or above. */
  function placeOf(text, after) {
    const all = [...rows].sort(([a], [b]) => a - b).map(([number, row]) => ({ number, cells: cellsOf(row) }));
    let start = after === undefined ? 0 : all.findIndex(({ cells }) => cells.join("").includes(after));
    let from = after === undefined ? 0 : all[start]?.cells.join("").indexOf(after) + after.length;
    for (; start < all.length && start >= 0; start++, from = 0) {
      const at = all[start].cells.join("").indexOf(text, from);
      if (at < 0) continue;
      let length = 0;
      const column = all[start].cells.findIndex((cell) => (length += cell.length) > at);
      return { row: all[start].number, column: column + 1 };
    }
    throw new Error(`there is no ${text} in:\n${seen()}`);
  }
  const mouse = (button, { row, column }, end = "M") => press(`\x1b[<${button};${column};${row}${end}`);
  async function click(text, { after, button = 0 } = {}) {
    const at = placeOf(text, after);
    await mouse(button, at);
    await mouse(button, at, "m");
  }
  /** From a text to another one that is below, or to the one that is `after` some text. `held` is what to see before it is left there. */
  async function drag(from, to, { after = from, held } = {}) {
    const [start, end] = [placeOf(from), placeOf(to, after)];
    await mouse(0, start);
    await mouse(32, end);
    await held?.();
    await mouse(0, end, "m");
  }
  /** One step of the wheel over a text. */
  const wheel = (text, { after, down = true } = {}) => mouse(down ? 65 : 64, placeOf(text, after));

  /** tui draws whole rows: it goes to the start of one, cleans it and writes it. */
  function read(data) {
    terminal.output = (terminal.output + decoder.decode(data, { stream: true })).replace(/\x1b\]7777;(\d+)\x07/g, (_, bytes) => { done = Number(bytes); return ""; });
    for (const [, row, text] of terminal.output.matchAll(/\x1b\[(\d+);1H\x1b\[0m\x1b\[2K(.*?)(?=\x1b\[\d+;\d+H|$)/gs)) rows.set(Number(row), text);
  }

  async function press(...keys) {
    for (const key of keys) { // one at a time: an Escape and what follows would be one key
      terminal.screen.terminal.write(key);
      typed = Math.max(typed, done) + Buffer.byteLength(key); // a test can write to the screen without this
      for (const end = performance.now() + 3_000; done < typed && performance.now() < end && terminal.screen.exitCode === null;) await Bun.sleep(1);
    }
  }

  /** Opens the program, with the sessions of the last time. @param {string[]} args the gateway, if it is not the one of the folder */
  async function launch(...args) {
    for (const folder of ["src", "plugins", "skills"]) cpSync(join(ROOT, folder), join(code, folder), { recursive: true });
    for (const name of ["pbcopy", "open"]) await Bun.spawn([join(PROGRAMS, name), "first"]).exited; // macOS checks a new program the first time that it runs, one after the other in all the computer. So they are files of the repository, and not new ones for each terminal
    typed = done = 0;
    terminal.screen = Bun.spawn([process.execPath, "--preload", join(ROOT, "tests", "settled-terminal.js"), join(code, "src", "main.js"), "tui", "--dir", guri.dir, ...args], { terminal: { cols: 160, rows: 24, data: (_, data) => read(data) }, env: { ...process.env, GURI_TEST_KEYCHAIN: keychain, GURI_TEST_COPIED: copied, GURI_TEST_OPENED: opened, PATH: `${PROGRAMS}:${process.env.PATH}`, TERM: "xterm-256color", COLORTERM: "truecolor", NO_COLOR: "", TERM_PROGRAM: "WezTerm", SSH_CONNECTION: "", KITTY_WINDOW_ID: "", TMUX: "" } });
  }

  /** Until it asks who it is, with no session kept. */
  async function start(...args) {
    writeFileSync(keychain, "[]");
    await launch(...args);
    await until(() => plain(terminal.output).includes("Username"), () => `Username in:\n${plain(terminal.output)}`);
  }

  async function open() {
    await start();
    await press("emilia\r");
    await until(() => plain(terminal.output).includes("Password"));
    await press(`${PASSWORD}\r`);
    await until(() => shown().includes("#sales"), () => `#sales in:\n${plain(terminal.output)}`); // without a screen yet, what it said
    await press("\x15"); // it erases nothing, and once it is done the screen has all that it asked for
  }

  const terminal = { output: "", screen: undefined, chooses, chosen, click, code, copied, drag, keychain, launch, listed, open, opened, press, rows, seen, sees, shown, start, wheel };
  return terminal;
}
