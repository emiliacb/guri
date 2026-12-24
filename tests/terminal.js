/** tui in a terminal that is not on any screen, with a person that writes. */
import { cpSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newFolder } from "./folders.js";
import { PASSWORD, ROOT, until } from "./setup.js";

export const [UP, DOWN, RIGHT, LEFT] = ["A", "B", "C", "D"].map((letter) => `\x1b[${letter}`);
export const ESCAPE = "\x1b";
export const plain = (text) => text.replace(/\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07]*\x07/g, ""); // a notification is in no row

export function createTerminal(guri) {
  const code = newFolder(); // a copy, because a test changes it
  const copied = join(code, "copied"); // instead of the clipboard of who runs this
  const opened = join(code, "opened"); // the last address, instead of the browser of who runs this
  const rows = new Map(); // what each one shows, by number
  const decoder = new TextDecoder(); // only one: a character can arrive in two parts

  const shown = () => [...rows].sort(([a], [b]) => a - b).map(([, row]) => plain(row)).join("\n");
  const chosen = () => [...rows.values()].flatMap((row) => [...row.matchAll(/\x1b\[7m ([^\x1b]*)/g)].map((match) => match[1].trim())).join();
  /** The rows of the left sidebar, without what they have at the end. */
  const listed = () => [...rows].sort(([a], [b]) => a - b).map(([, row]) => plain(row.split("\x1b[1G").at(-1)).split("│")[0].replace(/[ ›]+$/, "").trim()).filter(Boolean);
  const sees = (text) => until(() => shown().includes(text), `${text} in:\n${shown()}`);
  const chooses = (text) => until(() => chosen().includes(text), `${text} chosen, and not ${chosen()}, in:\n${shown()}`);

  /** tui draws whole rows: it goes to the start of one, cleans it and writes it. */
  function read(data) {
    terminal.output += decoder.decode(data, { stream: true });
    for (const [, row, text] of terminal.output.matchAll(/\x1b\[(\d+);1H\x1b\[0m\x1b\[2K(.*?)(?=\x1b\[\d+;\d+H|$)/gs)) rows.set(Number(row), text);
  }

  async function press(...keys) {
    for (const key of keys) {
      terminal.screen.terminal.write(key);
      await Bun.sleep(120); // an Escape and what follows would be one key
    }
  }

  /** Until it asks who it is. */
  async function start() {
    for (const folder of ["src", "plugins", "skills"]) cpSync(join(ROOT, folder), join(code, folder), { recursive: true });
    writeFileSync(join(code, "pbcopy"), `#!/bin/sh\ncat > '${copied}'\n`, { mode: 0o755 });
    for (const name of ["open", "xdg-open"]) writeFileSync(join(code, name), `#!/bin/sh\nprintf %s "$1" > '${opened}'\n`, { mode: 0o755 });
    terminal.screen = Bun.spawn([process.execPath, join(code, "src", "main.js"), "tui", "--dir", guri.dir], { terminal: { cols: 130, rows: 24, data: (_, data) => read(data) }, env: { ...process.env, PATH: `${code}:${process.env.PATH}`, TERM: "xterm-256color", TERM_PROGRAM: "WezTerm", SSH_CONNECTION: "", KITTY_WINDOW_ID: "", TMUX: "" } });
    await until(() => plain(terminal.output).includes("Username"));
  }

  async function open() {
    await start();
    await press("emilia\r");
    await until(() => plain(terminal.output).includes("Password"));
    await press(`${PASSWORD}\r`);
    await sees("#sales");
  }

  const terminal = { output: "", screen: undefined, chooses, chosen, code, copied, listed, open, opened, press, rows, sees, shown, start };
  return terminal;
}
