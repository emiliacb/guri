/** The full-screen terminal UI. openUi() loads it again when it changes, and `state` survives. */
import { execFile } from "node:child_process";
import { createInterface } from "node:readline";
import { PassThrough, Writable } from "node:stream";
import { StringDecoder } from "node:string_decoder";
import { MODES, canPin, createApp, createNavigation, createPreviews, machineLines, pagesOf, pagesPath, threadOf, widthsOf, withChats, withoutSpaces } from "guri/ui";
import { alertOf } from "./alert.js";
import { areasAt, centerRows, linkRows, markLinks, roomOf } from "./center.js";
import { createDrag } from "./drag.js";
import { accountRows, drawerRows, inputRows, pieceRows, questionRows } from "./drawer.js";
import { headerRow } from "./header.js";
import { hintsRow } from "./hints.js";
import { hitsOf, rowOf, textOf } from "./hits.js";
import { attachImages, makeSticker } from "./images.js";
import { NEWLINE, lineOf, lineRow, moveIn, typeIn } from "./line.js";
import { chat, login } from "./login.js";
import { paint, wrap } from "./markdown.js";
import { labelOf, loading, messageRows, pinnedRows, quoteRow, chatsRows } from "./message.js";
import { createMouse } from "./mouse.js";
import { nameOf } from "./pressed.js";
import { recentRows } from "./recent.js";
import { createSelection } from "./selection.js";
import { createSettings } from "./settings.js";
import { sidebarRows } from "./sidebar.js";
import { clean, fit, safe, short } from "./text.js";

const WHEEL_ROWS = 3;
const ENTER = "\x1b[?1049h\x1b[?7l\x1b[?1002h\x1b[?1006h\x1b[?2004h\x1b[?1004h\x1b[2J"; // own screen, no automatic wrap, mouse wheel and drags, marked pastes, and when it gets or loses the focus
const LEAVE = "\x1b[?1004l\x1b[?2004l\x1b[?1006l\x1b[?1002l\x1b[?7h\x1b[?25h\x1b[?1049l";
const PASTE = "\uE001"; // where a paste starts and ends in what the editor is about to get
const PASTED = "\uE002";
const IDLE_MS = 60_000; // without a key
const STEP = 2; // columns that a key moves the edge of a sidebar
const COLUMNS = { left: { least: 16, first: 24, most: 48 }, right: { least: 22, first: 30, most: 60 }, center: 50 }; // of the sidebars, and what they leave to the conversation
const PLACE_FIELD = 36; // columns
const PINNED = 4; // rows that the last question can have over the conversation
const WIDE = { left: 90, right: 120 }; // columns from which each sidebar is always there, and not only while it has the keys

const notice = (text) => paint(31, clean(text).replace(/\n/g, " "));

// ─── The mouse and the clipboard ────────────────────────────────────────────────────────────────────

/** @returns {Promise<void>} */
const copy = (text) => new Promise((done, fail) => {
  const child = execFile("pbcopy", { env: { ...process.env, LC_ALL: "en_US.UTF-8" } }, (error) => error ? fail(error) : done());
  child.stdin?.on("error", () => {}); // the callback already tells
  child.stdin?.end(text);
});

// ─── The screen ─────────────────────────────────────────────────────────────────────────────────────

/**
 * @param {object} host what openUi() gives: where the gateway is, in url and unix, and image, goOut, openTerminal, state, saved and save
 * @returns {Promise<() => void>} closes the screen
 */
export async function open({ url, unix, image, goOut, openTerminal, state, saved, save }) {
  const ready = (app) => Object.assign(app, { goOut: (path, input, on) => goOut(app.call, path, input, on) });
  if (!state.app) {
    const terminal = openTerminal();
    const app = ready(createApp({ url, unix }, { state: {}, quit: () => process.exit(0) }));
    await login(terminal, app, { url, unix });
    if (!process.stdin.isTTY || !process.stdout.isTTY) return chat(app, terminal.ask);
    terminal.close();
    state.app = app;
  } else if (state.createApp !== createApp) state.app = ready(await state.app.replace(createApp)); // ui.js changed
  state.createApp = createApp;
  return openScreen(state.app, async (path) => (await state.app.call("POST /images", { data: image(path) })).text, { saved, save });
}

