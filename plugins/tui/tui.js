/** The full-screen terminal UI. openUi() loads it again when it changes, and `state` survives. */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { createInterface } from "node:readline";
import { PassThrough, Writable } from "node:stream";
import { StringDecoder } from "node:string_decoder";
import { EMPTY, activityOf, createApp, createNavigation, loadingText, machineLines, threadOf, withoutSpaces } from "guri/ui";
import { alertOf } from "./alert.js";
import { NEWLINE, lineOf, lineRow, typeIn } from "./line.js";
import { HANG, SOFT, markdownRows, paint, wrap } from "./markdown.js";
import { goOut } from "./out.js";
import { selectedParts, selectedText } from "./selection.js";
import { createSettings } from "./settings.js";

const WHEEL_ROWS = 3;
const ENTER = "\x1b[?1049h\x1b[?7l\x1b[?1002h\x1b[?1006h\x1b[?2004h\x1b[?1004h\x1b[2J"; // own screen, no automatic wrap, mouse wheel and drags, marked pastes, and when it gets or loses the focus
const LEAVE = "\x1b[?1004l\x1b[?2004l\x1b[?1006l\x1b[?1002l\x1b[?7h\x1b[?25h\x1b[?1049l";
const PASTE = "\uE001"; // where a paste starts and ends in what the editor is about to get
const PASTED = "\uE002";
const KEYS = { "\x7f": "backspace", "\b": "backspace", "\x1b[A": "up", "\x1b[B": "down", "\x1b[C": "right", "\x1b[D": "left", "\r": "enter", "\t": "tab", "\x1b": "escape", "\x0f": "ctrl+o", "\x12": "ctrl+r", "\x13": "ctrl+s", "\x14": "ctrl+t" };
const IDLE_MS = 60_000; // without a key
const LOGIN_TRIES = 3;
const DRAWER_ROWS = 10; // commands or channels that the drawer shows at once
const PINNED_ROWS = 3; // of the message that stays at the top
const SIDEBAR = 24; // columns
const PLACE_FIELD = 36; // columns
const NEWS = "●"; // there is something new in what is not seen
const WIDE = { left: 90, right: 120 }; // columns from which each sidebar is always there, and not only while it has the keys

// ─── Text ───────────────────────────────────────────────────────────────────────────────────────────

const PLACE = "TEXT"; // where the text goes in a prompt

const safe = (text) => Bun.stripANSI(text).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "");
const clean = (text) => safe(text).replace(/\t/g, "  ");
const fill = (style, text, plain) => style.includes(PLACE) ? style.replace(PLACE, () => text) : plain;

/** Draws a prompt with the functions in ~/.zshrc. Detached, so zsh cannot take over the terminal. */
const zsh = (segments) => new Promise((done) => {
  const script = `print -rn -- @@; print -rnP -- "$(${segments} && prompt_end)"`;
  const child = execFile("zsh", ["-ic", script], { detached: true, timeout: 3_000 }, (_error, out) => done(out?.split("@@").pop() ?? ""));
  child.stdin?.end();
});

/** Exactly that wide: cut or filled with spaces. */
function fit(text, width) {
  const short = Bun.stringWidth(text) > width ? `${Bun.wrapAnsi(text, width - 1, { hard: true, trim: false, wordWrap: false }).split("\n")[0]}…` : text;
  return short + " ".repeat(Math.max(0, width - Bun.stringWidth(short)));
}

// ─── The conversation ───────────────────────────────────────────────────────────────────────────────

const [name, idle, nowhere] = await Promise.all(["prompt_segment black default TEXT", "prompt_segment black default @%n && prompt_segment blue black TEXT", "prompt_segment black default @%n && prompt_segment black 244 TEXT"].map(zsh));
const margin = " ".repeat(Math.max(0, Bun.stripANSI(name).indexOf("TEXT"))); // what the prompt leaves before a name, so bots start there too

const tint = (color, text) => `${Bun.color(color, "ansi-16m")}${text}\x1b[39m`;

const loading = (work, ms) => paint(33, loadingText(work, ms));

