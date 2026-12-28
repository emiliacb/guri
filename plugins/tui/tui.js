/** The full-screen terminal UI. openUi() loads it again when it changes, and `state` survives. */
import { createInterface } from "node:readline";
import { PassThrough, Writable } from "node:stream";
import { StringDecoder } from "node:string_decoder";
import { LINK, MODES, arrowOf, createApp, createNavigation, createPreviews, machineLines, renamesHere, stepped, threadOf, widthsOf, withoutSpaces } from "guri/ui";
import { alertOf } from "./alert.js";
import { moveField, placeBeside, scrollBeside } from "./beside.js";
import { areasAt, centerRows, roomOf, toggleTitles } from "./center.js";
import { copy } from "./clipboard.js";
import { createDrag } from "./drag.js";
import { accountRows, drawerRows, inputRows, pieceRows, questionRows } from "./drawer.js";
import { headerRow } from "./header.js";
import { hintsRow } from "./hints.js";
import { hitsOf, rowOf, textOf } from "./hits.js";
import { attachImages, imagePaths, makeSticker } from "./images.js";
import { NEWLINE, lineOf, lineRow, moveIn, typeIn } from "./line.js";
import { chat, login } from "./login.js";
import { paint, wrap } from "./markdown.js";
import { labelOf, loading, messageRows, pinnedRows, quoteRow } from "./message.js";
import { createMouse } from "./mouse.js";
import { nameOf } from "./pressed.js";
import { pressesOf } from "./presses.js";
import { recentRows } from "./recent.js";
import { createSelection } from "./selection.js";
import { createSettings } from "./settings.js";
import { sidebarRows } from "./sidebar.js";
import { clean, fit, short } from "./text.js";
import { threadRows } from "./thread.js";
import { createUndo, hintsNow } from "./undo.js";
import { barRow } from "./workspaces.js";

const WHEEL_ROWS = 3;
const ENTER = "\x1b[?1049h\x1b[?7l\x1b[?1002h\x1b[?1006h\x1b[?2004h\x1b[?1004h\x1b[2J"; // own screen, no automatic wrap, mouse wheel and drags, marked pastes, and when it gets or loses the focus
const LEAVE = "\x1b[?1004l\x1b[?2004l\x1b[?1006l\x1b[?1002l\x1b[?7h\x1b[?25h\x1b[?1049l";
const PASTE = "\uE001"; // where a paste starts and ends in what the editor is about to get
const PASTED = "\uE002";
const IDLE_MS = 60_000; // without a key
const LEAVE_MS = 1_000; // for the gateways to close their sessions
const STEP = 2; // columns that a key moves the edge of a sidebar
const COLUMNS = { left: { least: 16, first: 24, most: 48 }, right: { least: 22, first: 30, most: 60 }, center: 50 }; // of the sidebars, and what they leave to the conversation
const PLACE_FIELD = 36; // columns
const PINNED = 4; // rows that the last question can have over the conversation
const WIDE = { left: 90, right: 120 }; // columns from which each sidebar is always there, and not only while it has the keys

const notice = (text) => paint(31, clean(text).replace(/\n/g, " "));

// ─── The screen ─────────────────────────────────────────────────────────────────────────────────────

/**
 * @param {object} host what openUi() gives: where the gateway is, in url and unix, and image, saveDownload, goOut, openTerminal, state, saved and save
 * @returns {Promise<() => void>} closes the screen
 */