function openScreen(app, attach, { saved, save }) {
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
  let shown = { rows: [], hits: [], messages: [], texts: [], sides: [], left: 0, cursor: "" }; // the last screen, without the selection. The rows start after `left` columns, and the sidebars go over them
  const selection = createSelection(() => settings.isOpen() ? "settings" : `${state.channel} ${center.shown()?.path}`);
  const asked = { ...saved.widths };
  const places = { left: {}, right: {}, center: {} }; // where the list of each sidebar is, and what is in the center
  let cards = []; // the subchannels on the screen, as messages
  let thread;
  let stale = true;
  let closed = false;
  let since = 0;
  let moves = false; // whether a line of the machines changes with the time
  let queued = false;
  let attaching = Promise.resolve(); // the images that are on their way to the gateway, and the keys that came after them
  let busy = 0;
  let failed = 0; // images
  let small; // the small field that is open, as navigation.small() says it
  let turn;
  let line = lineOf(); // what is written in it
  const navigation = createNavigation({
    app,
    adds: () => [
      { title: "Image from the clipboard", run: () => paste("") },
      ...(editor.line ? [] : [{ title: "Sticker", run: () => keys.write(":") }]), // only what is alone in the field names a sticker
    ],
    field: {
      text: () => editor.line.replaceAll(NEWLINE, "\n"),
      before: () => editor.line.slice(0, editor.cursor).replaceAll(NEWLINE, "\n"),
      replace: (typed, word) => keys.write("\x7f".repeat(typed.length) + word), // backspaces over what was typed
      set: (text) => keys.write(`\x05\x15${text.replaceAll("\n", NEWLINE)}`), // to the end, and everything before out
    },
    cards: () => cards,
    modes: MODES.filter(({ name }) => name !== "live"),
    showsHalf: false,
    copier: copy,
    redraw: refresh,
    whole: true,
    keys: "terminal",
    hide: () => toggle(focusedSide() ?? "left"),
    widen(where, step) {
      widenTo(where, widthOf(where).now + step * STEP);
      save({ widths: asked });
    },
    openSettings: (section) => settings.open(section),
  });
  const drag = createDrag({ navigation, redraw });
  const previews = createPreviews(app, {
    onChange() {
      stale = true;
      redraw();
    },
  });
  /** What an address of a page is called, once it is known. */
  function titleOf(address) {
    previews.ask(address);
    return titleNow(address);
  }
  function titleNow(address) {
    const card = previews.known(address);
    return card && !card.isPicture ? clean(card.title) : undefined;
  }
  const settings = createSettings({ app, redraw, fit, shortcuts: navigation.shortcuts, copy: (text) => navigation.copy(text, copy) });

  state.scroll ??= 0; // rows below the visible part
  state.hidden ??= {}; // the sidebars that the person hid, although there is room
  state.focus ??= { on: true, typed: Date.now() }; // `on` is what the terminal said last, and `known` that it says it

  /** Whether the person has the conversation of this terminal in front, and not its settings. One that does not say it has them while they write. */
  const isFocused = () => !settings.isOpen() && (state.focus.known ? state.focus.on : Date.now() - state.focus.typed < IDLE_MS);

  /** Writes the rows that changed, with the selection over them. */
  function show() {
    if (selection.leaves(shown)) redraw(); // the line below says how to copy it
    const parts = selection.partsIn(shown);
    const { sides, left } = shown;
    const over = (i) => sides.map(({ column, rows: side }) => i < side.length ? `\x1b[0m\x1b[${column}G${side[i]}` : "").join("");
    const rows = shown.rows.map((row, i) => (left ? `\x1b[${left + 1}G` : "") + row + over(i));
    for (const { row, start, text } of parts) if (text) rows[row] += `\x1b[${row + 1};${left + start + 1}H${paint(7, text)}`;
    const changes = rows.map((row, i) => row === drawn[i] ? "" : `\x1b[${i + 1};1H\x1b[0m\x1b[2K${row}\x1b[0m`).join("");

    drawn = rows;
    stdout.write(`\x1b[?2026h\x1b[?25l${changes}${shown.cursor}\x1b[?2026l`);
  }

  /** As wide as it is asked for, if it can be. False if it already was. */
  function widenTo(where, wanted) {
    const { least, now, most } = widthOf(where);
    const width = Math.max(least, Math.min(wanted, most));
    if (width === now) return false;
    asked[where] = width;
    return true;
  }

  const { mouse, wheel } = createMouse({
    selection, drag, navigation, redraw, widenTo, save, asked, scroll,
    screen: () => shown, width: () => stdout.columns || 80, inSettings: () => settings.isOpen(), small: () => small,
  });

  function followSmall() {
    if (small === navigation.small() && turn === small?.turn) return;
    const isWritten = small === navigation.small(); // from there, while it is open: what is left is not selected
    small = navigation.small();
    turn = small?.turn;
    line = isWritten ? { text: small.start, at: small.start.length } : lineOf(small?.start);
  }

  /** What is typed while a small field is open. */
  function typeSmall(part) {
    const key = nameOf(part);
    if (key === "up" || key === "down") navigation.type(line.text, key === "up" ? -1 : 1);
    else if ((part === "\x7f" || part === "\b") && !line.text && small.pieces?.length) navigation.drop();
    else if (key === "enter") navigation.finish(line.text);
    else if (key === "tab") navigation.complete();
    else if (key === "escape") navigation.leave();
    else if (key.includes("+") && navigation.shortcuts.read(key)) navigation.press(key);
    else {
      line = typeIn(line, part);
      navigation.type(line.text);
    }
    redraw();
  }

  /** The wheel on what there is to choose. Without anything chosen, an arrow would be for the text. */
  function moveChosen(chosen, step) {
    if (small) navigation.type(line.text, step);
    else if (chosen >= 0) navigation.press(step < 0 ? "up" : "down");
  }

  const { center, editing } = navigation;
  const writesPage = () => center.shown()?.kind === "pages" && !center.covers() && Boolean(editing.now());
  const hasInput = () => center.hasInput() || Boolean(navigation.asking());
  const fits = (where) => (stdout.columns || 80) >= WIDE[where];
  /** Whether a side is always there, next to the conversation. */
  const isBeside = (where) => fits(where) && !state.hidden[where];
  /** One that is over the conversation leaves nothing to it. */
  const widthOf = (where) => widthsOf(COLUMNS, asked, isBeside(where) ? stdout.columns || 80 : Infinity, { left: isBeside("left"), right: isBeside("right") })[where];
  const taken = (where) => isBeside(where) ? widthOf(where).now : 0;
  const focusedSide = () => ["left", "right"].find((where) => navigation.sidebar(where).focused);

  /** Shows or hides a side. Without room it is only seen while it has the keys. */
  function toggle(where) {
    if (fits(where)) state.hidden[where] = !state.hidden[where];
    if (state.hidden[where] || focusedSide() === where) navigation.close();
    else if (!fits(where)) navigation.enter(where);
    redraw();
  }

  /** What sidebarRows() needs of this screen. */
  function sideWays(where, { rows, path }) {
    return {
      small: line, colorOf: app.colorOf, place: places[where], dragged: drag.in(where),
      tab: (view) => { navigation.choose(where, view); if (isBeside(where)) navigation.close(); },
      seek: navigation.seek,
      grow: () => { navigation.grow(); redraw(); },
      home: navigation.home,
      does: (row, index) => ({
        open: () => navigation.click(where, row.id),
        menu: () => navigation.menu(where, row.id),
        unfold: () => navigation.unfold(where, row.id),
        stop: () => navigation.edit("DELETE /channels/:channel/turn", { channel: row.id }),
        ...(!path && !row.does && !row.back && !row.bottom && !row.apart && { drag: { where, id: row.id, index, last: rows.length - 1, pins: canPin(row) && !row.pinned } }),
      }),
    };
  }

  /** What a click on the name of a key does. */
  function press(key) {
    const typed = { enter: "\r", escape: "\x1b" }[key];
    if (small && typed) typeSmall(typed);
    else if (!navigation.press(key) && typed) keys.write(typed);
  }

  /** An arrow while a message is written again goes to another of its rows, and not to what was sent before. */
  function type(key, part) {
    if (!editing.now() || (key !== "up" && key !== "down")) return keys.write(part);
    const width = (stdout.columns || 80) - taken("left") - taken("right");
    editor.cursor = moveIn({ text: editor.line.replaceAll(NEWLINE, "\n"), at: editor.cursor }, key === "up" ? -1 : 1, writesPage() ? roomOf(width) : width - Bun.stringWidth(labelOf(app.placeName(state.channel)))).at;
    redraw();
  }

  function draw() {
    app.look(isFocused() && !center.covers());
    if (selection.isDragged()) return show();
    followSmall();
    const columns = stdout.columns || 80;
    if (settings.isOpen()) {
      const rows = settings.rows(columns, stdout.rows || 24, navigation.done());
      shown = { rows: rows.map(textOf), hits: hitsOf(rows), messages: [], texts: [], sides: [], left: 0, cursor: "" };
      return show();
    }
    const left = taken("left");
    const width = columns - left - taken("right");
    const height = stdout.rows || 24;
    const work = app.work(state.channel);
    since = work ? since || Date.now() : 0;

    const asking = navigation.asking();
    const written = asking ? "•".repeat(editor.line.length) : clean(editor.line).replaceAll(NEWLINE, "\n");
    center.seen(); // it goes to the heading of the link that was followed
    const view = center.shown();
    const field = small?.place && lineRow(line, Math.min(PLACE_FIELD, width - 2), small.hint);
    const pieces = pieceRows(small?.pieces ?? [], width, (at) => { navigation.drop(at); redraw(); });
    const label = field ? `${small.missing ? paint("4;31", field) : field}  ` : labelOf(asking ? "token" : app.titleOf(state.channel ?? state.to));
    const of = `${view?.path} ${state.channel}`;
    if (places.center.of !== of) places.center = { of, tree: places.center.tree }; // each one opens at its start
    const writing = !asking && writesPage() && { text: written, at: editor.cursor, save: () => editing.save(editor.line.replaceAll(NEWLINE, "\n")), cancel: () => editing.cancel() };
    const box = (!hasInput() || writing) && !small?.place ? { rows: [], place: { row: 0, column: 0 } } : inputRows(label, written, editor.cursor, width);
    const quoting = asking || view ? undefined : navigation.quoting.now();
    const quoted = quoting && !navigation.editing.now() ? [rowOf(quoteRow(quoting, width - 2), { text: paint(90, " ✕"), run: () => { navigation.quoting.leave(); redraw(); } })] : [];
    const size = Math.min(box.rows.length, Math.max(1, Math.floor(height / 2)));
    const first = Math.max(0, Math.min(box.place.row, box.rows.length - size));
    const { items, chosen } = navigation.drawer();
    const marked = selection.text();
    const asks = navigation.question.shown();
    const free = Math.max(0, height - size - 3 - quoted.length - pieces.length);
    const options = asking ? accountRows(asking, width, navigation.press).slice(0, free) : items.length ? drawerRows(items, chosen, free, width, { pick: navigation.pick, move: (step) => moveChosen(chosen, step) }) : asks && !view ? questionRows(asks, width, Math.floor(height / 2), (index) => { navigation.question.pick(index); redraw(); }) : [];
    options.push(...quoted, ...pieces);
    const room = Math.max(0, height - size - 2 - options.length);

    const chosenId = view ? undefined : center.chosen();
    const following = `${chosenId} ${center.found()}`;
    if (stale || thread.width !== width || thread.busy !== Boolean(work) || thread.chosenId !== chosenId) {
      const rows = [];
      const asked = []; // where the messages of people are
      const opened = []; // where the ones of the subchannels are
      const written = []; // where the ones with a text are
      const codes = []; // and their codes
      const shown = []; // where the ones with a preview are
      let split = 0; // where the reply on its way goes
      for (const item of withChats(threadOf(app.messages(state.channel), Boolean(work)))) {
        const { type, message, again } = item;
        if (type === "reply") split = rows.length;
        else if (type === "cleared") rows.push("", paint(90, "~".repeat(width)));
        else if (type === "chats") {
          rows.push(...chatsRows(item, width, app.colorOf, navigation.picked()));
          item.chats.forEach(({ id, content: { child } }, i, { length }) => opened.push({ id, channel: child.id, start: rows.length - length + i, end: rows.length - length + i + 1 }));
        } else {
          const { id, person, content: { child, quote } } = message;
          const start = rows.length + 1;
          const isChosen = id === navigation.picked() || `message ${id}` === chosenId;
          const addresses = new Set(); // of its previews, which are asked for when it is near the screen
          const { text, links } = pagesPath(app) && !message.content.sticker ? markLinks(message.content.text ?? "") : {};
          const marked = links?.size ? { ...message, content: { ...message.content, text } } : message;
          const linked = (own) => links?.size ? linkRows(own, links, { pages: pagesOf(app), run: (link) => { center.follow(link.slice("link ".length)); redraw(); } }) : own;
          if (person && !child) asked.push({ start, rows: linked(messageRows({ ...marked, thread: undefined, content: { ...marked.content, quote: undefined } }, width).slice(1)) }); // always with the name
          const chosenCode = chosenId?.startsWith(`code ${id} `) ? Number(chosenId.split(" ")[2]) : undefined;
          const own = messageRows(marked, width, again && !isChosen, isChosen, (address) => { addresses.add(address); return titleNow(address); }, chosenCode);
          if (!child) codes.push(...(own.codes ?? []).map((code, i) => ({ id: `code ${id} ${i}`, start: rows.length + code.start, end: rows.length + code.end })));
          rows.push(...linked(own));
          if (addresses.size) shown.push({ addresses, start, end: rows.length });
          if (child) opened.push({ id, channel: child.id, start, end: rows.length });
          if (message.content.text && !child) written.push({ id: `message ${id}`, author: message.author, named: Bun.stripANSI(textOf(rows[start])).indexOf(`@${message.author}`), quote, start: start + (quote ? 1 : 0), end: rows.length, thread: message.thread?.id, edited: Boolean(message.edited), text: safe(message.content.text) });
        }
      }
      thread = { rows, asked, opened, written, codes, shown, split, busy: Boolean(work), width, chosenId, followed: thread?.followed, ...(thread?.width === width && { total: thread.total, read: thread.read }) };
      stale = false;
    }
    const reply = work && { author: work.bot ?? "guri", color: work.color, content: { system: work.type === "command", loading: loading(work, Date.now() - since) } };
    const quiet = work ? [] : machineLines(app.machines(state.channel));
    moves = quiet.some((line) => line.moves);
    const stop = () => navigation.edit("DELETE /channels/:channel/turn", { channel: state.channel });
    const extra = (reply ? messageRows(reply, width) : quiet.flatMap(({ text }) => ["", ...wrap(clean(text), width).map((row) => paint(90, row))])).map((text) => rowOf({ text, run: stop }));
    const all = [...thread.rows.slice(0, thread.split), ...extra, ...thread.rows.slice(thread.split)];
    const asked = thread.asked.map((one) => one.start > thread.split ? { ...one, start: one.start + extra.length } : one);
    const fromEnd = ({ start }) => all.length - start - (start > thread.split ? extra.length : 0);
    const read = thread.written.find(({ id }) => id === thread.read?.id);
    if (state.scroll && thread.total !== undefined) state.scroll += read ? fromEnd(read) - thread.read.fromEnd : all.length - thread.total; // what is being read stays still, also when something above it changes
    thread.total = all.length;
    const followed = following !== thread.followed && [...thread.written, ...thread.codes].find(({ id }) => id === chosenId);
    if (followed) { // so all of it is seen, under what the top can have over it
      const by = all.length - (followed.start > thread.split ? extra.length : 0);
      state.scroll = Math.max(Math.min(state.scroll, by - followed.end), by - room - followed.start + 1 + PINNED);
    }
    thread.followed = following;
    state.scroll = Math.max(0, Math.min(state.scroll, all.length - room));
    const end = all.length - state.scroll;
    const top = Math.max(0, end - room);
    for (const { addresses, start, end: last } of thread.shown) if (start < end + room && last > top - room) addresses.forEach(previews.ask);
    const pinned = pinnedRows(asked, top, room, width);
    const starts = thread.written.map((one) => ({ id: one.id, fromEnd: fromEnd(one) })).filter((one) => one.fromEnd > state.scroll);
    thread.read = starts.find((one) => all.length - one.fromEnd >= top + pinned.length) ?? starts.at(-1); // or the one that is longer than the screen
    const onScreen = thread.opened.map((one) => {
      const by = (one.start > thread.split ? extra.length : 0) - top;
      return { ...one, start: one.start + by, end: one.end + by };
    });
    cards = onScreen.filter(({ start }) => start >= pinned.length && start < room);
    const does = { chosen: center.chosen(), run: (id, key) => { center.run(id, key); redraw(); } };
    const visible = view ? centerRows(view, width, room, {
      ...does, choose: (id) => { center.choose(id); redraw(); }, redraw, leave: () => { center.leave(); redraw(); }, small: line, colorOf: app.colorOf, place: places.center, titleOf, extra, writing, dragged: drag.in("center"),
    }) : state.channel === null ? recentRows(navigation.recent(), width, room, { picked: navigation.picked(), colorOf: app.colorOf, open: navigation.open }) : [...pinned, ...all.slice(top + pinned.length, end)];
    const lists = ["left", "right"].map((where) => ({ where, breadth: Math.min(widthOf(where).now, columns), list: navigation.sidebar(where, isBeside(where)) }));
    const focused = lists.some(({ list }) => list.focused);
    const news = navigation.news();
    const status = [
      ...(state.scroll && !view ? [{ text: paint(2, "↓ more below"), run: () => { state.scroll = 0; } }, "  "] : []),
      ...(navigation.done() ? [paint(32, clean(navigation.done())), "  "] : []),
    ];
    if (!view) status.push({ text: paint(90, "+"), run: () => navigation.menu(undefined, state.channel ?? state.to, "add") }, "  ");
    const host = app.host(state.channel ?? state.to);
    if (host && !view) status.push({ text: paint(90, `${short(clean(host.title), 24)} ▾`), run: () => navigation.menu(undefined, state.channel ?? state.to, "host") }, "  ");
    status.push(state.notice ? notice(state.notice) : hintsRow(marked ? { part: "Selected", ways: [{ text: "Ctrl+C copies it", run: () => navigation.copy(marked, copy) }] } : navigation.hints(), width - Bun.stringWidth(status.map(textOf).join("")), press));
    const covered = 1 + room - visible.length + pinned.length;
    const texts = (view ? [] : thread.written).map((one) => {
      const by = 1 + room - visible.length - top + (one.start > thread.split ? extra.length : 0);
      return { ...one, start: one.start + by, end: one.end + by };
    });
    const messages = texts.filter((one) => one.start >= covered && one.end <= room + 1);
    const across = { from: left, to: left + width };
    const profile = (name) => () => { navigation.close(); center.openProfile(name); redraw(); };
    /** The name of who wrote, on its row of the screen, opens their profile. */
    const naming = (name, at, y) => at >= 0 && y >= covered && y <= room ? [{ top: y, bottom: y + 1, from: left + at, to: left + at + Bun.stringWidth(`@${name}`), run: profile(name) }] : [];
    const presses = texts.filter((one) => one.end > covered && one.start <= room).flatMap(({ id, author, named, start, end: last, edited, quote, thread: answers }) => [
      ...(quote?.channel && start > covered ? [{ top: start - 1, bottom: start, ...across, run: () => navigation.find(quote) }] : []),
      { top: Math.max(start, covered), bottom: Math.min(last, room + 1), ...across, run: () => { navigation.close(); center.choose(id); } },
      ...[answers && (() => center.run(id, "t")), edited && (() => center.run(id, "h"))].filter(Boolean).map((run, i) => ({ top: last - 1 - i, bottom: last - i, ...across, run })).filter(({ bottom }) => bottom > covered && bottom <= room + 1),
      ...naming(author, named, start - (quote ? 1 : 0)),
    ]);
    for (const { id, start, end: last } of view ? [] : thread.codes) { // after the ones of the messages, so they win
      const by = 1 + room - visible.length - top + (start > thread.split ? extra.length : 0);
      if (last + by > covered && start + by <= room) presses.push({ top: Math.max(start + by, covered), bottom: Math.min(last + by, room + 1), ...across, run: () => { navigation.close(); center.choose(id); } });
    }
    if (reply && !view) presses.push(...naming(reply.author, Bun.stripANSI(extra[1]?.text ?? "").indexOf(`@${reply.author}`), 1 + room - visible.length + thread.split + 1 - top));
    const header = headerRow(app.places(), state.channel, width, {
      sides: ["left", "right"].map((where) => ({ where, news: news[where] && !isBeside(where) })),
      view: center.covers() ? view : undefined, filters: does, views: app.views(), go: navigation.open, seek: () => navigation.seek(), search: () => navigation.seek(""), menu: () => navigation.menu(undefined, state.channel), toggle,
    });
    const body = [header, ...Array(room - visible.length).fill(""), ...visible, rowOf(...status), ...options, ...box.rows.slice(first, first + size).map((row, i) => i || first || asking || small ? row : rowOf({ text: label, run: () => navigation.seek() }, row.slice(label.length), written ? "" : paint(90, short(navigation.placeholder(), Math.max(1, width - Bun.stringWidth(row) - 1)))))];
    const rows = body.map(textOf);
    const above = 1 + room - visible.length;
    const opens = (view ? [] : onScreen).map(({ channel, start, end: last }) => ({ top: above + Math.max(start, pinned.length), bottom: above + Math.min(last, visible.length), from: left, to: left + width, run: () => navigation.open(channel) }));
    const hits = [...opens, ...presses, ...hitsOf(body, 0, left)];

    const sides = lists.filter(({ where, list }) => isBeside(where) || list.focused || list.asks).map(({ where, breadth, list }) => {
      const column = where === "left" ? 1 : columns - breadth + 1;
      const tall = rows.length - (isBeside(where) || !options.length ? 0 : options.length + size + 1); // it does not cover its own options
      const side = sidebarRows(list, where, tall, breadth, sideWays(where, list));
      hits.push({ top: 0, bottom: tall, from: column - 1, to: column - 1 + breadth, wheel: (step) => { places[where].top += step * WHEEL_ROWS; } }, ...hitsOf(side, 0, column - 1));
      return { column, width: breadth, rows: side.map(textOf) };
    });
    if (view) hits.unshift(...[{ from: 0, to: width, wheel: (step) => { places.center.top += step; } }, ...areasAt(view, width, places.center)].map((one) => ({ ...one, top: 1, bottom: 1 + room, from: left + one.from, to: left + one.to, ...(one.wheel && { wheel: (step) => one.wheel(step * WHEEL_ROWS) }) })));
    const cursor = focused || small || writing || (center.hasKeys() && !navigation.asking()) ? "" : `\x1b[${room + options.length + 3 + box.place.row - first};${left + box.place.column + 1}H\x1b[?25h`;
    shown = { rows, hits, messages, texts, sides, left, cursor };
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
    selection.clear();
    if (settings.isOpen()) return settings.move(-rows);
    if (center.shown()) places.center.top -= rows;
    else state.scroll += rows;
    redraw();
  }

  /** An image is saved in the gateway before its mark is written, and the keys wait, so that Enter cannot get ahead of it. */
  function paste(text) {
    if (settings.isOpen()) return settings.paste(text);
    if (small) return typeSmall(text);
    navigation.close();
    state.notice = "";
    const asking = navigation.asking();
    if (!hasInput()) return;
    if (asking) return keys.write(asking.heading ? text : withoutSpaces(text));
    busy++;
    attaching = attaching.then(async () => {
      const made = await makeSticker(text, editor.line, (given) => app.call("POST /stickers", given));
      return made ? `\x05\x15${made}` : attachImages(text, attach);
    }).catch((error) => {
      failed++;
      state.notice = error.message;
      return text;
    }).then((result) => {
      busy--;
      if (result) keys.write(result);
      redraw();
    });
  }

  /** Takes the wheel, the page keys, the line breaks and the pastes, and leaves the rest to the editor. */
  function onData(chunk, sends = true) {
    const before = failed;
    if (busy) return void (attaching = attaching.then(() => onData(chunk, sends && failed === before))); // without its image a message is not sent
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
      else if (button === "64" || button === "65") wheel(button === "64" ? -1 : 1, Number(x), Number(y));
      else if (button) mouse(Number(button), Number(x), Number(y), kind === "m");
      return "";
    });
    pending = half;
    const marked = selection.text();
    if (text) selection.clear(); // typing gives up the selection, and once it is copied Ctrl+C is again what stops or leaves
    if (text === "\x03" && marked) {
      navigation.copy(marked, copy);
      return redraw();
    }
    for (const part of text.split(/([\uE001\uE002\x00-\x1a\x7f]|\x1b?\x1b\[[\d;]*[A-Za-z~]|\x1bO[A-D]|^\x1b[^\x1b[O]?$)/)) {
      followSmall();
      if (part === PASTE) pasted = "";
      else if (part === PASTED) {
        paste(pasted ?? "");
        pasted = undefined;
      } else if (pasted !== undefined) pasted += part;
      else if (part === "\r" && !sends) continue;
      else if (part && part !== "\x03" && settings.isOpen() && !(navigation.shortcuts.read(nameOf(part)) === "ctrl+k" && settings.close())) settings.press(nameOf(part), part); // Ctrl+C closes the screen
      else if (part && small && part !== "\x03") typeSmall(part);
      else if (part === " " && navigation.asking() && !navigation.asking().heading) continue;
      else if (part) {
        for (const one of hasInput() || part < " " ? [part] : part) { // the first letter can open a field for the others
          followSmall();
          const key = nameOf(one);
          if (small) typeSmall(one);
          else if (!navigation.press(key)) type(key, one);
        }
      }
    }
  }
  const onResize = () => { selection.clear(); drawn = []; stdout.write("\x1b[2J"); redraw(); };
  const leave = () => stdout.write(LEAVE);

  if (state.draft) editor.write(state.draft);
  stdout.write(ENTER);
  try { draw(); } catch (error) { leave(); editor.close(); throw error; }

  editor.on("line", (line) => {
    const text = line.replaceAll(NEWLINE, navigation.asking()?.heading ? "" : "\n");
    navigation.submit(navigation.asking()?.heading || writesPage() ? text : text.trim()); // a password and a page are as they were written
  });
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
  app.onChange = refresh;
  const timer = setInterval(() => { if (since || moves || center.shown()?.kind === "board" || app.work(state.channel) || Boolean(app.looking()) !== (isFocused() && state.channel !== null && !center.covers())) draw(); }, 100);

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
