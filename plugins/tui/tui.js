/** The full-screen terminal UI. openUi() loads it again when it changes, and `state` survives. */
import { createInterface } from "node:readline";
import { PassThrough, Writable } from "node:stream";
import { StringDecoder } from "node:string_decoder";
import { MODES, colorsIn, createNavigation, createRetitle, besideText, linkText, shownName, stepped, widthsOf, withoutSpaces } from "guri/ui";
import { alertOf } from "./alert.js";
import { dataRows, moveField, scrollBeside } from "./beside.js";
import { areasAt, centerRows, followPage, panelRows, roomOf, toggleTitles } from "./center.js";
import { copy } from "./clipboard.js";
import { wear } from "./colors.js";
import { COLUMN, LEAST, columnRows, hasRoom } from "./column.js";
import { createDrag } from "./drag.js";
import { accountRows, drawerRows, inputRows, pieceRows, questionRows, tellingRows } from "./drawer.js";
import { headerRow } from "./header.js";
import { hintsRow } from "./hints.js";
import { hitsOf, rowOf, textOf } from "./hits.js";
import { attachImages, imagePath, makeSticker } from "./images.js";
import { NEWLINE, lineOf, lineRow, moveIn, typeIn } from "./line.js";
import { paint, wrap } from "./markdown.js";
import { choosersOf, loading, messageRows, pinnedRows, quoteRow, startRows, tokenLabel } from "./message.js";
import { createMouse } from "./mouse.js";
import { openWorkspaces } from "./open.js";
import { nameOf } from "./pressed.js";
import { pressesOf } from "./presses.js";
import { createSelection } from "./selection.js";
import { createSettings } from "./settings.js";
import { sidebarRows } from "./sidebar.js";
import { createSideWays } from "./side-ways.js";
import { clean, fit, safe, short } from "./text.js";
import { createDrawnThread, holdScroll, threadRows } from "./thread.js";
import { createTitles } from "./titles.js";
import { createUndo, hintsNow } from "./undo.js";
import { createRow } from "./workspaces.js";

const SIDES = ["left", "column", "right"];
const WHEEL_ROWS = 3;
const ENTER = "\x1b[?1049h\x1b[?7l\x1b[?1002h\x1b[?1006h\x1b[?2004h\x1b[?1004h\x1b[2J"; // own screen, no automatic wrap, mouse wheel and drags, marked pastes, and when it gets or loses the focus
const LEAVE = "\x1b[?1004l\x1b[?2004l\x1b[?1006l\x1b[?1002l\x1b[?7h\x1b[?25h\x1b[?1049l";
const PASTE = "\uE001"; // where a paste starts and ends in what the editor is about to get
const PASTED = "\uE002";
const IDLE_MS = 60_000; // without a key
const STEP = 2; // columns that a key moves the edge of a sidebar
const COLUMNS = { left: { least: 16, first: 24, most: 48 }, right: { least: 22, first: 30, most: 60 }, center: 50, column: { least: 16, first: COLUMN, most: 48 }, titles: 0, text: LEAST }; // of the sidebars and the column, and what they leave to the conversation
const PLACE_FIELD = 36; // columns
const UNDOES = "Ctrl+Z undoes it";
const HOME_ROWS = 3; // of the field while no conversation is open
const NOTICE_ROWS = 4; // of what failed
const FAILS = ["uncaughtException", "unhandledRejection"];
const WIDE = { left: 90, right: 120 }; // columns from which each sidebar is always there, and not only while it has the keys

// ─── The screen ─────────────────────────────────────────────────────────────────────────────────────

/** @param {object} host what openUi() gives */
export const open = (host) => openWorkspaces(host, openScreen);