export async function open({ url, unix, image, saveDownload, goOut, openTerminal, workspaces, state, saved, save }) {
  const ready = (app) => Object.assign(app, { goOut: (path, input, on) => goOut(app.call, path, input, on) });
  state.open ??= new Map(); // by address, each workspace that was opened: its `app`, with its session
  state.address ??= unix ? workspaces.front()?.address ?? unix : url;
  let stop = () => {};
  let closed = false;

  /** A session was closed. With the one in front the terminal closes, and all the others too. */
  async function ended(address) {
    if (address !== state.address) return void state.open.delete(address);
    const others = [...state.open].filter(([other]) => other !== address).map(([, { app }]) => app.quit());
    await Promise.race([Promise.allSettled(others), Bun.sleep(LEAVE_MS)]);
    process.exit(0);
  }

  /** Asks who the person is there, unless they are in already. @returns {Promise<any>} nothing if there is no terminal to draw on */
  async function enter(address) {
    const known = state.open.get(address);
    if (known) {
      if (known.createApp !== createApp) known.app = ready(await known.app.replace(createApp)); // ui.js changed
      known.createApp = createApp;
      return known.app;
    }
    const where = address.startsWith("/") ? { url: "http://guri", unix: address } : { url: address };
    const app = ready(createApp(where, { state: {}, quit: () => ended(address) }));
    const terminal = openTerminal();
    const { name: title = address } = workspaces.list().find((one) => one.address === address) ?? {};
    if (workspaces.list().length > 1) console.log(`Log in to ${clean(title)}`); // so nobody writes the password of another one
    try {
      await login(terminal, app, where);
      if (!process.stdin.isTTY || !process.stdout.isTTY) return void await chat(app, terminal.ask);
    } finally { terminal.close(); }
    const { name } = await app.call("GET /health");
    workspaces.put({ name: name ?? workspaces.list().find((one) => one.address === address)?.name ?? (unix === address ? "This computer" : new URL(address).host), address, person: app.state.person });
    state.open.set(address, { app, createApp });
    return app;
  }

  async function show(app) {
    if (unix) workspaces.toFront(state.address); // with --url the next time opens the one of always
    stop = await openScreen(app, async (path) => (await app.call("POST /images", { data: image(path) })).text, { saved, save, image, saveDownload, address: state.address, workspaces, go });
    if (closed) stop();
  }

  /** Puts another workspace in front. If the person cannot get in, the one that was there comes back. */
  async function go(address) {
    if (address === state.address) return;
    stop();
    const { app } = state.open.get(state.address);
    const { name } = workspaces.list().find((one) => one.address === state.address);
    app.look(false); // or what arrives there would be taken as seen
    Object.assign(app, { onChange() {}, onStartOver() {}, onNotify: ({ title, ...one }) => process.stdout.write(alertOf({ ...one, title: `${name}: ${title}` })) });
    let next;
    try { next = await enter(address); } catch ({ message }) { state.open.get(state.address).app.state.notice = message; }
    if (next) state.address = address;
    await show(state.open.get(state.address).app);
  }

  /** The one that was in front the last time can be away, and then it is the one of this computer. */
  async function enterFirst() {
    try { return await enter(state.address); } catch (error) {
      if (!error.away || !unix || state.address === unix) throw error;
      state.address = unix;
      const app = await enter(unix);
      if (app) app.state.notice = error.message;
      return app;
    }
  }

  const first = await enterFirst();
  if (!first) return () => {};
  await show(first);
  return () => {
    closed = true;
    stop();
  };
}

