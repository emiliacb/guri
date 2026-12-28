/** What is seen after the login: it draws the window again when something changes, and does what the person asks for. */
import { LINK, MODES, canEdit, createNavigation, createWork, createWriting, embeddedImages, embedsOf, isAddress, optionsHere, pagesOf, pagesPath, renameOf, threadOf } from "guri/ui";
import { accountForm } from "./account.js";
import { createCenter, withAbout } from "./center.js";
import { titled } from "./views.js";
import { composerTree } from "./composer.js";
import { createEdges } from "./edges.js";
import { createEdits } from "./edits.js";
import { CORNER, FLOATING, act, button, col, icon, part, row, text } from "./elements.js";
import { finderTree, listTree } from "./finder.js";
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
import { questionKeys, questionTree } from "./questions.js";
import { HOME, recentTree, underTop } from "./recent.js";
import { keyOf } from "./rows.js";
import { createSettings } from "./settings.js";
import { DRAWER, sideTree } from "./sides.js";
import { headColumn, pageKey } from "./pages.js";
import { createShift } from "./shift.js";
import { createStickers } from "./stickers.js";
import { PAGE, WIDE, machinesTree, threadTree, workTree } from "./thread.js";
import { NOTE, createWriter } from "./writer.js";

const MOVES_MS = 200; // what motion.rs says that the slowest line of a list takes
const ASKED_MS = 1000; // a board that opens shows what it had, until it has what it asked for
const LEAST = 420; // how wide a conversation is, also where that is not enough room for it
const AROUND = 40; // what it has at its sides
const NARROW = 1100; // of the window, below which the right sidebar is over the conversation, as in the page

/**
 * @param {{ app: any, window: any, image: (path: string) => string, saveDownload: (file: any) => Promise<string>, address: { url: string, unix?: string }, saved: any, save: (changes: any) => void }} options
 * @returns {{ hear: (said: any, focused: boolean) => void, close: () => void }}
 */
