/** What is seen after the login: it draws the window again when something changes, and does what the person asks for. */
import { MODES, blockOf, canEdit, createNavigation, createRetitle, createWork, createWriting, embeddedImages, embedsOf, isAddress, linkText, optionsHere, FRAME, framed, pagesOf, pagesPath, renameOf, threadOf, createDrawn } from "guri/ui";
import { accountForm } from "./account.js";
import { createCenter } from "./center.js";
import { createWear } from "./colors.js";
import { aroundOf, createColumn, listingButton, listingMenu, placesRows, textIn } from "./column.js";
import { titled } from "./views.js";
import { composerTree, machineTree, placeTree } from "./composer.js";
import { createDraft } from "./draft.js";
import { createEdges } from "./edges.js";
import { createEdits } from "./edits.js";
import { away, col, part, row } from "./elements.js";
import { awayTree, noticeTree } from "./notices.js";
import { SEARCH, finderTree, listTree, searchTree } from "./finder.js";
import { createForm } from "./form.js";
import { FORMAT_KEYS, createFormat } from "./format.js";
import { goalTree, headerTree } from "./header.js";
import { createImages } from "./images.js";
import { createKeys, pressedFor, signs } from "./keys.js";
import { createWindowPreviews } from "./previews.js";
import { selectedText } from "./markdown.js";
import { createNaming } from "./naming.js";
import { barOf, createMenu } from "./menu.js";
import { createPlaces } from "./places.js";
import { questionKeys, questionTree, tellingTree } from "./questions.js";
import { keyOf } from "./rows.js";
import { createSettings } from "./settings.js";
import { DRAWER, sideTree } from "./sides.js";
import { pageKey } from "./pages.js";
import { createShift } from "./shift.js";
import { HOME, startTree } from "./start.js";
import { createStickers } from "./stickers.js";
import { threadTree, workTree } from "./thread.js";
import { createOwn } from "./workspaces.js";
import { NOTE, createWriter } from "./writer.js";

const MOVES_MS = 200; // what motion.rs says that the slowest line of a list takes
const ASKED_MS = 1000; // a board that opens shows what it had, until it has what it asked for
const NARROW = 1100; // of the window, below which the right sidebar is over the conversation, as in the page

/**
 * @param {{ app: any, window: any, image: (path: string) => string, saveDownload: (file: any) => Promise<string>, address: { url: string, unix?: string }, saved: any, save: (changes: any) => void, workspaces: any, giveBack: (text: string) => void }} options `giveBack` keeps what comes back to the field once this is closed, when the field is of another workspace
 * @returns {{ hear: (said: any, focused: boolean) => void, close: () => void }}
 */