function openScreen(app, attach, { saved, save, image, saveDownload, address, workspaces, go }) {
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
  let cards = []; // the channels that were opened that are on the screen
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
  const undo = createUndo(redraw, () => navigation.parts.places());
  const navigation = createNavigation({
    titles: () => toggleTitles(places.center, { saved, save }, navigation.center.went()),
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
    keeps: saveDownload,
    redraw: refresh,
    keys: "terminal",
    hide: () => toggle(focusedSide() ?? "left"),
    widen(where, step) {
      widenTo(where, widthOf(where).now + step * STEP);
      save({ widths: asked });
    },
    openSettings: (section) => settings.open(section),
    readPicture(written) {
      const [path] = imagePaths(written);
      if (!path) throw new Error("there is no image there");
      return image(path);
    },
    told: undo.told,
    resize: (part, step) => drag.resize(part, places[focusedSide()].parts?.[part]?.count ?? 0, step),
  });
  const drag = createDrag({ navigation });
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
    if (!card) return undefined;
    if (card.isPicture) return card.picture.type === "image/gif" ? clean(`GIF: ${new URL(address).pathname.split("/").at(-1)}`) : undefined; // it draws no pictures
    return clean(card.isVideo || card.plays ? `Video: ${card.title}` : card.title);
  }
  const settings = createSettings({ app, redraw, fit, shortcuts: navigation.shortcuts, copy: (text) => navigation.copy(text, copy) });

  state.scroll ??= 0; // rows below the visible part
  state.hidden ??= {}; // the sidebars that the person hid, although there is room
  state.focus ??= { on: true, typed: Date.now() }; // `on` is what the terminal said last, and `known` that it says it

  /** Whether the person has the conversation of this terminal in front, and not its settings. One that does not say it has them while they write. */
  const isFocused = () => !settings.isOpen() && (state.focus.known ? state.focus.on : Date.now() - state.focus.typed < IDLE_MS);

  const others = workspaces.list();
  const above = others.length > 1 ? 1 : 0; // the row of the workspaces, which is over all the rest
  const tall = () => (stdout.rows || 24) - above;
  const bar = above ? barRow(others, address, go) : undefined;

  /** Writes the rows that changed, with the selection over them. */
  function show() {
    if (selection.leaves(shown)) redraw(); // the line below says how to copy it
    const parts = selection.partsIn(shown);
    const { sides, left } = shown;
    const over = (i) => sides.map(({ column, rows: side }) => i < side.length ? `\x1b[0m\x1b[${column}G${side[i]}` : "").join("");
    const rows = shown.rows.map((row, i) => (left ? `\x1b[${left + 1}G` : "") + row + over(i));
    for (const { row, start, text } of parts) if (text) rows[row] += `\x1b[${row + 1 + above};${left + start + 1}H${paint(7, text)}`;
    if (bar) rows.unshift(short(textOf(bar), stdout.columns || 80));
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
    screen: () => shown, width: () => stdout.columns || 80, inSettings: () => settings.isOpen(), small: () => small, leave: () => { if (small.title) navigation.finish(line.text); navigation.leave(); }, // a click outside keeps another name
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
  const widthOf = (where) => widthsOf(COLUMNS, asked, isBeside(where) ? stdout.columns || 80 : Infinity, { left: isBeside("left"), right: isBeside("right") })[where];
  const taken = (where) => isBeside(where) ? widthOf(where).now : 0;
  const focusedSide = () => ["left", "right"].find((where) => navigation.sidebar(where).focused);

  /** Shows or hides a side. Without room it is only seen while it has the keys. */
  function toggle(where) {
    if (isBare(where)) state.hidden[where] = false;
    else if (fits(where)) state.hidden[where] = !state.hidden[where];
    if (state.hidden[where] || focusedSide() === where) navigation.close();
    else if (!fits(where) || isBare(where)) navigation.enter(where);
    redraw();
  }

  /** What sidebarRows() needs of this screen. */
  function sideWays(where) {
    return {
      small: line, colorOf: app.colorOf, place: places[where], dragged: drag.in(where), taken: drag.part(), rowsOf: drag.rowsOf,
      only: (agent) => { state.only = agent; },
      adds: (id) => navigation.parts.options(id).flat().find(({ is }) => is === "create")?.run,
      seek: navigation.seek,
      grow: () => { navigation.grow(); redraw(); },
      home: navigation.home,
      does: (row, index) => ({
        open: () => navigation.click(where, row.id),
        menu: () => navigation.menu(where, row.id),
        unfold: () => navigation.unfold(where, row.id),
        stop: () => navigation.edit("DELETE /channels/:channel/turn", { channel: row.id }),
        ...((row.of || navigation.moving.canTake(row)) && { drag: { where, id: row.id, index, row, part: row.of } }),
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
      const rows = settings.rows(columns, tall(), navigation.done());
      shown = { rows: rows.map(textOf), hits: hitsOf(rows), messages: [], texts: [], sides: [], left: 0, cursor: "" };
      return show();
    }
    const sidebar = taken("left");
    const data = placeBeside(center, { left: sidebar, width: columns - sidebar - taken("right"), line, redraw });
    const { left, width } = data;
    const height = tall();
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
    const over = data.over(Math.floor((height - size) / 2));
    const under = 1 + over.length; // the row where the conversation starts
    const room = Math.max(0, height - size - under - 1 - options.length);

    const chosenId = view ? undefined : center.chosen();
    const following = `${chosenId} ${center.found()}`;
    if (stale || thread.width !== width || thread.busy !== Boolean(work) || thread.chosenId !== chosenId) {
      const said = threadRows(navigation.opened(threadOf(app.messages(state.channel), Boolean(work))), width, { app, picked: navigation.picked(), chosenId, titleOf: titleNow, follow: (link) => { center.follow(link); redraw(); }, press: navigation.pressOpened, turns: navigation.turnOpened });
      thread = { ...said, busy: Boolean(work), width, chosenId, followed: thread?.followed, ...(thread?.width === width && { total: thread.total, read: thread.read }) };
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
      ...does, choose: (id) => { center.choose(id); redraw(); }, redraw, reading: center.reading, went: center.went(), leave: () => { center.leave(); redraw(); }, small: line, asked: center.naming(), colorOf: app.colorOf, place: places.center, kept: { saved, save }, titleOf, extra, writing, dragged: drag.in("center"),
      retitled: small?.onPage ? lineRow(line, Math.max(8, Bun.stringWidth(line.text) + 1)) : undefined,
      retitle: writing && renamesHere(app.placeName(state.channel), app.views()) ? () => { navigation.retitle(state.channel); navigation.small().onPage = true; redraw(); } : undefined,
    }) : state.channel === null ? recentRows(navigation.recent(), width, room, { picked: navigation.picked(), colorOf: app.colorOf, open: navigation.open }) : [...pinned, ...all.slice(top + pinned.length, end)];
    const lists = ["left", "right"].map((where) => ({ where, breadth: Math.min(widthOf(where).now, columns), list: navigation.sidebar(where, isBeside(where)) }));
    const focused = lists.find(({ list }) => list.focused);
    const news = navigation.news();
    const status = [
      ...(state.scroll && !view ? [{ text: paint(2, "↓ more below"), run: () => { state.scroll = 0; } }, "  "] : []),
      ...(navigation.done() ? [paint(32, clean(navigation.done())), "  "] : []),
    ];
    if (!view && !navigation.parts.carried()) status.push({ text: paint(90, "+"), run: () => navigation.menu(undefined, state.channel ?? state.to, "add") }, "  ");
    const host = app.host(state.channel ?? state.to);
    if (host && !view) status.push({ text: paint(host.missing ? 31 : 90, `${short(clean(host.title), 24)} ${arrowOf(false)}`), run: () => navigation.menu(undefined, state.channel ?? state.to, "host") }, "  ");
    const did = drag.part() ? undefined : undo.now(focused?.list.says ?? "");
    if (did) status.push(paint(32, short(clean(did.text), width - 20)), "  ", { text: paint("4;90", "Ctrl+Z undoes it"), run: undo.run }, "  ");
    const rest = width - Bun.stringWidth(status.map(textOf).join(""));
    if (app.link) status.push(paint(90, LINK[app.link]), ...(app.link === "lost" ? ["  ", { text: paint("4;90", "Ctrl+R retries"), run: app.retry }] : []));
    else if (state.notice) status.push(notice(state.notice));
    else if (!did || rest > 50) status.push(hintsRow(marked ? { part: "Selected", ways: [{ text: "Ctrl+C copies it", run: () => navigation.copy(marked, copy) }] } : hintsNow(navigation, drag, did ? "" : focused?.list.says), rest, press));
    const { messages, texts, presses } = view ? { messages: [], texts: [], presses: [] } : pressesOf({ thread, under, room, left, width, top, reply, extra, shown: visible.length, pinned: pinned.length, navigation, redraw });
    const header = headerRow(app.places(), state.channel, width, {
      sides: ["left", "right"].map((where) => ({ where, news: news[where] && !isBeside(where) })),
      view: center.covers() ? view : undefined, filters: does, views: app.views(), go: navigation.open, rename: app.can("member") ? () => navigation.retitle(state.channel) : undefined, field: small?.title && !small.onPage ? lineRow(line, Math.max(8, Bun.stringWidth(line.text) + 1)) : undefined, search: () => navigation.seek(""), menu: () => navigation.menu(undefined, state.channel), toggle,
    });
    const body = [header, ...over, ...Array(room - visible.length).fill(""), ...visible, rowOf(...status), ...options, ...box.rows.slice(first, first + size).map((row, i) => i || first || asking || small ? row : rowOf({ text: label, run: () => navigation.seek() }, row.slice(label.length), written ? "" : paint(90, short(navigation.placeholder(), Math.max(1, width - Bun.stringWidth(row) - 1)))))];
    const rows = body.map(textOf);
    const hits = [...presses, ...hitsOf(body, 0, left)];

    const sides = lists.filter(({ where, list }) => isBeside(where) || list.focused || list.asks || drag.part()).map(({ where, breadth, list }) => {
      const column = where === "left" ? 1 : columns - breadth + 1;
      const tall = rows.length - (isBeside(where) ? 0 : options.length + size + 1); // it covers neither its own options nor the line that says what is done in it
      const side = sidebarRows(list, where, tall, breadth, sideWays(where));
      hits.push({ top: 0, bottom: tall, from: column - 1, to: column - 1 + breadth, wheel: (step) => { places[where].top += step * WHEEL_ROWS; } }, ...hitsOf(side, 0, column - 1));
      return { column, width: breadth, rows: side.map(textOf) };
    });
    const column = data.column(rows.length);
    if (column) {
      sides.push(column.side);
      hits.push(...column.hits);
    }
    if (view) hits.unshift(...[{ from: 0, to: width, wheel: (step) => { places.center.top += step; } }, ...areasAt(view, width, places.center)].map((one) => ({ ...one, top: 1, bottom: 1 + room, from: left + one.from, to: left + one.to, ...(one.wheel && { wheel: (step) => one.wheel(step * WHEEL_ROWS) }) })));
    const cursor = focused || small || writing || (center.hasKeys() && !navigation.asking()) ? "" : `\x1b[${room + options.length + under + 2 + above + box.place.row - first};${left + box.place.column + 1}H\x1b[?25h`;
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
      if (page) ((rows) => scrollBeside(center, rows) ? redraw() : scroll(rows))((page === "5" ? 1 : -1) * Math.floor((stdout.rows || 24) / 2));
      else if (button === "64" || button === "65") wheel(button === "64" ? -1 : 1, Number(x), Number(y) - above);
      else if (button && bar && Number(y) === 1) kind === "M" && button === "0" && hitsOf([bar]).find(({ from, to }) => x > from && x <= to)?.run();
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
        paste(pasted ?? "");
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
          if (above && others[/^alt\+([1-9])$/.exec(key)?.[1] - 1]) go(others[key.at(-1) - 1].address);
          else if (key === "ctrl+r" && app.link) app.retry();
          else if ((key === "escape" && cancel()) || (key === "ctrl+z" && undo.run())) redraw();
          else if (small) typeSmall(one);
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
  app.onStartOver = () => {
    settings.close(true);
    navigation.leave();
    keys.write("\x05\x15"); // to the end, and everything before out
    editor.history.length = 0;
  };
  const timer = setInterval(() => { if (since || moves || center.shown()?.kind === "board" || app.work(state.channel) || Boolean(app.looking()) !== (isFocused() && state.channel !== null && !center.covers())) draw(); }, 100);

  return () => {
    if (closed) return;
    closed = true;
    state.draft = navigation.asking() ? "" : editor.line;
    clearInterval(timer);
    undo.stop();
    editor.off("close", app.quit);
    editor.close();
    stdin.off("data", onData);
    stdout.off("resize", onResize);
    process.off("exit", leave);
    console.error = logError;
    leave();
  };
}