export function createChat({ app, window, image, saveDownload, address, saved, save, addWorkspace, leaveWorkspace }) {
  const { state } = app;
  const field = {
    text: () => window.field("draft").text,
    before: () => window.field("draft").text.slice(0, window.field("draft").before),
    completes: () => window.hasRubric,
    set: (words) => window.write("draft", words),
    /** Puts a word where there was the start of one, or where the cursor is. */
    replace(typed, word) {
      const { text: all, before } = window.field("draft");
      const start = all.slice(0, before - typed.length) + (/^@.*\S$/.test(word) ? `${word} ` : word);
      window.write("draft", start + all.slice(before), start.length);
    },
  };
  const copier = (words) => window.send({ copy: words });
  const modesHere = () => MODES.filter(({ name }) => window.hasRubric || name !== "live");
  const modes = modesHere();
  const navigation = createNavigation({ app, field, cards, copier, opens: () => (address) => address && window.send({ open: address }), keeps: saveDownload, redraw, main: "cmd", keys: "browser", modes, showsHalf: true, menu: openHere, hide: () => { if (!settings.isOpen()) actions.side("left"); }, widen: (...what) => edges.widen(...what), openSettings: (section) => settings.open(section),
    form: ({ title, fields, save }) => form.open({ name: "view", title: titled(title), label: "Save", fields: fields.map((field) => ({ ...field, type: "write" })), save }), told: (did) => places.told(did) });
  const work = createWork(app, redraw);
  const previews = createWindowPreviews({ app, window, redraw });
  const inMessages = () => ({ ...app, previews: previews.inMessages, ...(pagesPath(app) && { pages: () => pagesOf(app), embeds: embedsOf(app) }) });
  const edges = createEdges({ window, saved, save });
  const images = createImages(app, window, address, image);
  const keys = createKeys({ app, navigation, field, window });
  const menu = createMenu({ redraw, focus(key) { focus = key; } });
  const shift = createShift(navigation);
  const places = createPlaces({ parts: () => navigation.parts, menu, redraw, seen, favoriteAt: shift.favoriteAt });
  const isMoving = () => places.areMoving() || shift.isCarrying();
  const form = createForm({ window, redraw, menu, focus(key) { focus = key; } });
  const settings = createSettings({ app, window, form, menu, shortcuts: navigation.shortcuts, redraw, focus(key) { focus = key; } });
  const stickers = createStickers({ app, window, form, send(words) {
    window.send({ end: `thread ${channel}` });
    navigation.sendSticker(words);
  }, remove: navigation.removeSticker });
  const edits = createEdits({ app, window, redraw, focus(key) { focus = key; }, center: navigation.center });
  const naming = createNaming({ window, redraw, focus(key) { focus = key; } });
  const writer = createWriter({ window, focus(key) { focus = key; }, within: () => pageKey(state.channel) });
  const format = createFormat({ window, menu, writer, focus(key) { focus = key; } });
  const writing = createWriting({ app, center: navigation.center, field: writer, redraw });
  const center = createCenter({ app, window, navigation, menu, form, format, edits, writing, naming, previews, redraw, saved, save });
  let focused = true;
  let queued = false;
  let closed = false;
  let size = PAGE; // how many messages are drawn
  let far = false; // the end of the conversation is not seen
  let channel; // the one on the screen
  let place; // the view that is in the center
  let isLog = false; // whether it is what was changed, over something that can be half written
  let small; // the field that is open over the others, or in a row
  let turn; // how many times what is in it was written from here
  let isWhole; // whether it was opened as the whole search, before something was written in it
  let from; // the key of what the field to find a channel opens next to
  let focus; // the field that gets the keys after the next draw, or none if it is empty
  let shownBar;
  let shownTitle;
  let reached; // what the arrows chose the last time
  let found = navigation.center.found();
  let only = "all"; // the agent whose work is seen
  const rows = []; // the ones of a long menu and of the titles of a page that were asked to be seen
  let stop; // the row of a sidebar that the arrows chose the last time
  let attaching = Promise.resolve();
  let list = ""; // which lists the sidebars and the board have
  let lines = ""; // what is in them, in its order
  let changed = 0; // when that changed in the same lists. Only then their lines go to their place, and not because the window or a text is different
  let board; // the view in the center
  let opened = 0; // since when
  let over = false; // whether the right sidebar is over the conversation, when it does not fit beside it

  state.hidden ??= {}; // the sidebars that are not seen

  /** Shows a sidebar that was hidden. */
  function seen(where) {
    if (where === "right" && isNarrow()) over = true;
    else state.hidden[where] = false;
  }

  const arranges = { title: "Sidebars", image: "sliders", run: () => places.act("open") };

  const isNarrow = () => window.width < NARROW;
  /** What the person presses for a shortcut, as it is read. */
  const keysOf = (name) => signs(navigation.shortcuts.textOf(pressedFor(navigation.shortcuts, name)));
  /** Whether the shortcuts work: nothing that waits for an answer is open, and no field would lose what is written in it. */
  const isFree = () => !menu.isOpen() && !form.isOpen() && !edits.isOpen() && !naming.isOpen() && !settings.isWriting() && !settings.isWaiting() && (navigation.small() ? navigation.small().place && !navigation.small().list : true);

  function cards() {
    return navigation.opened(threadOf(app.messages(state.channel), false)).slice(-size).flatMap(({ line, rows }) => line ? [line, ...rows] : []);
  }

  function toast() {
    const words = (!app.link && state.notice) || navigation.done();
    if (!words || navigation.small()?.place) return undefined;
    return row({ key: "notice", pin: [60, 0, null, 0], center: true, enter: "notice" }, row({ key: "toast", w: 400, pl: 14, pr: 9, py: 11, gap: 9, radius: CORNER.large, middle: false, fill: "raised", border: "line", shadow: FLOATING, role: "status", label: words },
      !state.notice && row({ pt: 1 }, icon("check", { color: "good" })), text(words, { size: 13.5, wrap: true, grow: 1, basis: 0, shrink: true }), row({ h: 20 }, act("x", "Close", ["quiet"]))));
  }

  /** The line that says that there is no gateway, over everything, so nothing moves. */
  const awayTree = () => row({ key: "away", pin: [60, 0, null, 0], center: true }, row({ pl: 14, pr: app.link === "lost" ? 6 : 14, h: 36, gap: 12, radius: CORNER.large, fill: "raised", border: "line", shadow: FLOATING, role: "status", label: LINK[app.link] },
    text(LINK[app.link], { size: 13.5, color: "quiet" }), app.link === "lost" && button("Retry", ["retry"], "", { small: true })));

  /** Before the trees, because the field is born with the first one that has it. */
  function followSmall() {
    const now = navigation.small();
    if (now === small && now?.turn === turn) return;
    turn = now?.turn;
    if (now && now === small) return void window.write("find", now.start);
    window.forget("find", "naming");
    isWhole = Boolean(now) && !now.start && !now.over;
    if (now) window.write(now.place ? "find" : "naming", now.start);
    focus = now ? now.place ? "find" : "naming" : focus ?? "draft"; // what closed it can have opened a menu
    small = now;
    if (!now) from = undefined;
  }

  function drawOver() {
    if (navigation.asking() && form.name() !== "account") form.open(accountForm(navigation));
    const over = form.isOpen() ? form.tree(navigation.done() === "copied") : small?.list ? listTree(navigation.drawer(), small) : small?.place ? finderTree(app, navigation.drawer(), small, from ?? (isWhole ? "search" : center.isAlone() ? "header" : "place"), state.notice, window.field("find").text) : undefined;
    window.show("over", col({ pin: [0, 0, 0, 0] }, over, stickers.isOpen() && stickers.tree(), format.shortBar(), places.isOpen() && places.tree(), menu.isOpen() && menu.tree(), app.link && awayTree())); // always there, or what closes would have nowhere to do it
  }

  /** The one that has the keys is always seen. */
  const isSeen = (where) => navigation.sidebar(where).focused || navigation.sidebar(where).asks || (where === "right" && isNarrow() ? over : !state.hidden[where]);

  const moves = () => performance.now() < changed + MOVES_MS;

  const SIDES = ["left", "right"];
  const widthOf = (where) => where === "right" && isNarrow() ? DRAWER : edges.width(where);
  /** Both sidebars, also the ones that are not seen while the mouse has a part that can go there. */
  function drawSides() {
    const drawn = { asked: Object.fromEntries(SIDES.map((where) => [where, isSeen(where) || Boolean(places.hand())])) };
    for (const where of SIDES) drawn[where] = navigation.sidebar(where, drawn.asked[where]);
    drawn.open = Object.fromEntries(SIDES.map((where) => [where, isSeen(where) && drawn[where].groups.length > 0]));
    drawn.trees = () => SIDES.map((where) => (drawn.open[where] || places.hand()) && sideTree(app, where, drawn[where], { width: widthOf(where), over: where === "right" && isNarrow(), moves: moves(), shift, isMenu: menu.isAt("me"), show: window.show, isList: (id) => navigation.parts.all().some((one) => one.id === id && one.list) }));
    return drawn;
  }

  function draw() {
    const shownView = center.now();
    app.look(focused && !settings.isOpen() && !center.isAlone());
    if (isLog !== (shownView?.view.kind === "log")) {
      isLog = !isLog;
      focus = edits.isOpen() && !isLog ? "edit" : "draft";
    }
    const title = shownView && shownView.view.kind !== "pages" ? shownView.title : app.titleOf(state.channel) || "guri";
    if (title !== shownTitle) window.send({ title: shownTitle = title });
    if (channel !== state.channel || (!isLog && place !== shownView?.path)) {
      [channel, place, size, far] = [state.channel, shownView?.path, PAGE, false];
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
    if (found !== navigation.center.found()) size = Math.max(size, messages.length - messages.findIndex(({ id }) => `message ${id}` === navigation.center.chosen()) + 1);
    const shown = messages.slice(-size);
    const queue = work.queued(channel).filter((one) => !edits.isOn(one)); // the one that is being changed is where it is written
    const sides = drawSides();
    const { left, right: chats, open } = sides;
    const right = open.right && !isNarrow();
    const asked = center.isAlone() ? undefined : navigation.question.shown();
    const drawer = navigation.drawer();
    if (pagesPath(app)) previews.completeLinks();
    previews.update();
    images.want([...shown.flatMap(({ content }) => [...Object.keys(content.images ?? {}), content.sticker]), ...embeddedImages(app), ...app.agents().map(({ picture }) => picture), ...drawer.items.map(({ sticker }) => sticker), ...stickers.files(), ...(shownView?.view.columns ?? []).flatMap(({ cards }) => cards.map(({ image }) => image?.name))].filter(Boolean));
    const all = [left, chats].flatMap(({ groups }) => groups);
    const lists = JSON.stringify([channel, shownView?.path, shownView?.view.filters?.key, state.only, all.map(({ ids, front, folded }) => [ids, front, folded])]);
    const order = JSON.stringify([all.map(({ rows }) => rows.map(({ id, part, naming }) => naming ? "" : [id, part])), shownView?.view.columns?.map(({ cards }) => cards.map(({ id }) => id))]);
    if (shownView?.path !== board) [board, opened] = [shownView?.path, performance.now()];
    if (order !== lines) [lines, changed] = [order, lists === list && (!board || performance.now() > opened + ASKED_MS) ? performance.now() : 0];
    list = lists;
    edges.follow({ left: open.left, right });
    drawClocks();
    const room = window.width - (open.left ? edges.width("left") : 0) - (right ? edges.width("right") : 0);
    const wide = Math.max(LEAST, Math.min(WIDE, window.width - AROUND - (isNarrow() ? 0 : widthOf("right")) - widthOf("left"))); // as with both sidebars, so its lines stay while one comes or goes
    const goal = !center.isAlone() && goalTree(app, wide);
    const isHome = !shownView && channel === null;
    const composer = navigation.center.hasInput() && composerTree(app, { ways: navigation.ways(), hint: navigation.placeholder() || undefined, quoted: navigation.quoting.now(), over: asked && questionTree(app, asked), written: field.text(), words: drawer.items.length && !small?.place ? drawer : undefined, waiting: queue, far, away: left.focused || chats.focused, wide: isHome ? HOME : wide, tall: isHome });
    window.show("said", settings.isOpen() ? undefined : col({ key: "said", grow: 1, basis: 0, wide: true }, goal, isHome ? underTop(composer, recentTree(app, navigation.recent(), navigation.picked())) : withAbout([shownView ? center.tree(shownView, room, moves()) : threadTree({ ...inMessages(), isOpenRow: Boolean(center.beside()) }, messages.map((one) => ({ ...one, waiting: queue.some(({ id }) => id === one.id) })), { busyWith: work.busyWith, wide, picked: navigation.picked(), chosen: navigation.center.chosen(), size, far, top: goal ? 84 : 52, edits, opened: navigation.opened }), composer], !shownView && center.beside(isNarrow()), isNarrow()))); // apart, so what moves in the sidebars does not send the conversation again
    window.show("root", settings.isOpen() ? row({ key: "apart", wide: true, tall: true, clicks: true }, settings.tree(), toast(), places.toast()) : row({ key: "chat", wide: true, tall: true, middle: false },
      { t: "sides", ...places.now(), ...(shownView?.view.kind === "pages" ? { column: headColumn(room, center.listed(shownView.view, room)), words: 0 } : !shownView && !isHome && { column: wide }), left: { open: open.left, wide: edges.width("left") }, right: { open: open.right, wide: widthOf("right"), over: isNarrow() }, in: [col({ key: "centre" },
        headerTree(app, { left: open.left, right, news: navigation.news(), empty: { left: !left.groups.length, right: !chats.groups.length }, center: shownView, naming: naming.at("header"), filters: center.bar(shownView?.view, room), search: keysOf("search"), room }),
        part("said")),
      open.right && !right && col({ key: "behind", pin: [0, 0, 0, 0], do: ["side", "right"] }), // not a modal, which would take the keys from the field
      ...sides.trees()].filter(Boolean) },
      toast(), places.toast()));
    drawOver();
    const formats = !menu.isOpen() && !form.isOpen() && (format.hasSelected() || (writer.hasKeys() && window.hasRubric)) ? FORMAT_KEYS : {};
    keys.update(menu.isOpen() ? menu.keys : places.isOpen() ? places.keys : form.isOpen() ? form.keys() : stickers.isOpen() ? stickers.keys() : small || ((edits.isOpen() || writer.hasKeys()) && !isLog) || naming.isOpen() ? {} : settings.isOpen() ? settings.keys() : undefined, field.text() && !navigation.center.hasKeys() ? {} : { ...(asked && questionKeys(asked)), ...((shownView || navigation.center.hasKeys()) && center.keys()), ...(open.right && isNarrow() && { escape: ["side", "right"] }) }, formats, isFree());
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
    const picked = state.channel === null && navigation.picked();
    const next = at >= 0 ? `word ${at}` : picked ? `talk ${picked}` : String(center.seen() ?? (answer ? `answer ${answer}` : "")).replace("message", navigation.center.shown() ? "part" : "message");
    const [, heading] = /^heading (\d+)$/.exec(next) ?? [];
    const isWritten = navigation.center.shown()?.page?.mode !== "preview" && writer.isReady();
    if (found !== navigation.center.found()) window.send({ center: `around ${next}` });
    else if (next !== reached && next) window.send(heading && isWritten ? { heading: Number(heading) } : { [heading ? "top" : "reveal"]: next });
    [reached, found] = [next, navigation.center.found()];
    const agent = state.only ?? "all";
    if (agent !== only) window.send({ reveal: `agent ${only = agent}` });
    for (const [i, row] of [menu.seen(), center.titleRow()].entries()) {
      if (row && row !== rows[i]) window.send({ reveal: row });
      rows[i] = row;
    }
    const focused = SIDES.map((where) => navigation.sidebar(where)).find((one) => one.focused);
    const row = focused?.rows[focused.chosen];
    const key = row && !row.naming ? row.apart === "part" ? row.id : keyOf(row) : undefined;
    if (key && key !== stop) window.send({ reveal: key });
    stop = key;
  }

  /** What changes each second, apart from the rest. */
  function drawClocks() {
    window.show("work", workTree(app.work(channel), work.lasts(channel)));
    window.show("machines", machinesTree(app));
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
    if (state.channel !== from || state.to !== to || edits.now() !== changed || navigation.asking() || state.notice) return; // what is written was for something else, or its image failed, and it is not the secret
    const words = field.text().trim();
    keys.remember(words);
    field.set("");
    window.send({ end: `thread ${channel}` });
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

  /** The ones of the channel on the screen. */
  function openHere() {
    if (app.placeName(state.channel)) openOptions(state.channel, undefined, { key: "channel options", align: "start" });
  }

  /** Who goes to the channel where they are sees its end. */
  const again = (id) => { if (id === state.channel) window.send({ end: `thread ${id}` }); };

  const actions = {
    rename: (id) => naming.ask({ at: "header", ...renameOf(app, id, navigation.edit) }),
    retitle: (id) => naming.ask({ at: "page title", ...renameOf(app, id, navigation.edit) }),
    row(id, where) {
      again(id);
      navigation.click(where, id);
    },
    /** A click on the title of a part. */
    part: (id) => navigation.click(SIDES.find((where) => navigation.parts.now()[where].flat().includes(id)), `part ${id}`),
    undo: places.undo,
    sidebars: (...what) => places.act(...what),
    door: (where) => menu.open("", () => places.imaged([navigation.parts.door(where).flat().toSpliced(-1, 0, arranges)]), { key: `door ${where}`, align: where === "left" ? "start" : "end" }),
    options: (id, key, where) => openOptions(id, where, { key, align: "start" }),
    menu: (...what) => {
      if (["pick", "enter"].includes(what[0])) reached = undefined; // as center below: what it chooses can be chosen already
      menu.act(...what);
    },
    naming: (what) => naming[what](),
    unfold: (id) => navigation.unfold(SIDES.find((where) => navigation.sidebar(where).rows.some((row) => row.id === id)), id),
    grow: navigation.grow,
    seek(start, at) {
      from = at;
      navigation.seek(start ?? undefined);
    },
    step: (by) => navigation.type(window.field("find").text, by),
    near(i) {
      reached = `word ${i}`; // it is seen already
      navigation.near(i);
    },
    found: () => navigation.finish(window.field("find").text),
    leave: () => navigation.leave(),
    unpiece: (at) => navigation.drop(at),
    complete: () => navigation.complete() || navigation.type(window.field("find").text, 1), // without an operator to complete, Tab goes down
    name: () => navigation.finish(window.field("naming").text),
    unname: () => navigation.leave(),
    word: (i) => navigation.pick(i),
    go(id) {
      again(id);
      navigation.open(id);
    },
    home: navigation.home,
    adds: () => navigation.center.ask(),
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
      const { text: page } = navigation.center.shown().page;
      if (what === "complete") writing.complete(value);
      else if (what === "follow") writing.follow(value, actions.open);
      else if (what !== "press") writing[what](page);
      else if (!writing.press(value) && value === "escape") focus = "";
    },
    newWorkspace: () => form.open({ title: "Add a workspace", label: "Add", fields: [
      { name: "text", title: "Address", help: "Like https://guri.example.com, or the link of an invitation", type: "text" },
      { name: "person", title: "Username", help: "Your name there, which can be another one", type: "text", value: state.person },
      { name: "password", title: "Password", help: "With an invitation, the new one that you choose", type: "secret" },
    ], save: addWorkspace }),
    me: () => menu.open("", () => [[{ title: "Settings", image: "sliders", run: () => settings.open() }, arranges, { ...navigation.parts.resets, image: "reply" }], [{ title: "Add a workspace", image: "plus", run: actions.newWorkspace }, ...(leaveWorkspace() ? [{ title: "Leave this workspace", image: "x", run: () => form.open({ title: "Leave this workspace?", help: "It closes your session there and goes away from the column. Your account stays, so you can add it again.", label: "Leave", danger: true, async save() { setTimeout(leaveWorkspace()); } }) }] : [])], [{ title: "Log out", image: "log-out", run: app.quit }]], { key: "me", side: "top" }),
    host: () => menu.open("", () => [app.hosts(state.channel ?? state.to)], { key: "host", side: "top" }),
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
    center: (...what) => {
      reached = undefined; // so a heading that was already chosen is gone to again
      center.act(...what);
    },
    side(where) {
      const was = isSeen(where);
      if (where === "right" && isNarrow()) over = !was;
      else state.hidden[where] = was;
      if (was) navigation.close();
    },
    stop: () => app.work(channel) && navigation.edit("DELETE /channels/:channel/turn", { channel }),
    before: () => { size += PAGE; },
    say: (words) => navigation.submit(words),
    /** Quotes a message, or answers it in a thread. */
    answer(id, key) {
      navigation.center.run(`message ${id}`, key);
      focus = "draft";
    },
    unquote: () => navigation.quoting.leave(),
    find: (id, where) => navigation.find({ id, channel: where }),
    async take(id, edits) {
      const words = await navigation.takeBack(id);
      if (!edits) navigation.quoting.leave();
      else if (words) field.set([words, field.text()].filter(Boolean).join("\n"));
    },
    send,
    stickers: (...what) => stickers.act(...what),
    add: () => menu.open("", () => [[
      { title: "Images", image: "image", key: "⇧⌘A", run: () => actions.images() },
      { title: "Stickers", image: "sticker", run: () => stickers.act("toggle") },
    ]], { key: "add", side: "top" }),
    images: () => window.send({ pick: { title: "Attach images", do: ["attach"] } }),
    "center message": (id) => window.send({ center: `around message ${id}` }),
    end: () => window.send({ end: `thread ${channel}` }),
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
        if (row && ["part", "page", "favorite", undefined].includes(row.apart) && !row.empty) openOptions(row.id, where, { key: row.apart === "part" ? row.id : keyOf(row) });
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
    else if (name === "preview") previews.ask(id);
    else if (name === "code") copyCode(id, words);
    else if (name === "scrolled") far = Boolean(isFar);
    else return false;
    return true;
  }

  /** Doing anything else while the name is written saves it. */
  function keepName() {
    naming.finish();
    naming.leave();
  }

  function hear(said, isFocused) {
    focused = isFocused !== false;
    if (said.rubric === false) modes.splice(0, modes.length, ...modesHere()); // the program can say it when the navigation has the list already
    if (said.typed === "find") navigation.type(said.text);
    if (said.asks) previews.answer(said.asks);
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
      if (!["press", "near", "early", "naming", "read"].includes(name)) keepName();
      if (!["press", "center", "near", "early", "read"].includes(name)) navigation.center.forget(); // the rest are clicks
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
      places.close();
      form.close(); // what is written and not saved is of this person
      if (settings.isOpen()) settings.act("leave");
      edits.leave();
      writing.leave();
      clearInterval(clock);
      app.onChange = app.onSettings = app.onNotify = app.onStartOver = () => {};
      window.send({ menu: [], keys: {} });
    },
  };
}