/** The message that a new subchannel leaves in the one above. Up selects it and Enter goes in. */
function cardText({ name, ...child }, picked) {
  const title = picked ? `${paint(7, ` ${name} `)} ${paint(90, "Enter to go in")}` : paint(1, name);
  return `opened a subchannel\n${paint(90, "╭")} ${title}\n${paint(90, `╰ ${activityOf(child)}`)}`;
}

/** The rows of a message. The text hangs to the right of the name, and a reply on its way has `loading` instead. Gray until a bot reads it. With `again` the name is left out. */
function messageRows({ person, author, content, waiting, color }, width, again = false, picked = false) {
  const called = color ? tint(color, `@${author}`) : `@${author}`;
  const who = person ? fill(name, called, color ? `${called} ` : paint(36, `${called} `)) : `${margin}${content.system ? paint(content.failed ? "1;31" : 90, "system") : paint(color ? 1 : "1;32", called)} `;
  const text = clean(content.text ?? "");
  const drawn = content.loading || (content.child && cardText(content.child, picked));
  const indent = Bun.stringWidth(who);
  const above = indent > width / 2; // too narrow to indent
  const room = above ? width : width - indent;
  const rows = drawn ? drawn.split("\n").flatMap((line) => wrap(line, room).map((row, i) => (i ? SOFT : HANG) + row)) : markdownRows(text.trim() ? text : "(no reply)", room, waiting);

  if (above) return ["", ...(again ? [] : [who]), ...rows];
  return ["", ...rows.map((row, i) => (i || again ? " ".repeat(indent) : who) + row)];
}

/**
 * What covers the top of the conversation: the last message of a person that starts above `first`, cut if it is long.
 * The next one pushes it out.
 */
function pinnedRows(asked, first, room, width) {
  const last = asked.findLast(({ start }) => start < first);
  if (!last || room < 4 * PINNED_ROWS) return [];

  const next = asked.find(({ start }) => start >= first);
  const more = last.rows.length - PINNED_ROWS;
  const label = more > 0 ? `… +${more} ` : "";
  const rows = [...last.rows.slice(0, PINNED_ROWS), paint(90, label + "─".repeat(Math.max(0, width - label.length)))];
  return rows.slice(0, next ? next.start - first : rows.length);
}

// ─── Writing and choosing ───────────────────────────────────────────────────────────────────────────

const notice = (text) => paint(31, clean(text).replace(/\n/g, " "));

/** The images in a paste that is only paths, as a terminal writes the files dropped on it. Otherwise none. */
function imagePaths(text) {
  const isImage = (path) => /^\/.*\.(png|jpe?g|gif|webp|heic|tiff?|bmp)$/i.test(path) && existsSync(path);
  const full = (path) => {
    try { return path.startsWith("file://") ? decodeURIComponent(path.slice(7)) : path.replace(/^~(?=\/)/, homedir()); } catch { return path; }
  };
  const whole = full(text.trim());
  if (isImage(whole)) return [whole];

  // Only a plain space separates: the names of the screenshots of macOS have other kinds.
  const words = [...text.matchAll(/'([^']*)'|"([^"]*)"|((?:\\.|[^ \n\uE000\\])+)/g)];
  const paths = words.map(([, single, double, bare]) => full(single ?? double ?? bare.replace(/\\(.)/g, "$1")));
  return paths.every(isImage) ? paths : [];
}

/**
 * The marks of the images in a paste, or its text. An empty one is what a terminal sends when the clipboard has no text.
 * @param {string} text
 * @param {(path?: string) => Promise<string>} attach saves the image of a file, or the one in the clipboard, and returns its mark
 */
async function attachImages(text, attach) {
  const marks = [];
  for (const path of text ? imagePaths(text) : [undefined]) marks.push(`${await attach(path)} `);
  return marks.join("") || text;
}