function openScreen(app, attach, { saved, save, image, saveDownload, workspaces }) {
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
  let shown = { rows: [], hits: [], messages: [], texts: [], sides: [], left: 0, width: 0, before: 0, cursor: "" }; // the last screen, without the selection. The rows start after `left` columns, what is written after `before` more, and the sidebars go over them
  const selection = createSelection(() => settings.isOpen() ? "settings" : `${state.channel} ${center.shown()?.path}`, state.selected);
  const asked = { ...saved.widths };
  const places = { left: {}, right: {}, column: {}, center: {} }; // where the list of each sidebar is, and what is in the center and in its column
  let cards = []; // the channels that were opened that are on the screen
  const retitle = createRetitle();
  let thread;
  let stale = true;
  let closed = false;
  let moves = false; // whether a line of the machines changes with the time
  let queued = false;
  let attaching = Promise.resolve(); // the images that are on their way to the gateway, and the keys that came after them
  let busy = 0;
  let failed = 0; // images
  let small; // the small field that is open, as navigation.small() says it
  let turn;
  let line = lineOf(); // what is written in it
  const undo = createUndo(redraw, () => navigation.parts.places());
  const readPicture = (written) => image(imagePath(written));
  const navigation = createNavigation({
    titles: () => toggleTitles(places.center, { saved, save }, navigation.center.went()),
    app, sends: () => long.toEnd(),
    adds: () => ({ images: () => paste(""), stickers: editor.line ? undefined : () => keys.write(":") }), // only what is alone in the field names a sticker
    field: {
      text: () => closed ? "" : editor.line.replaceAll(NEWLINE, "\n"),
      before: () => editor.line.slice(0, editor.cursor).replaceAll(NEWLINE, "\n"),
      replace: (typed, word) => keys.write("\x7f".repeat(typed.length) + safe(word).replaceAll("\n", NEWLINE)), // backspaces over what was typed. A control character would be a key for the editor
      set: (text) => closed ? workspaces.giveBack(text) : keys.write(`\x05\x15${text.replaceAll("\n", NEWLINE)}`), // to the end, and everything before out
    },
    cards: () => cards,
    modes: MODES.filter(({ name }) => name !== "live"),
    showsHalf: false,
    copier: copy,
    keeps: saveDownload,
    redraw: refresh,
    keys: "terminal",
    hide: () => focusedSide() === "column" ? navigation.turnColumn() : toggle(focusedSide() ?? "left"),
    widen(where, step) {
      widenTo(where, widthOf(where).now + step * STEP);
      save({ widths: asked });
    },
    openSettings: (section) => settings.open(section),
    mine: () => rail.mine(),
    above: { isThere: () => rail.isThere(), hasKeys: () => rail.hasKeys(), leave: () => rail.leave(), enter: () => rail.enter() },
    readPicture,
    told: undo.told,
    resize: (part, step) => drag.resize(part, places[focusedSide()].parts?.[part]?.count ?? 0, step),
  });
  const long = createDrawnThread({ app, navigation, redraw: refresh });
  const drag = createDrag({ navigation });
  const { previews, titleOf, titleNow } = createTitles(app, refresh);
  const settings = createSettings({ app, redraw, fit, readPicture, shortcuts: navigation.shortcuts, copy: (text) => navigation.copy(text, copy) });

  state.scroll ??= 0; // rows below the visible part
  state.hidden ??= {}; // the sidebars that the person hid, although there is room
  state.focus ??= { on: true, typed: Date.now() }; // `on` is what the terminal said last, and `known` that it says it

  /** Whether the person has the conversation of this terminal in front, and not its settings. One that does not say it has them while they write. */
  const isFocused = () => !settings.isOpen() && (state.focus.known ? state.focus.on : Date.now() - state.focus.typed < IDLE_MS);

  const rail = createRow({ ...workspaces, offer: (options) => navigation.offer(options) });
  let above = rail.isThere() ? 1 : 0; // the row of the workspaces, which is over all the rest
  const tall = () => (stdout.rows || 24) - above;
  /** There can be another one, or one less. */
  function refreshRow() {
    rail.refresh();
    if (above === Number(rail.isThere())) return redraw();
    above = 1 - above;
    onResize();
  }

  /** Writes the rows that changed, with the selection over them. */
  function show() {
    if (selection.leaves(shown)) redraw(); // the line below says how to copy it
    const parts = selection.partsIn(shown);
    const { sides, left } = shown;
    const over = (i) => sides.map(({ column, rows: side }) => i < side.length ? `\x1b[0m\x1b[${column}G${side[i]}` : "").join("");
    const rows = shown.rows.map((row, i) => (left ? `\x1b[${left + 1}G` : "") + row + over(i));
    for (const { row, start, text } of parts) if (text) rows[row] += `\x1b[${row + 1 + above};${left + start + 1}H${paint(7, text)}`;
    if (above) rows.unshift(rail.draw(stdout.columns || 80));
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

  const { mouse, wheel, cancel } = createMouse({
    selection, drag, navigation, redraw, widenTo, save, asked, scroll,
    screen: () => shown, width: () => stdout.columns || 80, before: (where) => where === "column" ? taken("left") : 0, inSettings: () => settings.isOpen(), small: () => small, leave: () => { if (small.title) navigation.finish(line.text); navigation.leave(); }, // a click outside keeps another name
  });

  function followSmall() {
    if (small === navigation.small() && turn === small?.turn) return;
    const next = navigation.small();
    line = small === next ? { text: next.start, at: next.start.length } : next?.long ? { ...lineOf(next.start), selected: false } : lineOf(next?.start); // written again while it is open: nothing is selected
    [small, turn] = [next, next?.turn];
  }

  /** The part of a written time that the arrows move: the one of the cursor, and at its end the day. */
  const partAt = (at) => at <= 4 ? "FullYear" : at <= 7 ? "Month" : at <= 10 || at >= 16 ? "Date" : at <= 13 ? "Hours" : "Minutes";

  /** What is typed while a small field is open. */
  function typeSmall(part) {
    const key = nameOf(part);
    if (small.long && (key === "up" || key === "down")) line = moveField(center, line, key === "up" ? -1 : 1);
    else if (small.time && (key === "up" || key === "down")) line = { text: stepped(line.text, partAt(line.at), key === "up" ? 1 : -1), at: line.at };
    else if (key === "up" || key === "down") navigation.type(line.text, key === "up" ? -1 : 1);
    else if ((part === "\x7f" || part === "\b") && !line.text && small.pieces?.length) navigation.drop();
    else if (key === "enter") navigation.finish(line.text);
    else if (key === "tab") navigation.complete();
    else if (key === "escape") navigation.leave();
    else if (key.includes("+") && navigation.shortcuts.read(key)) navigation.press(key);
    else {
      line = typeIn(line, part, small.long);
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
  const isBare = (where) => !navigation.parts.now()[where].length;
  /** Whether a side is always there, next to the conversation. One without any part leaves its place to it. */
  const isBeside = (where) => fits(where) && !state.hidden[where] && !isBare(where);
  /** One that is over the conversation leaves nothing to it. */
  const widthOf = (where) => where === "column" ? besideText(COLUMNS, asked, (stdout.columns || 80) - taken("left") - taken("right")).column : widthsOf(COLUMNS, asked, isBeside(where) ? stdout.columns || 80 : Infinity, { left: isBeside("left"), right: isBeside("right") })[where];
  const taken = (where) => isBeside(where) ? widthOf(where).now : 0;
  const focusedSide = () => SIDES.find((where) => navigation.sidebar(where).focused);
  /** Where what the wheel moves in the center is: the list of the column takes all of it when there is no room for both. */
  const placeOf = (view) => view.kind === "places" && !view.isBeside ? places.column : places.center;

  /** Shows or hides a side. Without room it is only seen while it has the keys. */
  function toggle(where) {
    if (isBare(where)) state.hidden[where] = false;
    else if (fits(where)) state.hidden[where] = !state.hidden[where];
    if (state.hidden[where] || focusedSide() === where) navigation.close();
    else if (!fits(where) || isBare(where)) navigation.enter(where);
    redraw();
  }

  const sideWays = createSideWays({ app, navigation, drag, places, settings, redraw, line: () => line });

  /** What a click on the name of a key does. */
  function press(key) {
    const typed = { enter: "\r", escape: "\x1b" }[key];
    if (small && typed) typeSmall(typed);
    else if (!navigation.press(key) && typed) keys.write(typed);
  }

  /** An arrow up or down goes to another row of what is written. From the first one and the last one it goes to what was sent before, but not while a message is written again. */
  function type(key, part) {
    const step = { up: -1, down: 1 }[key];
    if (!step) return keys.write(part);
    const { width } = shown;
    const text = editor.line.replaceAll(NEWLINE, "\n");
    let at = writesPage() ? moveIn({ text, at: editor.cursor }, step, roomOf(width)).at
      : inputRows(" ".repeat(shown.before), text, editor.cursor, width).near(step);
    if (at === undefined && !editing.now()) return keys.write(part);
    at ??= step < 0 ? 0 : text.length;
    editor.cursor = at;
    redraw();
  }

  /** When all of it fails, what was there stays, with why in its last row. */
  function draw() {
    app.part("the screen", drawAll, ({ message }) => {
      drawn = [];
      stdout.write(`\x1b[${stdout.rows || 24};1H\x1b[0m\x1b[2K${paint(31, short(clean(`Something broke in the screen: ${message}`), stdout.columns || 80))}`);
    });
  }

  function drawAll() {
    if (app.me().name) wear(colorsIn(app));
    if (writesPage()) followPage(center.shown(), editor, editing);
    app.look(isFocused() && !center.covers());
    if (selection.isDragged()) return show();
    followSmall();
    const columns = stdout.columns || 80;
    if (settings.isOpen()) {
      const rows = settings.rows(columns, tall(), navigation.done(), linkText(app, rail.name()));
      shown = { rows: rows.map(textOf), hits: hitsOf(rows), messages: [], texts: [], sides: [], left: 0, cursor: "" };
      return show();
    }
    const sidebar = taken("left");
    const all = columns - sidebar - taken("right");
    state.isNarrow = !hasRoom(all);
    center.seen(); // it goes to the heading of the link that was followed
    const view = center.shown();
    const column = navigation.column();
    const hasColumn = !state.isNarrow && Boolean(column ? column.isBeside : view?.filters?.open);
    const wide = !hasColumn ? 0 : column ? widthOf("column").now : COLUMN;
    const [left, width] = [sidebar + wide, all - wide];
    const height = tall();
    const work = app.work(state.channel);

    const asking = navigation.asking();
    const written = asking ? "•".repeat(editor.line.length) : clean(editor.line).replaceAll(NEWLINE, "\n");
    const computer = app.computer();
    const field = small?.place && !small.over && lineRow(line, Math.min(PLACE_FIELD, width - 2), small.hint);
    const pieces = pieceRows(small?.pieces ?? [], width, (at) => { navigation.drop(at); redraw(); });
    const choosers = asking || field ? [] : choosersOf(app.titleOf(state.channel ?? state.to), !view && computer?.host && navigation.computer(), width, navigation, (over, most, sign = "") => {
      if (small?.over !== over) return undefined;
      const before = /^([@#]|$)/.test(line.text) ? "" : sign; // one that is written takes its place
      const columns = Math.min(most - before.length, Bun.stringWidth(line.text || small.hint)) + 1; // the last one is of the cursor, where the space before the arrow is
      return paint(36, before) + paint(small.missing ? "4;31" : 39, lineRow(line, columns, small.hint));
    });
    const label = choosers.length ? textOf(rowOf(...choosers)) : asking ? tokenLabel() : `${field}  `;
    const of = `${view?.path} ${state.channel}`;
    if (places.center.of !== of) places.center = { of, tree: places.center.tree }; // each one opens at its start
    if (places.column.of !== column?.id) places.column = { of: column?.id };
    const writing = !asking && writesPage() && { text: written, at: editor.cursor, save: () => editing.save(editor.line.replaceAll(NEWLINE, "\n")), cancel: () => editing.cancel() };
    const box = (!hasInput() || writing) && !small?.place ? { rows: [], place: { row: 0, column: 0 } } : inputRows(label, written, editor.cursor, width, !view && !asking && state.channel === null ? HOME_ROWS : 1);
    const quoting = asking || view ? undefined : navigation.quoting.now();
    const quoted = quoting && !navigation.editing.now() ? [rowOf(quoteRow(quoting, width - 2), { text: paint(90, " ✕"), run: () => { navigation.quoting.leave(); redraw(); } })] : [];
    const size = Math.min(box.rows.length, Math.max(1, Math.floor(height / 2)));
    const first = Math.max(0, Math.min(box.place.row, box.rows.length - size));
    const { items, chosen, about } = navigation.drawer();
    const marked = selection.text();
    const [asks, telling] = view ? [] : [navigation.question.shown(), navigation.telling.shown()];
    const again = app.link ? [] : rail.retry(state.notice); // what did not answer is said next to its Retry
    const failure = state.notice && !app.link ? wrap(clean(state.notice).replace(/\n/g, " "), width - Bun.stringWidth(textOf(rowOf(...again)))).slice(0, NOTICE_ROWS).map((row) => paint(31, row)) : [];
    if (again.length) failure.push(rowOf(failure.pop(), ...again));
    const free = Math.max(0, height - size - 3 - failure.length - quoted.length - pieces.length);
    const options = asking ? accountRows(asking, width, navigation.press).slice(0, free) : items.length ? drawerRows(items, chosen, free, width, { about, pick: navigation.pick, move: (step) => moveChosen(chosen, step) }, Boolean(small?.over)) : asks ? questionRows(asks, width, Math.floor(height / 2), (index) => { navigation.question.pick(index); redraw(); }) : telling ? tellingRows(telling, width, (index) => { navigation.telling.pick(index); redraw(); }) : [];
    options.push(...failure, ...quoted, ...pieces);
    moves = computer?.moves;
    // why it did not start is read only here, so all of it is
    if (!view) options.push(...(computer?.lines.slice(0, computer.failed) ?? []).flatMap((text) => wrap(clean(text), width).map((row) => paint(31, row))));
    const over = dataRows(center, center.naming() ? height - size - 4 : Math.floor((height - size) / 2), { width, line, redraw, write: (text) => { line = { text, at: text.length }; } });
    const under = 1 + over.length; // the row where the conversation starts
    const room = Math.max(0, height - size - under - 1 - options.length);

    const chosenId = view ? undefined : center.chosen();
    const following = `${chosenId} ${center.found()}`;
    if (stale || thread.width !== width || thread.busy !== Boolean(work) || thread.chosenId !== chosenId) {
      const { items: some, above, isCut, isReset } = long.of(Boolean(work));
      const said = threadRows(some, width, { app, picked: navigation.picked(), chosenId, titleOf: titleNow, follow: (link) => { center.follow(link); redraw(); }, press: navigation.pressOpened, turns: navigation.turnOpened });
      thread = { ...said, above, isCut, busy: Boolean(work), width, chosenId, followed: thread?.followed, ...(!isReset && thread?.width === width && { total: thread.total, read: thread.read, wasCut: thread.wasCut }) };
      stale = false;
    }
    const reply = work && { author: work.bot ?? "guri", called: shownName(app, work.bot ?? "guri"), color: work.color, content: { system: work.type === "command", loading: loading(work, app.now()) } };
    const stop = () => navigation.edit("DELETE /channels/:channel/turn", { channel: state.channel });
    const extra = thread.isCut ? [] : (reply ? messageRows(reply, width) : []).map((text) => rowOf({ text, run: stop }));
    const lines = [...thread.rows.slice(0, thread.split), ...extra, ...thread.rows.slice(thread.split)];
    const asked = thread.asked.map((one) => one.start > thread.split ? { ...one, start: one.start + extra.length } : one);
    const fromEnd = holdScroll(thread, { state, all: lines, under: extra.length, room, chosenId, following });
    const end = lines.length - state.scroll;
    const top = Math.max(0, end - room);
    for (const { addresses, start, end: last } of thread.shown) if (start < end + room && last > top - room) addresses.forEach(previews.ask);
    const pinned = pinnedRows(asked, top, room, width);
    if (!view && state.channel !== null && top < room && thread.above) long.more(false); // what comes near is made, and asked for
    else if (!view && state.channel !== null && state.scroll < room && thread.isCut) long.more(true);
    const starts = thread.written.map((one) => ({ id: one.id, fromEnd: fromEnd(one) })).filter((one) => one.fromEnd > state.scroll);
    thread.read = starts.find((one) => lines.length - one.fromEnd >= top + pinned.length) ?? starts.at(-1); // or the one that is longer than the screen
    const onScreen = thread.opened.map((one) => {
      const by = (one.start > thread.split ? extra.length : 0) - top;
      return { ...one, start: one.start + by, end: one.end + by };
    });
    cards = onScreen.filter(({ start }) => start >= pinned.length && start < room);
    const does = { chosen: center.seen(), run: (id, key) => { center.run(id, key); redraw(); } };
    const isInCenter = view?.kind === "places" && !view.isBeside;
    const drawn = view && (!isInCenter || view.start) ? app.part("the center", () => centerRows(view, width, isInCenter ? Math.floor(room / 2) : room, {
      ...does, hasColumn, menu: (id) => { navigation.menu("center", id); redraw(); }, rowOf: center.rowOf, choose: (id) => { center.choose(id); redraw(); }, redraw, reading: center.reading, went: center.went(), leave: () => { center.leave(); redraw(); }, small: line, asked: center.naming(), colorOf: app.colorOf, now: app.now(), me: state.person, place: places.center, kept: { saved, save }, titleOf, extra, writing, dragged: drag.in("center"),
      retitled: small?.onPage ? lineRow(line, Math.max(8, Bun.stringWidth(line.text) + 1)) : undefined,
      retitle: center.shown()?.page?.archived ? undefined : () => { if (retitle(state.channel, Boolean(writing))) { navigation.retitle(state.channel); navigation.small().onPage = true; } redraw(); },
    })) ?? [] : [];
    const start = isInCenter ? [...drawn.slice(0, drawn.findLastIndex((row) => textOf(row)) + 2), ...(view.under ? [paint(90, ` ${view.under}`)] : [])] : []; // and below it the column, which has no room beside
    const visible = isInCenter ? [...start, ...sidebarRows(navigation.sidebar("column", true), "column", room - start.length, width + 1, { ...sideWays("column"), isAlone: true })]
      : view ? drawn : state.channel === null ? startRows(navigation.greeting, width, room, height) : [...pinned, ...lines.slice(top + pinned.length, end)];
    const lists = ["left", "right"].map((where) => ({ where, breadth: Math.min(widthOf(where).now, columns), list: navigation.sidebar(where, isBeside(where)) }));
    const focused = navigation.focused();
    const news = navigation.news();
    const status = [
      ...((state.scroll || thread.isCut) && !view ? [{ text: paint(2, "↓ more below"), run: long.toEnd }, "  "] : []),
      ...(navigation.done() ? [paint(32, clean(navigation.done())), "  "] : []),
    ];
    if (!view && !navigation.parts.carried()) status.push({ text: paint(90, "+"), run: () => navigation.menu(undefined, state.channel ?? state.to, "add") }, "  ");
    const did = drag.part() ? undefined : undo.now(focused?.says ?? "");
    if (did) status.push(paint(32, short(clean(did.text), Math.max(2, width - Bun.stringWidth(status.map(textOf).join("")) - UNDOES.length - 2))), "  ", { text: paint("4;90", UNDOES), run: undo.run }, "  ");
    const rest = width - Bun.stringWidth(status.map(textOf).join(""));
    const lost = linkText(app, rail.name());
    if (lost) status.push(paint(90, lost), ...(app.link === "lost" ? ["  ", { text: paint("4;90", "Ctrl+R retries"), run: app.retry }] : []));
    else {
      const said = computer && !view && !did ? short(clean([...(navigation.computer()?.host?.missing ? [computer.where] : []), ...computer.lines.slice(computer.failed)].join(" · ")), Math.max(10, rest - 24)) : ""; // room is left for the keys
      if (said) status.push(paint(90, said), "  ");
      if (!did || rest > 50) status.push(hintsRow(marked ? { part: "Selected", ways: [{ text: "Ctrl+C copies it", run: () => navigation.copy(marked, copy) }] } : hintsNow(navigation, drag, did ? "" : focused?.says), said ? rest - Bun.stringWidth(said) - 2 : rest, press));
    }
    const { messages, texts, presses } = view ? { messages: [], texts: [], presses: [] } : pressesOf({ thread, under, room, left, width, top, reply, extra, shown: visible.length, pinned: pinned.length, navigation, redraw });
    const header = headerRow(app, state.channel, width, {
      sides: ["left", "right"].map((where) => ({ where, news: news[where] && !isBeside(where) })),
      view: center.covers() ? view : undefined, column: column && { ...column, isNarrow: state.isNarrow, goesBack: center.goesBack(), turn: () => { navigation.turnColumn(); redraw(); } }, filters: does, views: app.views(), go: navigation.open, open: (path) => { navigation.openView(path); redraw(); }, rename: app.can("member") ? () => navigation.retitle(state.channel) : undefined, field: small?.title && !small.onPage ? lineRow(line, Math.max(8, Bun.stringWidth(line.text) + 1)) : undefined, search: () => navigation.seek(""), menu: () => navigation.menu(undefined, state.channel), toggle,
    });
    const body = [header, ...over, ...Array(room - visible.length).fill(""), ...visible, rowOf(...status), ...options, ...box.rows.slice(first, first + size).map((row, i) => i || first || !choosers.length ? row : rowOf(...choosers, row.slice(label.length), written ? "" : paint(90, short(navigation.placeholder(), Math.max(1, width - Bun.stringWidth(row) - 1)))))];
    const rows = body.map(textOf);
    const hits = [...presses, ...hitsOf(body, 0, left)];

    const sides = [];
    if (hasColumn) {
      const has = column ? sidebarRows(navigation.sidebar("column", true), "column", rows.length, wide, sideWays("column")) : columnRows(["", ...panelRows(view, rows.length - 1, { ...does, small: line, colorOf: app.colorOf, redraw, place: places.center.panel ??= {} })], rows.length);
      const place = column ? places.column : places.center.panel;
      hits.push({ top: 0, bottom: rows.length, from: sidebar, to: left, wheel: (step) => { place.top += step * WHEEL_ROWS; } }, ...hitsOf(has, 0, sidebar));
      sides.push({ column: sidebar + 1, width: wide, rows: has.map(textOf) });
    }
    sides.push(...lists.filter(({ where, list }) => isBeside(where) || list.focused || list.asks || drag.part()).map(({ where, breadth, list }) => {
      const start = where === "left" ? 1 : columns - breadth + 1;
      const tall = rows.length - (isBeside(where) ? 0 : options.length + size + 1); // it covers neither its own options nor the line that says what is done in it
      const side = app.part(`the ${where} sidebar`, () => sidebarRows(list, where, tall, breadth, sideWays(where))) ?? [];
      hits.push({ top: 0, bottom: tall, from: start - 1, to: start - 1 + breadth, wheel: (step) => { places[where].top += step * WHEEL_ROWS; } }, ...hitsOf(side, 0, start - 1));
      return { column: start, width: breadth, rows: side.map(textOf) };
    }));
    if (view) hits.unshift(...[{ from: 0, to: width, wheel: (step) => { placeOf(view).top += step; } }, ...(start.length ? [{ from: 0, to: width, bottom: 1 + start.length, wheel: (step) => { places.center.top += step; } }] : []), ...areasAt(view, width)].map((one) => ({ top: 1, bottom: 1 + room, ...one, from: left + one.from, to: left + one.to, ...(one.wheel && { wheel: (step) => one.wheel(step * WHEEL_ROWS) }) })));
    const cursor = focused || small || rail.hasKeys() || writing || (center.hasKeys() && !navigation.asking()) ? "" : `\x1b[${room + options.length + under + 2 + box.place.row - first};${left + box.place.column + 1}H\x1b[?25h`;
    shown = { rows, hits, messages, texts, sides, left, width, before: Bun.stringWidth(label), cursor };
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
    const view = center.shown();
    if (view) placeOf(view).top -= rows;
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
      if (page) ((rows) => scrollBeside(center, rows) ? redraw() : scroll(rows))((page === "5" ? 1 : -1) * Math.floor((stdout.rows || 24) / 2));
      else if (button === "64" || button === "65") wheel(button === "64" ? -1 : 1, Number(x), Number(y) - above);
      else if (button && above && Number(y) === 1) kind === "M" && button === "0" && rail.click(Number(x));
      else if (button) mouse(Number(button), Number(x), Number(y) - above, kind === "m");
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
        paste(safe(pasted ?? "")); // a control character would be a key for the editor
        pasted = undefined;
      } else if (pasted !== undefined) pasted += part;
      else if (part === "\r" && !sends) continue;
      else if (part && part !== "\x03" && settings.isOpen() && !(navigation.shortcuts.read(nameOf(part)) === "ctrl+k" && settings.close())) settings.press(nameOf(part), part); // Ctrl+C closes the screen
      else if (part && small && part !== "\x03") typeSmall(part);
      else if (part === " " && navigation.asking() && !navigation.asking().heading) continue;
      else if (part) {
        for (const one of (hasInput() && !focusedSide()) || part < " " ? [part] : part) { // the first letter can open a field for the others, and a sidebar takes one key at a time
          followSmall();
          const key = nameOf(one);
          const shortcut = navigation.shortcuts.read(key);
          if ((shortcut === undefined && rail.goTo(key)) || (rail.hasKeys() && rail.press(shortcut ?? key))) redraw();
          else if (key === "ctrl+r" && app.link) app.retry();
          else if ((key === "escape" && cancel()) || (key === "ctrl+z" && undo.run())) redraw();
          else if (small) typeSmall(one);
          else if (!navigation.press(key)) type(key, one);
        }
      }
    }
  }
  const onResize = () => { selection.clear(); drawn = []; stdout.write("\x1b[2J"); redraw(); };
  const onFail = (error) => app.failed("the terminal", error); // of a key, a timer or a promise
  const leave = () => stdout.write(LEAVE);
  const close = () => process.exit(0); // the session stays for the next time

  if (state.draft) editor.write(state.draft);
  stdin.setRawMode(true); // before anything is seen, or an Enter that is pressed at once arrives as Shift+Enter
  stdout.write(ENTER);
  draw();

  editor.on("line", (line) => {
    const text = line.replaceAll(NEWLINE, navigation.asking()?.heading ? "" : "\n");
    navigation.submit(navigation.asking()?.heading || writesPage() ? text : text.trim()); // a password and a page are as they were written
  });
  editor.on("history", (history) => {
    if (navigation.asking()) history.shift(); // a secret
    state.history = [...history];
  });
  editor.on("close", close); // Ctrl+C and Ctrl+D
  editor.on("SIGTSTP", () => {});
  keys.on("keypress", redraw);
  stdin.on("data", onData);
  stdin.resume();
  stdout.on("resize", onResize);
  process.on("exit", leave);
  for (const event of FAILS) process.on(event, onFail);
  console.error = (...parts) => { state.notice = parts.join(" "); redraw(); };
  app.onNotify = (one) => stdout.write(alertOf(one));
  app.onChange = refresh;
  app.onStartOver = () => {
    settings.close(true);
    navigation.leave();
    keys.write("\x05\x15"); // to the end, and everything before out
    editor.history.length = 0;
  };
  const timer = setInterval(() => { if (moves || center.shown()?.kind === "board" || app.work(state.channel) || Boolean(app.looking()) !== (isFocused() && state.channel !== null && !center.covers())) draw(); }, 100);

  return { redraw: refreshRow, write: (text) => keys.write(text.replaceAll("\n", NEWLINE)), stop() {
    if (closed) return;
    closed = true;
    state.draft = navigation.asking() ? "" : editor.line;
    state.selected = selection.kept();
    clearInterval(timer);
    undo.stop();
    editor.off("close", close);
    editor.close();
    stdin.off("data", onData);
    stdin.pause(); // the keys wait for the next screen
    stdout.off("resize", onResize);
    process.off("exit", leave);
    for (const event of FAILS) process.off(event, onFail);
    console.error = logError;
    leave();
  } };
}