export function createChat({ app, window, image, saveDownload, address, saved, save, workspaces, giveBack }) {
  const { state } = app;
  const field = createDraft({ window, isClosed: () => closed, giveBack });
  const copier = (words) => window.send({ copy: words });
  const modesHere = () => MODES.filter(({ name }) => window.hasRubric || name !== "live");
  const modes = modesHere();
  const navigation = createNavigation({ app, sends: () => drawn.toEnd(), field, adds: () => ({ images: () => actions.images(), stickers: () => stickers.act("toggle") }), cards, copier, opens: () => (address) => address && window.send({ open: address }), keeps: saveDownload, redraw, main: "cmd", keys: "browser", modes, showsHalf: true, menu: openHere, pickPicture: (id) => window.send({ pick: { title: "Change picture", do: ["picture", id] } }), hide: () => { if (!settings.isOpen()) actions.side("left"); }, widen: (...what) => edges.widen(...what), openSettings: (section) => settings.open(section),
    sure: ({ title, confirm, run }) => form.open({ title: confirm, label: title, danger: true, save: async () => run() }),
    form: ({ title, fields, save }) => form.open({ name: "view", title: titled(title), label: "Save", fields: fields.map((field) => ({ ...field, type: field.choices ? "choice" : "write" })), save }), told: (did) => places.told(did) });
  const work = createWork(app, redraw);
  const previews = createWindowPreviews({ app, window, redraw });
  const inMessages = () => ({ ...app, previews: previews.inMessages, ...(pagesPath(app) && { pages: () => pagesOf(app), embeds: embedsOf(app) }) });
  const wear = createWear({ app, window, saved, save });
  const edges = createEdges({ window, saved, save });
  const images = createImages(app, window, address, image);
  const keys = createKeys({ app, navigation, field, window });
  const menu = createMenu({ redraw, focus(key) { focus = key; } });
  const shift = createShift(navigation);
  const places = createPlaces({ parts: () => navigation.parts, menu, redraw, seen, favoriteAt: shift.favoriteAt });
  const isMoving = () => places.areMoving() || shift.isCarrying();
  const form = createForm({ window, redraw, menu, focus(key) { focus = key; } });
  const own = createOwn({ form, workspaces });
  const settings = createSettings({ app, window, form, menu, shortcuts: navigation.shortcuts, redraw, focus(key) { focus = key; }, copy: (words) => navigation.copy(words, copier), here: workspaces.here });
  const stickers = createStickers({ app, window, form, send: navigation.sendSticker, remove: navigation.removeSticker });
  const edits = createEdits({ app, window, redraw, focus(key) { focus = key; }, center: navigation.center });
  const naming = createNaming({ window, redraw, focus(key) { focus = key; } });
  const writer = createWriter({ window, focus(key) { focus = key; }, within: () => pageKey(state.channel) });
  const format = createFormat({ window, menu, writer, focus(key) { focus = key; } });
  const writing = createWriting({ app, center: navigation.center, field: writer, redraw });
  const withColumn = createColumn();
  const center = createCenter({ app, window, navigation, column: withColumn, shift, menu, form, format, edits, writing, writer, naming, previews, redraw, saved, save });
  let focused = true;
  let queued = false;
  let closed = false;
  let far = false; // the end of the conversation is not seen
  let channel; // the one on the screen
  let place; // the view that is in the center
  let isLog = false; // whether it is what was changed, over something that can be half written
  let small; // the field that is open over the others, or in a row
  let turn; // how many times what is in it was written from here
  let isWhole; // whether it was opened as the whole search, before something was written in it
  let from; // the key of what the field to find a channel opens next to
  let focus; // the field that gets the keys after the next draw, or none if it is empty
  let shownBar, shownTitle;
  let reached; // what the arrows chose the last time
  let found = navigation.center.found();
  const drawn = createDrawn({ app, redraw, center: navigation.center, beside: () => center.beside(), end: () => window.send({ end: `thread ${channel}` }) });
  let only = "all"; // the agent whose work is seen
  const rows = []; // the ones of a long menu and of the titles of a page that were asked to be seen
  let stop; // the row of a sidebar that the arrows chose the last time
  let attaching = Promise.resolve();
  let list = ""; // which lists the sidebars and the board have
  let lines = ""; // what is in them, in its order
  let changed = 0; // when that changed in the same lists. Only then their lines go to their place, and not because the window or a text is different
  let board; // the view in the center
  let opened = 0; // since when
  let breadth = 0; // how wide the one over the field is
  let over = false; // whether the right sidebar is over the conversation, when it does not fit beside it

  state.hidden ??= {}; // the sidebars that are not seen

  /** Shows a sidebar that was hidden. */
  function seen(where) {
    if (where === "right" && isNarrow()) over = true;
    else state.hidden[where] = false;
  }

  const isNarrow = () => window.width < NARROW;
  /** What the person presses for a shortcut, as it is read. */
  const keysOf = (name) => signs(navigation.shortcuts.textOf(pressedFor(navigation.shortcuts, name)));
  /** Whether the shortcuts work: nothing that waits for an answer is open, and no field would lose what is written in it. */
  const isFree = () => !menu.isOpen() && !form.isOpen() && !edits.isOpen() && !naming.isOpen() && !settings.isWriting() && !settings.isWaiting() && (navigation.small() ? navigation.small().place && (!navigation.small().list || Boolean(navigation.small().over)) : true);

  function cards() {
    return drawn.cut(navigation.opened(threadOf(app.messages(state.channel), false))).flatMap(({ line, rows }) => line ? [line, ...rows] : []);
  }

  function toast() {
    const words = (!app.link && state.notice) || navigation.done();
    return words && !navigation.small()?.place && noticeTree(words, { isDone: !state.notice });
  }

  /** The key of what the field that finds a channel opens next to, which is "search" for the one of the header. */
  const placeOf = (now) => now.over ?? from ?? (isWhole ? "search" : center.isAlone() ? "header" : "place");
  const isSearch = () => Boolean(small?.place) && !small.list && placeOf(small) === "search";
  const finding = () => isSearch() ? SEARCH : "find";

  /** Before the trees, because the field is born with the first one that has it. */
  function followSmall() {
    const now = navigation.small();
    if (now === small && now?.turn === turn) return;
    turn = now?.turn;
    if (now && now === small) return void window.write(finding(), now.start);
    window.forget("find", "naming");
    if (isSearch()) window.write(SEARCH, "");
    isWhole = Boolean(now) && !now.start && !now.over;
    small = now;
    if (now) window.write(now.place ? finding() : "naming", now.start);
    focus = now ? now.place ? finding() : "naming" : focus ?? "draft"; // what closed it can have opened a menu
    if (!now) from = undefined;
  }

  function drawOver() {
    if (navigation.asking() && form.name() !== "account") form.open(accountForm(navigation));
    const over = form.isOpen() ? form.tree(navigation.done() === "copied") : small?.list && !small.over ? listTree(navigation.drawer(), small) : isSearch() ? away("search room", ["leave"]) : small?.place ? finderTree(app, navigation.drawer(), small, placeOf(small), state.notice, window.field("find").text, breadth) : undefined;
    window.show("over", col({ pin: [0, 0, 0, 0] }, over, stickers.isOpen() && stickers.tree(), format.shortBar(), settings.shades.isOpen() && settings.shades.tree(), menu.isOpen() && menu.tree(), awayTree(linkText(app, workspaces.name()), { canRetry: app.link === "lost" }))); // always there, or what closes would have nowhere to do it
  }

  /** The one that has the keys is always seen. */
  const isSeen = (where) => navigation.sidebar(where).focused || navigation.sidebar(where).asks || (where === "right" && isNarrow() ? over : !state.hidden[where]);

  const moves = () => performance.now() < changed + MOVES_MS;

  const SIDES = ["left", "right"];
  const widthOf = (where) => where === "right" && isNarrow() ? DRAWER : edges.width(where);
  /** Both sidebars, also the ones that are not seen while the mouse has a part that can go there. */
  function drawSides() {
    const drawn = { asked: Object.fromEntries(SIDES.map((where) => [where, isSeen(where) || Boolean(places.hand())])) };
    for (const where of SIDES) drawn[where] = { ...navigation.sidebar(where, drawn.asked[where]), isNearest: !center.asks(cards()) || (where === "right" && isNarrow()) };
    drawn.open = Object.fromEntries(SIDES.map((where) => [where, isSeen(where) && drawn[where].groups.length > 0]));
    drawn.trees = () => SIDES.map((where) => (drawn.open[where] || places.hand()) && app.part(`the ${where} sidebar`, () => sideTree(app, where, drawn[where], { width: widthOf(where), over: where === "right" && isNarrow(), moves: moves(), shift, isMenu: menu.isAt("me"), hasNews: own.hasNews(), show: window.show })));
    return drawn;
  }

  /** When all of it fails, what was there stays, with why over it. */
  const draw = () => app.part("the window", drawAll, ({ message }) => window.show("over", noticeTree(`Something broke in the window: ${message}`, { isDone: false })));

  function drawAll() {
    wear();
    const isOpen = (where) => isSeen(where) && navigation.sidebar(where).groups.length > 0;
    const beside = { left: isOpen("left"), right: isOpen("right") && !isNarrow() };
    edges.follow(beside);
    const room = framed(window.width, beside) - SIDES.reduce((sum, where) => sum + (beside[where] ? edges.width(where) : 0), 0);
    if (state.isNarrow === edges.fits()) state.showsColumn = false;
    state.isNarrow = !edges.fits();
    const shownView = center.now();
    app.look(focused && !settings.isOpen() && !center.isAlone());
    if (isLog !== (shownView?.view.kind === "log")) {
      isLog = !isLog;
      focus = edits.isOpen() && !isLog ? "edit" : "draft";
    }
    const title = [shownView && shownView.view.kind !== "pages" ? shownView.title : app.titleOf(state.channel), app.name].filter(Boolean).join(" · ") || "guri";
    if (title !== shownTitle) window.send({ title: shownTitle = title });
    if (channel !== state.channel || (!isLog && place !== shownView?.path)) {
      [channel, place, far] = [drawn.of(state.channel), shownView?.path, false];
      edits.leave();
      writing.leave();
      naming.leave();
      stickers.leave();
      over = false;
      focus = "draft";
    }
    followSmall();
    work.follow();
    const messages = app.messages(channel);
    drawn.bring(messages);
    const shown = messages.slice(...drawn.slice());
    const queue = work.queued(channel).filter((one) => !edits.isOn(one)); // the one that is being changed is where it is written
    const sides = drawSides();
    const { left, right: chats, open } = sides;
    const right = open.right && !isNarrow();
    const [asked, telling] = center.isAlone() ? [] : [navigation.question.shown(), navigation.telling.shown()];
    const drawer = navigation.drawer();
    if (pagesPath(app)) previews.completeLinks();
    previews.update();
    images.want([...shown.flatMap(({ content }) => [...Object.keys(content.images ?? {}), content.sticker]), ...embeddedImages(app), ...[...app.agents(), ...app.places()].map(({ picture }) => picture), ...drawer.items.map(({ sticker }) => sticker), ...stickers.files(), ...(shownView?.view.columns ?? []).flatMap(({ cards }) => cards.map(({ image }) => image?.name))].filter(Boolean));
    const all = [left, chats].flatMap(({ groups }) => groups);
    const lists = JSON.stringify([channel, shownView?.path, shownView?.view.filters?.key, state.only, all.map(({ ids, front, folded }) => [ids, front, folded])]);
    const order = JSON.stringify([all.map(({ rows }) => rows.map(({ id, part, naming }) => naming ? "" : [id, part])), shownView?.view.columns?.map(({ cards }) => cards.map(({ id }) => id))]);
    if (shownView?.path !== board) [board, opened] = [shownView?.path, performance.now()];
    if (order !== lines) [lines, changed] = [order, lists === list && (!board || performance.now() > opened + ASKED_MS) ? performance.now() : 0];
    list = lists;
    drawClocks();
    const column = navigation.column();
    const [taken, around] = [column?.isBeside ? edges.width("column") : 0, aroundOf(column)];
    const wide = textIn(framed(window.width, { left: true, right: !isNarrow() }) - around - (isNarrow() ? 0 : widthOf("right")) - widthOf("left") - taken); // as with both sidebars, so its lines stay while one comes or goes
    const isHome = !shownView && channel === null;
    breadth = Math.min(isHome ? HOME : wide, room - taken - around);
    window.show("place", placeTree(app, choosing()));
    const goal = !center.isAlone() && goalTree(app, wide);
    const composer = navigation.center.hasInput() && composerTree(app, { computer: navigation.computer(), ways: navigation.ways(), hint: navigation.placeholder() || undefined, quoted: navigation.quoting.now(), over: asked ? questionTree(app, asked) : telling && tellingTree(telling), written: field.text(), words: drawer.items.length && !small?.place ? drawer : undefined, waiting: queue, far, away: left.focused || chats.focused, wide: isHome ? HOME : wide, tall: isHome });
    const conversation = (room) => [goal, isHome ? startTree(navigation.greeting, composer) : [!shownView && center.beside(), shownView ? app.part("the center", () => center.tree(shownView, room, moves())) : threadTree({ ...inMessages(), isOpenRow: Boolean(center.beside()) }, messages.map((one) => ({ ...one, waiting: queue.some(({ id }) => id === one.id) })), { busyWith: work.busyWith, wide, picked: navigation.picked(), chosen: navigation.center.chosen(), ...drawn.how(), far, top: goal ? 84 : 52, edits, opened: navigation.opened }), composer]];
    const listing = (width) => placesRows(app, shift, navigation.sidebar("column", true), width);
    window.show("said", settings.isOpen() ? undefined : col({ key: "said", grow: 1, basis: 0, wide: true }, column ? withColumn(column.id, { isOpen: column.isBeside, width: edges.width("column"), room, draw: conversation, inside: () => listing(taken), corner: (!state.isNarrow || navigation.center.goesBack()) && listingButton(column), menu: column.isOver && listingMenu(room, listing) }) : conversation(room))); // apart, so what moves in the sidebars does not send the conversation again
    window.show("root", settings.isOpen() ? row({ key: "apart", wide: true, tall: true, clicks: true }, settings.tree(), toast(), places.toast()) : row({ key: "chat", wide: true, tall: true, middle: false },
      { t: "sides", ...places.now(), left: { open: open.left, wide: edges.width("left") + FRAME }, right: { open: open.right, wide: widthOf("right") + (isNarrow() ? 0 : FRAME), over: isNarrow() }, in: [col({ key: "centre" },
        headerTree(app, { left: open.left, right, news: navigation.news(), empty: { left: !left.groups.length, right: !chats.groups.length }, center: shownView, naming: naming.at("header"), filters: center.bar(shownView?.view, room), search: searchTree(app, drawer, { seeking: isSearch() ? small : undefined, notice: state.notice, written: window.field(SEARCH).text, keys: keysOf("search"), room }) }),
        part("said")),
      open.right && !right && col({ key: "behind", pin: [0, 0, 0, 0], do: ["side", "right"] }), // not a modal, which would take the keys from the field
      ...sides.trees()].filter(Boolean) },
      toast(), places.toast()));
    drawOver();
    const formats = !menu.isOpen() && !form.isOpen() && (format.hasSelected() || (writer.hasKeys() && window.hasRubric)) ? FORMAT_KEYS : {};
    keys.update(menu.isOpen() ? menu.keys : form.isOpen() ? form.keys() : stickers.isOpen() ? stickers.keys() : small || ((edits.isOpen() || writer.hasKeys()) && !isLog) || naming.isOpen() ? {} : settings.isOpen() ? settings.keys() : undefined, field.text() && !navigation.center.hasKeys() ? {} : { ...(asked && questionKeys(asked)), ...((shownView || navigation.center.hasKeys()) && center.keys()), ...(open.right && isNarrow() && { escape: ["side", "right"] }) }, formats, isFree());
    const bar = barOf(navigation.shortcuts, settings.isWaiting(), Object.keys(formats));
    if (JSON.stringify(bar) !== JSON.stringify(shownBar)) window.send({ menu: shownBar = bar });
    follow();
    if (focus !== undefined) window.send({ focus }); // the last one, when what has it is there and nothing is over it
    focus = undefined;
  }

  /** What the arrows choose is always seen. */
  function follow() {
    const { chosen: at } = navigation.drawer();
    const asked = navigation.question.shown();
    const answer = asked?.choices[asked.chosen]?.number;
    const next = at >= 0 ? `word ${at}` : String(center.seen() ?? (answer ? `answer ${answer}` : "")).replace("message", navigation.center.shown() ? "part" : "message");
    const [, kind, which] = /^(heading|block) (\S+)$/.exec(next) ?? [];
    const page = navigation.center.shown()?.page;
    const isWritten = kind && page?.mode !== "preview" && writer.isReady();
    if (found !== navigation.center.found()) window.send({ center: `around ${next}` });
    else if (next !== reached && next) window.send(!isWritten ? { [kind ? "top" : "reveal"]: next } : kind === "heading" ? { heading: Number(which) } : { line: (blockOf(writer.text(), which) ?? blockOf(page.body.text, which))?.at });
    [reached, found] = [next, navigation.center.found()];
    const agent = state.only ?? "all";
    if (agent !== only) window.send({ reveal: `agent ${only = agent}` });
    for (const [i, row] of [menu.seen(), center.titleRow(), form.seen()].entries()) {
      if (row && row !== rows[i]) window.send({ reveal: row });
      rows[i] = row;
    }
    const focused = navigation.focused();
    const row = focused?.rows[focused.chosen];
    const key = row && !row.naming ? row.apart === "part" ? row.id : keyOf(row) : undefined;
    if (key && key !== stop) window.send({ reveal: key });
    stop = key;
  }

  const choosing = () => ({ small, written: window.field("find").text, bar: breadth });

  /** What changes each second, apart from the rest. */
  function drawClocks() {
    window.show("work", workTree(app.work(channel), app.now()));
    window.show("machines", machineTree(navigation.computer(), choosing()));
    if (!settings.isOpen()) drawSides().trees();
  }

  function redraw() {
    if (queued || closed) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      if (!closed) draw();
    });
  }

  function attach(making) {
    attaching = attaching.then(async () => {
      try {
        field.replace("", await making());
      } catch (error) { state.notice = error.message; }
      redraw();
    });
  }

  async function send() {
    if (navigation.press("enter")) return;
    const { channel: from, to } = state;
    const changed = edits.now();
    state.notice = "";
    await attaching; // an image that is on its way goes too
    await drawn.toEnd(); // before what follows, which looks at where the person is
    if (closed || state.channel !== from || state.to !== to || edits.now() !== changed || navigation.asking() || state.notice) return; // what is written was for something else, or its image failed, and it is not the secret
    const words = field.text().trim();
    keys.remember(words);
    field.set("");
    navigation.submit(words);
  }

  /** The options of a row, or of the channel that is open. What is inside is seen with a button of its own. */
  function openOptions(id, where, place) {
    const known = app.places().find((one) => one.id === id);
    if (String(id).startsWith("part ")) return menu.open(navigation.parts.titleOf(id.slice(5)), () => places.imaged(navigation.options(where, id)), place);
    const rename = () => actions.rename(id);
    const groups = () => (where ? navigation.options(where, id) : optionsHere(navigation.options(undefined, id), { name: known.name, views: app.views(), rename: app.can("member") ? rename : undefined })).map((group) => group.filter(({ is }) => is !== "inside").map((option) => where && option.is === "rename" ? { ...option, key: "⌃R" } : option)).filter((group) => group.length);
    if (known) navigation.changes.ask(navigation.changes.placeOf(known)); // they are one more option when they come
    menu.open("", groups, place);
  }

  /** The ones of a row of the center, or without one of the channel on the screen. */
  function openHere(row) {
    if (row !== undefined) openOptions(row, "center", { key: `row ${row}`, align: "start" });
    else if (app.placeName(state.channel)) openOptions(state.channel, undefined, { key: "channel options", align: "start" });
  }

  /** Who goes to the channel where they are sees its end. */
  const again = (id) => { if (id === state.channel) window.send({ end: `thread ${id}` }); };

  const retitle = createRetitle();

  const actions = {
    rename: (id) => naming.ask({ at: "header", ...renameOf(app, id, navigation.edit) }),
    retitle: (id) => retitle(id, navigation.center.shown().page.mode !== "preview") ? naming.ask({ at: "page title", ...renameOf(app, id, navigation.edit) }) : redraw(),
    row(id, where) {
      again(id);
      navigation.click(where, id);
    },
    /** A click on the title of a part. */
    part: (id) => navigation.click(SIDES.find((where) => navigation.parts.now()[where].flat().includes(id)), `part ${id}`),
    undo: places.undo,
    door: (where) => menu.open("", () => [...places.imaged(navigation.parts.door(where)), [{ title: "Settings", image: "sliders", run: () => settings.open() }]], { key: `door ${where}`, align: where === "left" ? "start" : "end" }),
    options: (id, key, where) => openOptions(id, where, { key, align: "start" }),
    menu: (...what) => {
      if (["pick", "enter"].includes(what[0])) reached = undefined; // as center below: what it chooses can be chosen already
      menu.act(...what);
    },
    naming: (what) => naming[what](),
    unfold: (id) => navigation.unfold(navigation.sideOf(id), id),
    grow: navigation.grow,
    seek(start, at) {
      from = at;
      navigation.seek(start ?? undefined);
    },
    step: (by) => navigation.type(window.field(finding()).text, by),
    near(i) {
      reached = `word ${i}`; // it is seen already
      navigation.near(i);
    },
    found: () => navigation.finish(window.field(finding()).text),
    leave: () => navigation.leave(),
    unpiece: (at) => navigation.drop(at),
    complete: () => navigation.complete() || navigation.type(window.field(finding()).text, 1), // without an operator to complete, Tab goes down
    name: () => navigation.finish(window.field("naming").text),
    unname: () => navigation.leave(),
    word: (i) => navigation.pick(i),
    go(id) {
      again(id);
      navigation.open(id);
    },
    view: navigation.openView,
    home: navigation.home,
    adds: () => navigation.askPage(),
    settings: () => settings.open(),
    set: (...what) => settings.act(...what),
    form: (...what) => form.act(...what),
    format: (...what) => format.act(...what),
    read: (...what) => center.act("read", ...what),
    edit(what, id) {
      if (what === "start" && (center.isAlone() || settings.isOpen() || form.isOpen() || menu.isOpen())) return; // the message is not on the screen
      const message = what !== "start" ? id : app.messages(channel).findLast((one) => (id === undefined ? one.author === state.person && !one.waiting : one.id === id) && canEdit(one));
      if (message || what !== "start") edits.act(what, message);
    },
    /** Of a page: a key that its field does not get, or what a button does. */
    [NOTE](what, value) {
      if (what === "complete") writing.complete(value);
      else if (what === "follow") writing.follow(value, actions.open);
      else if (!writing.press(value) && value === "escape") focus = "";
    },
    me: () => menu.open("", () => [...own.groups(), [{ title: "Log out", image: "log-out", run: app.quit }]], { key: "me", side: "top" }),
    host: () => app.computer().host ? navigation.chooseHost() : menu.open(app.computer().lines.join("\n"), () => [], { key: "host", side: "top" }),
    enter: (where) => navigation.enter(where),
    only(path) {
      navigation.choose("right", path || undefined);
      navigation.close();
    },
    ...shift.does,
    halt: (id) => navigation.edit("DELETE /channels/:channel/turn", { channel: id }),
    opened: (id, to) => navigation.pressOpened({ id, channel: to }),
    turn: navigation.turnOpened,
    ask: (i) => navigation.question.pick(i),
    tell: (i) => navigation.telling.pick(i),
    center: (...what) => {
      reached = undefined; // so a heading that was already chosen is gone to again
      center.act(...what);
    },
    column: navigation.turnColumn,
    side(where) {
      const was = isSeen(where);
      if (where === "right" && isNarrow()) over = !was;
      else state.hidden[where] = was;
      if (was) navigation.close();
    },
    stop: () => app.work(channel) && navigation.edit("DELETE /channels/:channel/turn", { channel }),
    before: () => drawn.more(false), after: () => drawn.more(true),
    say: (words) => navigation.submit(words),
    /** Quotes a message, or answers it in a thread. */
    answer(id, key) {
      navigation.center.run(`message ${id}`, key);
      focus = "draft";
    },
    unquote: () => navigation.quoting.leave(),
    find: (id, where) => navigation.find({ id, channel: where }),
    async take(id, edits) {
      const words = await navigation.takeBack(id, edits);
      if (!edits) navigation.quoting.leave();
      else if (words) field.set([words, field.text()].filter(Boolean).join("\n"));
    },
    send,
    stickers: (...what) => stickers.act(...what),
    add: () => menu.open("", () => [navigation.additions().map((one) => ({ ...one, key: one.key && signs(one.key) }))], { key: "add", side: "top" }),
    images: () => window.send({ pick: { title: "Attach images", do: ["attach"] } }),
    "center message": (id) => window.send({ center: `around message ${id}` }),
    end: drawn.toEnd,
    page: (by) => window.send({ page: `thread ${channel}`, by }),
    press(key) {
      const where = ["left", "right"].find((side) => navigation.sidebar(side).focused);
      const { rows = [], chosen } = where ? navigation.sidebar(where) : {};
      const row = rows[chosen];
      if (navigation.shortcuts.read(key)) {
        if (!isFree()) return;
        if (["ctrl+k", "ctrl+g"].includes(navigation.shortcuts.read(key))) settings.act("leave"); // they are of the chat
      } else if (row?.apart === "me" && ["enter", "space", "right"].includes(key)) {
        navigation.close();
        return actions.me();
      } else if (key === "ctrl+o" && where) {
        if (row && ["part", "favorite", undefined].includes(row.apart) && !(row.empty && row.does)) openOptions(row.id, where, { key: row.apart === "part" ? row.id : keyOf(row) });
        return;
      }
      keys.press(key);
    },
    open: (link) => isAddress(link) && window.send({ open: link }),
    copy: (words) => navigation.copy(words, copier),
    focus: (key) => window.send({ focus: key }),
    /** A notification that was clicked. */
    told(id) {
      window.send({ front: true });
      if (form.isOpen()) return; // what is typed next is for it, and it can be a secret
      if (settings.isWriting()) return void (state.notice = "Save what you wrote here, or leave it as it was, and then click on the notification again");
      settings.act("leave");
      navigation.open(id);
    },
    quiet: () => { state.notice = ""; },
    retry: () => app.retry(),
  };

  /** A code of a message or a page, whose button says for a moment that it did it. */
  async function copyCode(button, words) {
    if (!await navigation.copy(words, copier)) return;
    state.copied = button;
    redraw();
    setTimeout(() => {
      if (state.copied === button) state.copied = undefined;
      redraw();
    }, 2_000);
  }

  function changePicture(name, path) {
    try { navigation.center.setPicture(name, images.read(path)); } catch ({ message }) { state.notice = message; }
  }

  /** What brings more than its name. */
  function takeMore({ act: [name, , words, where], x, y, files, data, far: isFar, ...more }, id) {
    if (name === "options" && x !== undefined) openOptions(id, where, { x, y });
    else if (name === "attach" && files?.length) attach(() => images.attach(files));
    else if (name === "sticker" && files?.length) stickers.make(files);
    else if (name === "picture" && files?.length) changePicture(id, files[0]);
    else if (name === "copy" && more.texts) navigation.copy(selectedText(inMessages(), more, app.messages(channel)), copier);
    else if (name === "write") {
      navigation.center.rest();
      field.replace("", id);
      focus = "draft"; // what was selected left it without the keys
    } else if (name === "paste") attach(() => images.paste(data));
    else if (name === "width") edges.pull(id, more);
    else if (name === "shade") settings.shades.pull(more);
    else if (name === "preview") previews.ask(id);
    else if (name === "code") void copyCode(id, words);
    else if (name === "scrolled") far = Boolean(isFar);
    else return false;
    return true;
  }

  /** Doing anything else while the name is written saves it. */
  function keepName() {
    void naming.finish();
    naming.leave();
  }

  function hear(said, isFocused) {
    focused = isFocused !== false;
    if (said.rubric === false) modes.splice(0, modes.length, ...modesHere()); // the program can say it when the navigation has the list already
    if (small?.place && said.typed === finding()) navigation.type(said.text);
    if (said.asks) void previews.answer(said.asks);
    if (said.format) format.hear(said.format);
    if (said.typed === NOTE) writing.wrote();
    if (said.within !== undefined) writer.keys(said.within);
    if (said.typed === "draft") {
      keepName();
      keys.wrote();
      navigation.center.rest();
      navigation.press("typed");
    }
    const [name, ...given] = said.act ?? [];
    if (name && !places.hear(said) && !takeMore(said, given[0]) && Object.hasOwn(actions, name)) {
      if (!["press", "near", "early", "before", "after", "naming", "read"].includes(name)) keepName();
      if (!["press", "center", "near", "early", "before", "after", "read"].includes(name)) navigation.center.forget(); // the rest are clicks
      actions[name](...given);
    }
    redraw();
  }

  const clock = setInterval(() => {
    if (isMoving()) return;
    drawClocks();
    if (center.isLive()) redraw();
  }, 500);

  /** What the agents do while a part is carried is drawn when it is in its place. */
  app.onChange = () => { if (!isMoving()) redraw(); };
  app.onStartOver = () => {
    for (const one of [form.close, edits.leave, writing.leave, naming.leave, stickers.leave]) one();
    settings.act("leave");
    field.set("");
  };
  app.onNotify = ({ channel: id, title, text }) => window.send({ notify: { id: String(id), title, text } });
  window.show("over");
  draw();

  return {
    hear,
    close() {
      closed = true;
      for (const one of [places.close, form.close, edits.leave, writing.leave]) one(); // what is written and not saved is of this person
      if (settings.isOpen()) settings.act("leave");
      clearInterval(clock);
      app.onChange = app.onSettings = app.onNotify = app.onStartOver = () => {};
      window.send({ menu: [], keys: {} });
    },
  };
}