/** What asks for the account that a bot needs. The person writes it where the messages go. */
function accountRows({ heading, about, label, bot, title, command, connected, problem }, width) {
  const line = "─".repeat(width - 2);
  const texts = heading ? [paint(1, heading), "", about, "", problem ? paint(31, clean(problem)) : paint(90, `Write ${label} and press Enter · Escape cancels`)] : [
    paint(1, `${connected ? "Change" : "Connect"} your ${title} account to talk to @${bot}`),
    "",
    `1. Run this in a terminal of yours:  ${paint(36, command)}`,
    "2. Paste the token here and press Enter. guri saves it encrypted and only uses it for you",
    "",
    problem ? paint(31, clean(problem)) : paint(90, "Tab copies the command · Escape cancels"),
  ];
  return [paint(90, `╭${line}╮`), ...texts.flatMap((text) => wrap(text, width - 4)).map((text) => `${paint(90, "│")} ${fit(text, width - 4)} ${paint(90, "│")}`), paint(90, `╰${line}╯`)];
}

/** The items in a box, around the chosen one if there is one. */
function drawerRows(items, chosen, room, width) {
  const size = Math.min(items.length, DRAWER_ROWS, room - 2); // without the borders
  const inner = width - 4;
  if (size < 1 || inner < 10) return [];

  const first = Math.max(0, chosen - size + 1);
  const column = Math.max(...items.map(({ title }) => title.length)) + 2;
  const line = "─".repeat(width - 2);
  const rows = items.slice(first, first + size).map(({ title, help }, i) => {
    const text = fit(clean(title).padEnd(column) + clean(help), inner);
    const inside = first + i === chosen ? paint(7, ` ${text} `) : ` ${text.slice(0, column)}${paint(90, text.slice(column))} `;
    return paint(90, "│") + inside + paint(90, "│");
  });
  return [paint(90, `╭${line}╮`), ...rows, paint(90, `╰${line}╯`)];
}

/** Cut if it is wider than that. */
const short = (text, width) => fit(text, Math.min(width, Bun.stringWidth(text)));

const newText = (unseen, news, failed) => unseen ? `${unseen > 99 ? "99+" : unseen}${failed ? "!" : ""}${news ? NEWS : ""}` : news && NEWS;

/** The titles of the tabs in one row, from the first one that lets the current one be seen. */
function tabsRow(tabs, onBar, held, width) {
  const at = tabs.findIndex(({ current }) => current);
  const titles = tabs.map(({ title, current, news }) => ` ${short(clean(title), width - (held || news ? 6 : 4))}${news ? ` ${NEWS}` : ""}${current && held ? " ↔" : ""} `);
  let first = 0;
  while (first < at && Bun.stringWidth(titles.slice(first, at + 1).join("")) + (first ? 2 : 1) > width) first++;
  return fit(paint(90, first ? "‹" : "") + titles.slice(first).map((title, i) => paint(first + i !== at ? 90 : onBar ? 7 : 1, title)).join(""), width);
}

/** The tabs of a side, and one level of what it shows, below the name of the row it is in and grouped by status, with the current one in bold. `small` is what is written in a small field. */
function sidebarRows({ tabs, onBar, note, failed, above, rows, bottom, current, chosen, held }, where, height, width, small) {
  const head = [
    ...(tabs.length ? [tabsRow(tabs, onBar, held && onBar, width - 1), paint(90, "─".repeat(width - 1))] : []),
    ...(above ? [paint(above.open ? 1 : 90, above.news ? `${fit(` ‹ ${clean(above.name)}`, width - 3)}${NEWS} ` : fit(` ‹ ${clean(above.name)}`, width - 1))] : []),
    ...(note ? wrap(clean(note), width - 3).map((row) => paint(failed ? 31 : 90, fit(` ${row}`, width - 1))) : []),
  ];
  const first = Math.max(0, (chosen < 0 ? current : chosen) - (height - head.length) + 1);
  const list = rows.slice(first).map(({ title, text, more, header, folded, count, pinned, key, naming, unseen, news, failed }, i) => {
    if (naming) return ` ${lineRow(small, width - 3, naming.hint)} `;
    const at = first + i;
    const mark = header ? `${folded ? "▸" : "▾"} ` : "";
    const end = at === chosen && held ? "↕" : header ? [newText(0, news), pinned && "•", key, count].filter(Boolean).join(" ") : [text && short(clean(text), Math.floor(width / 3)), newText(unseen, news, failed), more && "›"].filter(Boolean).join(" ");
    const row = `${fit(` ${mark}${clean(title)}`, width - 3 - Bun.stringWidth(end))} ${end} `;
    return paint(at === chosen ? 7 : at === current ? 1 : header ? 36 : unseen || news ? 39 : 90, row);
  });
  const all = [...head, ...list];
  const space = Array(Math.max(0, height - all.length)).fill(" ".repeat(width - 1));
  if (bottom >= 0 && space.length) all.splice(head.length + bottom, 0, ...space);
  return Array.from({ length: height }, (_, i) => {
    const row = all[i] ?? " ".repeat(width - 1);
    return where === "left" ? row + paint(90, "│") : paint(90, "│") + row;
  });
}

/** What goes before the input: the name of the channel, or in gray that there is none. */
const labelOf = (channel) => channel ? fill(idle, channel, paint(36, `${channel}> `)) : fill(nowhere, "no channel", paint(90, "no channel> "));

/**
 * The rows of the input, and where the cursor goes.
 * @param {string} label
 * @param {string} line
 * @param {number} cursor
 * @param {number} width
 */
function inputRows(label, line, cursor, width) {
  const rows = [label];
  const start = Bun.stringWidth(label);
  const indent = start <= width / 2 ? start : 0;
  let column = start;
  let at = 0;
  let place;

  function next() {
    rows.push(" ".repeat(indent));
    column = indent;
  }

  for (const { segment } of new Intl.Segmenter().segment(line)) {
    const size = Bun.stringWidth(segment);
    if (column + size > width || (at >= cursor && column >= width)) next();
    if (!place && at >= cursor) place = { row: rows.length - 1, column };
    if (segment === "\n") next();
    else {
      rows[rows.length - 1] += segment;
      column += size;
    }
    at += segment.length;
  }
  if (!place && column >= width) next();
  return { rows, place: place ?? { row: rows.length - 1, column } };
}

// ─── The mouse and the clipboard ────────────────────────────────────────────────────────────────────

/** @returns {Promise<void>} */
const copy = (text) => new Promise((done, fail) => {
  const child = execFile("pbcopy", { env: { ...process.env, LC_ALL: "en_US.UTF-8" } }, (error) => error ? fail(error) : done());
  child.stdin?.on("error", () => {}); // the callback already tells
  child.stdin?.end(text);
});

// ─── Getting in and out ─────────────────────────────────────────────────────────────────────────────

/** Asks until the gateway says yes. */
async function login(terminal, open) {
  for (let tries = 1; ; tries++) {
    const attempt = { name: (await terminal.ask("Username: ")).trim(), password: await terminal.ask("Password: ", true), device: `a terminal of ${hostname()}` };
    try {
      if (!attempt.password) Object.assign(attempt, { code: (await terminal.ask("Invitation: ", true)).trim(), password: await terminal.ask("New password: ", true) });
      if (attempt.code && attempt.password !== await terminal.ask("Again: ", true)) throw new Error("Wrong: the passwords do not match");
      return await open(attempt);
    } catch (error) {
      if (!error.message.startsWith("Wrong") || tries === LOGIN_TRIES) throw error;
      console.log(error.message);
    }
  }
}

/** One line at a time. */
async function chat(app, ask) {
  const { state } = app;
  const shown = new Map(); // the last message of each channel that was already there or was printed
  let line = "";

  function print() {
    const messages = app.messages(state.channel);
    if (state.notice) console.error(state.notice);
    state.notice = "";
    for (const { id, author, person, content } of messages) {
      if (!person && id > (shown.get(state.channel) ?? Infinity)) console.log(`\n${content.system ? "system" : author}: ${content.text || "(no reply)"}\n`);
    }
    shown.set(state.channel, messages.at(-1)?.id ?? 0);
  }

  app.onChange = print;
  print();
  while (line !== "/quit") {
    if (line) await app.send(line, state.channel);
    while (app.work(state.channel) || app.messages(state.channel).some(({ waiting }) => waiting)) await Bun.sleep(20);
    line = (await ask(`${app.placeName(state.channel)}> `)).trim();
  }
  app.quit();
}

// ─── The screen ─────────────────────────────────────────────────────────────────────────────────────

/**
 * @param {object} host what openUi() gives: where the gateway is, in url and unix, and image, openTerminal and state
 * @returns {Promise<() => void>} closes the screen
 */
export async function open({ url, unix, image, openTerminal, state }) {
  if (!state.app) {
    const terminal = openTerminal();
    const app = createApp({ url, unix }, { state: {}, quit: () => process.exit(0) });
    await login(terminal, app.login);
    if (!process.stdin.isTTY || !process.stdout.isTTY) return chat(app, terminal.ask);
    terminal.close();
    state.app = app;
  } else if (state.createApp !== createApp) state.app = await state.app.replace(createApp); // ui.js changed
  state.createApp = createApp;
  return openScreen(state.app, async (path) => (await state.app.call("POST /images", { data: image(path) })).text);
}

function openScreen(app, attach) {
  app.goOut = (path, input, on) => goOut(app.call, path, input, on);
  const { state } = app;
  const { stdin, stdout } = process;
  const keys = new PassThrough();
  const editor = createInterface({ input: keys, output: new Writable({ write: (_c, _e, done) => done() }), terminal: true, history: state.history ?? [], historySize: 200 });
  const decoder = new StringDecoder("utf8");
  const { error: logError } = console;
  let pending = "";
  let pasting = false;
  let pasted; // the text of the paste that is arriving
  let drawn = [];
  let shown = { rows: [], messages: [], sides: [], left: 0, cursor: "" }; // the last screen, without the selection. The rows start after `left` columns, and the sidebars go over them
  let selection; // while the mouse drags, and then the screen stays still
  let cards = []; // the subchannels on the screen, as messages
  let thread;
  let stale = true;
  let closed = false;
  let since = 0;
  let moves = false; // whether a line of the machines changes with the time
  let queued = false;
  let attaching = Promise.resolve(); // the images that are on their way to the gateway, and the keys that came after them
  let busy = 0;
  let small; // the small field that is open, as navigation.small() says it
  let line = lineOf(); // what is written in it
  const navigation = createNavigation({
    app,
    field: {
      text: () => editor.line.replaceAll(NEWLINE, "\n"),
      before: () => editor.line.slice(0, editor.cursor).replaceAll(NEWLINE, "\n"),
      replace: (typed, word) => keys.write("\x7f".repeat(typed.length) + word), // backspaces over what was typed
      set: (text) => keys.write(`\x05\x15${text.replaceAll("\n", NEWLINE)}`), // to the end, and everything before out
    },
    cards: () => cards,
    copier: copy,
    redraw: refresh,
    openSettings: (section) => settings.open(section),
  });
  const settings = createSettings({ app, redraw, fit, copy: (text) => navigation.copy(text, copy) });

  state.scroll ??= 0; // rows below the visible part
  state.focus ??= { on: true, typed: Date.now() }; // `on` is what the terminal said last, and `known` that it says it

  /** Whether the person has the conversation of this terminal in front, and not its settings. One that does not say it has them while they write. */
  const isFocused = () => !settings.isOpen() && (state.focus.known ? state.focus.on : Date.now() - state.focus.typed < IDLE_MS);

  /** Writes the rows that changed, with the selection over them. */
  function show() {
    const parts = selection?.moved ? selectedParts(shown.rows, selection) : [];
    const { sides, left } = shown;
    const over = (i) => sides.map(({ column, rows: side }) => `\x1b[0m\x1b[${column}G${side[i]}`).join("");
    const rows = shown.rows.map((row, i) => (left ? `\x1b[${left + 1}G` : "") + row + over(i));
    for (const { row, start, text } of parts) if (text) rows[row] += `\x1b[${row + 1};${left + start + 1}H${paint(7, text)}`;
    const changes = rows.map((row, i) => row === drawn[i] ? "" : `\x1b[${i + 1};1H\x1b[0m\x1b[2K${row}\x1b[0m`).join("");

    drawn = rows;
    stdout.write(`\x1b[?2026h\x1b[?25l${changes}${shown.cursor}\x1b[?2026l`);
  }

  /** The left button selects, and letting it go copies. */
  function mouse(button, column, row, released) {
    const at = { row: Math.max(0, Math.min(row - 1, shown.rows.length - 1)), column: Math.max(0, column - 1 - shown.left) };
    if (button === 0 && !released && small) navigation.leave();
    if (button === 0 && !released) selection = { from: at, to: at, moved: false };
    else if (selection && (button === 32 || released)) {
      if (at.row !== selection.to.row || at.column !== selection.to.column) Object.assign(selection, { to: at, moved: true });
      if (released) {
        if (selection.moved) navigation.copy(selectedText(shown.rows, selection, shown.messages), copy);
        selection = undefined;
      }
    }
    redraw();
  }

  function followSmall() {
    if (small === navigation.small()) return;
    small = navigation.small();
    line = lineOf(small?.start);
  }

  /** What is typed while a small field is open. */
  function typeSmall(part) {
    const key = KEYS[part.replace("O", "[")];
    if (key === "up" || key === "down") navigation.type(line.text, key === "up" ? -1 : 1);
    else if (key === "enter") navigation.finish(line.text);
    else if (key === "escape") navigation.leave();
    else {
      line = typeIn(line, part);
      navigation.type(line.text);
    }
    redraw();
  }

  function draw() {
    app.look(isFocused());
    if (selection) return show();
    followSmall();
    const columns = stdout.columns || 80;
    if (settings.isOpen()) {
      shown = { rows: settings.rows(columns, stdout.rows || 24, navigation.done()), messages: [], sides: [], left: 0, cursor: "" };
      return show();
    }
    const left = columns < WIDE.left ? 0 : SIDEBAR;
    const width = columns - left - (columns < WIDE.right ? 0 : SIDEBAR);
    const height = stdout.rows || 24;
    const work = app.work(state.channel);
    since = work ? since || Date.now() : 0;

    const asking = navigation.asking();
    const written = asking ? "•".repeat(editor.line.length) : clean(editor.line).replaceAll(NEWLINE, "\n");
    const label = small?.place ? `${lineRow(line, Math.min(PLACE_FIELD, width - 2), small.hint)}  ` : labelOf(asking ? "token" : app.placeName(state.channel));
    const box = inputRows(label, written, editor.cursor, width);
    const size = Math.min(box.rows.length, Math.max(1, Math.floor(height / 2)));
    const first = Math.max(0, Math.min(box.place.row, box.rows.length - size));
    const { items, chosen } = navigation.drawer();
    const options = asking ? accountRows(asking, width).slice(0, Math.max(0, height - size - 2)) : items.length ? drawerRows(items, chosen, height - size - 2, width) : [];
    const room = Math.max(0, height - size - 1 - options.length);

    if (stale || thread.width !== width || thread.busy !== Boolean(work)) {
      const rows = [];
      const asked = []; // where the messages of people are
      const opened = []; // where the ones of the subchannels are
      const written = []; // where the ones with a text are
      let split = 0; // where the reply on its way goes
      for (const { type, message, again } of threadOf(app.messages(state.channel), Boolean(work))) {
        if (type === "reply") split = rows.length;
        else if (type === "cleared") rows.push("", paint(90, "~".repeat(width)));
        else {
          const { id, person, content: { child } } = message;
          if (child) opened.push({ id, channel: child.id, start: rows.length + 1 });
          else if (person) asked.push({ start: rows.length + 1, rows: messageRows(message, width).slice(1) }); // always with the name
          const start = rows.length + 1;
          rows.push(...messageRows(message, width, again, id === navigation.picked()));
          if (message.content.text && !child) written.push({ start, end: rows.length, text: safe(message.content.text) });
        }
      }
      thread = { rows, asked, opened, written, split, busy: Boolean(work), width, total: thread?.width === width ? thread.total : undefined };
      stale = false;
    }
    const reply = work && { author: work.bot ?? "guri", color: work.color, content: { system: work.type === "command", loading: loading(work, Date.now() - since) } };
    const quiet = work ? [] : machineLines(app.machines(state.channel));
    moves = quiet.some((line) => line.moves);
    const extra = reply ? messageRows(reply, width) : quiet.flatMap(({ text }) => ["", ...wrap(clean(text), width).map((row) => paint(90, row))]);
    const all = [...thread.rows.slice(0, thread.split), ...extra, ...thread.rows.slice(thread.split)];
    const asked = thread.asked.map((one) => one.start > thread.split ? { ...one, start: one.start + extra.length } : one);
    if (state.scroll && thread.total !== undefined) state.scroll += all.length - thread.total; // what is being read stays still
    thread.total = all.length;
    state.scroll = Math.max(0, Math.min(state.scroll, all.length - room));
    const end = all.length - state.scroll;
    const top = Math.max(0, end - room);
    const pinned = pinnedRows(asked, top, room, width);
    cards = thread.opened.filter(({ start }) => {
      const row = start > thread.split ? start + extra.length : start;
      return row >= top + pinned.length && row < end;
    });
    const centered = EMPTY.map((text, i) => paint(i ? 90 : 1, " ".repeat(Math.max(0, Math.floor((width - text.length) / 2))) + fit(text, Math.min(width, text.length))));
    const visible = state.channel === null ? [...centered, ...Array(Math.floor(room / 2)).fill("")].slice(0, room) : [...pinned, ...all.slice(top + pinned.length, end)];
    const news = Object.fromEntries(Object.entries(navigation.news()).map(([where, is]) => [where, is && columns < WIDE[where]])); // the sidebars that are hidden
    const more = "↓ more below";
    const space = state.notice ? 0 : Math.max(0, Math.floor((width - Bun.stringWidth(more)) / 2)); // a notice needs the room
    const status = [
      state.scroll && " ".repeat(space) + paint(2, more),
      navigation.done() && paint(32, clean(navigation.done())),
      state.notice ? notice(state.notice) : !state.scroll && paint(90, fit([news.left && `← ${NEWS}`, news.right && `${NEWS} →`, clean(navigation.about())].filter(Boolean).join("  "), width).trimEnd()),
    ].filter(Boolean).join("  ");
    const messages = thread.written.map(({ start, end: last, text }) => {
      const by = room - visible.length - top + (start > thread.split ? extra.length : 0);
      return { start: start + by, end: last + by, text };
    }).filter((one) => one.start >= room - visible.length + pinned.length && one.end <= room);
    const rows = [...Array(room - visible.length).fill(""), ...visible, status, ...options, ...box.rows.slice(first, first + size)];

    const breadth = Math.min(SIDEBAR, columns);
    const lists = ["left", "right"].map((where) => ({ where, list: navigation.sidebar(where, columns >= WIDE[where]) }));
    const focused = lists.some(({ list }) => list.focused);
    const sides = lists.filter(({ where, list }) => columns >= WIDE[where] || list.focused)
      .map(({ where, list }) => ({ column: where === "left" ? 1 : columns - breadth + 1, rows: sidebarRows(list, where, rows.length, breadth, line) }));
    const cursor = focused || small ? "" : `\x1b[${room + options.length + 2 + box.place.row - first};${left + box.place.column + 1}H\x1b[?25h`;
    shown = { rows, messages, sides, left, cursor };
    show();
  }

  function redraw() {
    if (queued) return;
    queued = true;
    setImmediate(() => { queued = false; if (!closed) draw(); });
  }
  /** The messages changed. */
  function refresh() {
    stale = true;
    redraw();
  }

  function scroll(rows) {
    selection = undefined;
    if (settings.isOpen()) return settings.move(-rows);
    state.scroll += rows;
    redraw();
  }

  /** An image is saved in the gateway before its mark is written, and the keys wait, so that Enter cannot get ahead of it. */
  function paste(text) {
    if (settings.isOpen()) return settings.paste(text);
    if (small) return typeSmall(text);
    navigation.close();
    state.notice = "";
    const asking = navigation.asking();
    if (asking) return keys.write(asking.heading ? text : withoutSpaces(text));
    busy++;
    attaching = attaching.then(() => attachImages(text, attach)).catch((error) => {
      state.notice = error.message;
      return text;
    }).then((result) => {
      busy--;
      if (result) keys.write(result);
      redraw();
    });
  }

  /** Takes the wheel, the page keys, the line breaks and the pastes, and leaves the rest to the editor. */
  function onData(chunk) {
    if (busy) return void (attaching = attaching.then(() => onData(chunk)));
    state.focus.typed = Date.now();
    pending += decoder.write(chunk);
    const half = pending.match(/\x1b\[[<\d;]*$/)?.[0] ?? ""; // a sequence that has not arrived whole
    const text = pending.slice(0, pending.length - half.length).replace(/\x1b\[<(\d+);(\d+);(\d+)([Mm])|\x1b\[([56])~|\x1b\[(20[01])~|\x1b\[([IO])|\x1b\[27;\d+;13~|\x1b\[13;[2-8]u|\x1b\r|\r\n|[\r\n\t\x16]/g, (all, button, x, y, kind, page, edge, focus) => {
      if (focus) {
        state.focus = { ...state.focus, known: true, on: focus === "I" };
        redraw();
        return "";
      }
      if (edge) {
        pasting = edge === "200";
        return pasting ? PASTE : PASTED;
      }
      if (all === "\x16") return pasting ? "" : PASTE + PASTED; // Ctrl+V
      if (all === "\t") return pasting ? "  " : all;
      else if (all === "\r") return pasting ? NEWLINE : all;
      else if (!button && !page) return NEWLINE; // Shift+Enter, Alt+Enter or Ctrl+J
      if (page) scroll((page === "5" ? 1 : -1) * Math.floor((stdout.rows || 24) / 2));
      else if (button === "64" || button === "65") scroll(button === "64" ? WHEEL_ROWS : -WHEEL_ROWS);
      else if (button) mouse(Number(button), Number(x), Number(y), kind === "m");
      return "";
    });
    pending = half;
    if (text) selection = undefined; // typing gives up the selection
    for (const part of text.split(/([\uE001\uE002\x00-\x1a\x7f]|\x1b\[[\d;]*[A-Za-z~]|\x1bO[A-D]|^\x1b$)/)) {
      followSmall();
      if (part === PASTE) pasted = "";
      else if (part === PASTED) {
        paste(pasted ?? "");
        pasted = undefined;
      } else if (pasted !== undefined) pasted += part;
      else if (part && part !== "\x03" && settings.isOpen()) settings.press(KEYS[part.replace("O", "[")] ?? part, part); // Ctrl+C closes the screen
      else if (part && small && part !== "\x03") typeSmall(part);
      else if (part === " " && navigation.asking() && !navigation.asking().heading) continue;
      else if (part && !navigation.press(KEYS[part.replace("O", "[")] ?? part)) keys.write(part);
    }
  }
  const onResize = () => { selection = undefined; drawn = []; stdout.write("\x1b[2J"); redraw(); };
  const leave = () => stdout.write(LEAVE);

  if (state.draft) editor.write(state.draft);
  stdout.write(ENTER);
  try { draw(); } catch (error) { leave(); editor.close(); throw error; }

  editor.on("line", (line) => navigation.submit(navigation.asking()?.heading ? line.replaceAll(NEWLINE, "") : line.replaceAll(NEWLINE, "\n").trim())); // a password is as it was written
  editor.on("history", (history) => {
    if (navigation.asking()) history.shift(); // a secret
    state.history = [...history];
  });
  editor.on("close", app.quit); // Ctrl+C and Ctrl+D
  editor.on("SIGTSTP", () => {});
  keys.on("keypress", redraw);
  stdin.setRawMode(true);
  stdin.on("data", onData);
  stdin.resume();
  stdout.on("resize", onResize);
  process.on("exit", leave);
  console.error = (...parts) => { state.notice = parts.join(" "); redraw(); };
  app.onNotify = (one) => stdout.write(alertOf(one));
  app.onChange = () => {
    navigation.forget();
    refresh();
  };
  const timer = setInterval(() => { if (since || moves || app.work(state.channel) || Boolean(app.looking()) !== (isFocused() && state.channel !== null)) draw(); }, 100);

  return () => {
    if (closed) return;
    closed = true;
    state.draft = navigation.asking() ? "" : editor.line;
    clearInterval(timer);
    editor.off("close", app.quit);
    editor.close();
    stdin.off("data", onData);
    stdout.off("resize", onResize);
    process.off("exit", leave);
    console.error = logError;
    leave();
  };
}
