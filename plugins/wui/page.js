/** The page: it puts its regions together, draws them again when the gateway says something, and attends the keys. It only talks to the server that gave it. */
import { EMBEDS, LINKS, createApp, createNavigation, linkText, optionsHere, pagesPath } from "/ui.js";
import { addressOf, createAddress } from "./address.js";
import { paintAvatars } from "./avatar.js";
import { createBeside } from "./beside.js";
import { createCenterPage } from "./center.js";
import { createComposer } from "./composer.js";
import { createDialogs } from "./dialog.js";
import "./drag.js";
import { createDraft } from "./draft.js";
import { createFoot } from "./foot.js";
import { followSelected } from "./format.js";
import { createEditor } from "./editor.js";
import { button, capital, element, named } from "./element.js";
import { NARROW } from "./column.js";
import { createFilters } from "./filters.js";
import { formDialog } from "./form.js";
import { createHeader } from "./header.js";
import { icon } from "./icon.js";
import { attachImages } from "./images.js";
import { openTab, saveFile } from "./leave.js";
import { enter, login } from "./login.js";
import { selectedText } from "./markdown.js";
import { imageFor, openMenu } from "./menu.js";
import { showNotifications } from "./notify.js";
import { phone } from "./phone.js";
import { createPlaces } from "./places.js";
import { createPagePreviews } from "./previews.js";
import { createQuestionCard } from "./question.js";
import { createQuotingBar } from "./quoting.js";
import { createSettings } from "./settings.js";
import { createSidebars } from "./sidebar.js";
import { createStickers } from "./stickers.js";
import { MAIN, followShortcuts } from "./shortcuts.js";
import { createSides } from "./sides.js";
import { createThread } from "./thread.js";
import { createToasts } from "./toasts.js";
import { addTooltip } from "./tooltip.js";
import { comeBack, goOut } from "./ways.js";
import { createWords } from "./words.js";
import { followWork } from "./work.js";
import { createWorkspaces } from "./workspaces.js";

const KEPT = ["channel", "to", "scroll", "draft", "unsure", "quoting", "history", "half", "answering", "token", "person", "folded", "unfolded", "only", "hidesColumn"]; // of the state, when the page is loaded again
const [chat, page, door, area] = ["chat", "page", "door", "field"].map((id) => document.getElementById(id));
const saved = JSON.parse(sessionStorage.getItem("guri") ?? "{}");
const touch = matchMedia("(pointer: coarse)");
const LEAST = 568; // pixels of the center, below which there is no room for a column and what is beside it

async function copy(text) {
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  // Over http from another computer there is no clipboard, and only a selected text can be copied.
  const had = document.activeElement;
  const selection = getSelection();
  const ranges = Array.from({ length: selection.rangeCount }, (_, i) => selection.getRangeAt(i));
  const holder = Object.assign(element("textarea", "unseen-text"), { value: text, readOnly: true });
  (had && had !== document.body ? had.parentElement : document.body).append(holder); // inside of the dialog that has the keys, or they cannot leave it
  holder.focus({ preventScroll: true });
  holder.setSelectionRange(0, text.length);
  const done = document.execCommand("copy");
  holder.remove();
  had?.focus({ preventScroll: true });
  selection.removeAllRanges();
  for (const range of ranges) selection.addRange(range);
  if (!done) throw new Error("the browser did not let it");
}
let leaving = false;

/** A page cannot close its tab, so it goes back to the door. */
function quit() {
  leaving = true; // what it kept is not saved again
  sessionStorage.clear();
  history.replaceState(null, "", location.pathname); // who logs in next can be another person
  if (!workspaces.goOn()) location.reload();
}

/** The gateway started from zero: the page starts again with only the session. */
function startOver() {
  leaving = true;
  sessionStorage.setItem("guri", JSON.stringify({ token: saved.token }));
  history.replaceState(null, "", location.pathname);
  location.reload();
}

/** Whether the person uses the keys or the mouse now: the keys do not animate anything, and only they need to see what is chosen. */
function followKeys() {
  const set = (by) => { document.documentElement.dataset.by = by; };
  addEventListener("keydown", ({ key }) => { if (!["Shift", "Control", "Alt", "Meta"].includes(key)) set("keys"); }, { capture: true });
  addEventListener("pointerdown", () => set("pointer"), { capture: true });
  set("pointer");
  return { are: () => document.documentElement.dataset.by === "keys", use: () => set("keys") };
}

/** Safari puts the keyboard of a phone over the page and moves its top out of the screen, instead of making it shorter. */
function followKeyboard() {
  const root = document.documentElement;
  const { style } = root;
  const fit = () => {
    const isBigger = visualViewport.scale > 1.01;
    root.toggleAttribute("data-bigger", isBigger);
    if (isBigger) return;
    const covers = touch.matches && innerHeight - visualViewport.height > 1;
    style.setProperty("--height", covers ? `${visualViewport.height}px` : "");
    style.setProperty("--low", covers ? "0px" : "");
    if (covers) scrollTo(0, 0);
  };
  for (const event of ["resize", "scroll"]) visualViewport.addEventListener(event, fit);
}

function openChat(app) {
  const { state } = app;
  const keys = followKeys();
  const [scroll, thread, latest, header, goal, box] = ["scroll", "thread", "latest", "header", "goal", "box"].map((id) => document.getElementById(id));
  const nodes = { left: document.getElementById("left"), right: document.getElementById("right") };
  let selecting = false; // while the mouse drags over the messages, and then they stay still
  let queued = false;
  let isLate = false; // something waits until nothing is carried
  let taken = false; // the mouse gave the keys to a sidebar, which the person does not see
  let channel; // the one on the screen
  let shown; // the address of what is on the screen, and its `channel` and `center`

  const field = createDraft(area);
  const selected = followSelected(field);
  const editor = createEditor(field, state, {
    press(key) {
      if (taken) release();
      const side = both().find((one) => one.focused());
      if (side?.row()?.apart === "me" && ["enter", " ", "right"].includes(key)) {
        navigation.close();
        nodes.left.querySelector(".me").click();
        return true;
      }
      if (key === "escape" && sides.close()) {
        redraw();
        return true;
      }
      if (!side && (key === "enter" || (key === "e" && navigation.center.takesLetters())) && changeChosen()) return true;
      if (key === "?" && (phone.matches || (!side && touch.matches))) { // it is only written
        if (side) release();
        return false;
      }
      return navigation.press(key);
    },
    control(key) {
      if (taken) release();
      if (key === "ctrl+x" && field.selectionStart !== field.selectionEnd) return false; // it cuts
      if (key === "ctrl+t" || key === "ctrl+x") return navigation.press(key);
      const side = both().find((one) => one.focused());
      if (key === "ctrl+o" && !side) return navigation.press(key);
      if (key !== "ctrl+o") return side && navigation.press(key);
      const row = side.chosen();
      const { x, bottom } = row?.getBoundingClientRect() ?? {};
      row?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: x + 10, clientY: bottom }));
      return true;
    },
    submit: (text) => navigation.submit(text),
    asking: () => navigation.asking(),
    paste: () => navigation.close(),
    quit: app.quit,
    page: (direction) => conversation.page(direction),
    attach: (files) => attachImages(files, async (data) => (await app.call("POST /images", { data })).text),
    write: () => composer?.update(),
    redraw,
  });
  /** After the next draw, because a dialog that closes gives the keys to the field. */
  function showOptions(row) {
    redraw();
    if (row !== undefined) return over.showMenu(row);
    setTimeout(() => (chat.querySelector(".pages .chosen .acts:not([hidden]) button") ?? header.querySelector(".more:not([hidden])"))?.click());
  }

  const both = () => [sidebars.left, sidebars.column, sidebars.right];
  const navigation = createNavigation({ app, field: editor, cards: () => conversation.cards(), copier: copy, opens: openTab, keeps: saveFile, redraw, main: MAIN, keys: "browser", showsHalf: true, hide: () => { if (!chat.hidden) sides.toggle("left"); }, widen: (...what) => sides.widen(...what), menu: showOptions, openSettings: (section) => address.go("settings", section || undefined), told,
    form: ({ title, fields, save }) => formDialog({ title: capital(title), label: "Save", fields: fields.map((field) => ({ ...field, type: field.choices ? "choice" : "write" })) }, { save: (given) => save(given).finally(redraw), copy: copied }) });

  /** What was done with the sidebars, which can be taken back for a while. */
  function told({ part, ...did }) {
    if (part) sidebars.moved(part);
    toasts.tell(did);
  }

  followShortcuts(field, navigation.shortcuts, (combination, shortcut) => {
    if (shortcut === "?" && phone.matches) return;
    if (taken) release();
    navigation.press(combination);
    if (["ctrl+k", "ctrl+g"].includes(shortcut) && !page.hidden) leave(); // they are of the chat
  });

  /** Writes the chosen message again in its place. False if it cannot be changed, or if none is chosen. */
  function changeChosen() {
    const page = navigation.center.hasKeys() && chat.querySelector(".part.chosen");
    const edit = navigation.center.hasKeys() && chat.querySelector(".message.chosen .edit:not([hidden])");
    if (!edit && !page) return false;
    navigation.center.rest();
    if (page) page.write();
    else edit.click();
    return true;
  }

  function release() {
    taken = false;
    navigation.close();
  }

  /** Gives the keys to the field of the messages, but a phone would open its keyboard with that. */
  function focusField() {
    if (!touch.matches || keys.are()) field.focus({ preventScroll: true });
  }

  const stop = () => navigation.edit("DELETE /channels/:channel/turn", { channel: state.channel });

  function goTo(from, start) {
    places.from(from);
    sides.close();
    navigation.seek(start);
  }

  /**
   * The options of a row, in the way of this page: what is inside has a button of its own, and the names are written in their place.
   * @param {any} own the sidebar `where` it is, or nothing for a channel that is on the screen, what opens the fields, `create` and `rename`, if it does not leave it to createNavigation()
   */
  function showMenu(title, id, place, from, own) {
    const isPart = String(id).startsWith("part ");
    const ways = {
      create: ({ run }) => ({ run: own.create ?? (isPart ? () => { // a drawer would be over the search
        sides.close();
        run();
      } : run) }),
      rename: ({ run }) => own.rename ? { run: own.rename } : { key: "⌃R", run },
    };
    const channel = app.places().find((one) => one.id === id);
    const options = own.where ? navigation.options(own.where, id) : optionsHere(navigation.options(undefined, id), { name: app.placeName(id), views: app.views(), ...own, rename: app.can("member") ? own.rename : undefined });
    const groups = options.map((group) => group.filter(({ is }) => is !== "inside").map((option) => ({ ...option, ...(isPart && { image: imageFor(option) }), ...ways[option.is]?.(option) }))).filter((group) => group.length);
    const menu = openMenu(title, groups, place, { from, close: () => { if (!document.activeElement?.matches(".small")) focusField(); } });
    const changes = (all) => all.flat().find(({ is }) => is === "changes");
    if (!menu || !channel || changes(options)) return;
    navigation.changes.ask(navigation.changes.placeOf(channel)).then(() => {
      const found = changes(navigation.options(own.where, id));
      if (found) menu.add(found);
    });
  }

  /** Creates a channel inside another one, or goes to the one that has that name. */
  async function add(name, above) {
    try {
      await app.visit(`${above.name}/${name}`);
    } catch (error) {
      state.notice = error.message;
      return false;
    }
    return true;
  }

  /** Of the view in the center, or else of the conversation. */
  function wanted() {
    const { path, inside, id = inside } = state.center?.path ? state.center : navigation.center.beside() ? state.beside : {};
    return path ? [path.replace("GET /", ""), ...(id === undefined ? [] : [encodeURIComponent(id)])].join("/") : addressOf(app.placeName(state.channel));
  }

  /** Goes back to the conversation from a page or a view. */
  function leave() {
    if (page.hidden && !state.center?.path) return;
    if (state.center?.path) state.center = undefined;
    if (address.here() !== wanted()) address.show(wanted());
    redraw();
  }

  /** To the start screen, also from a page. */
  function goHome() {
    navigation.home();
    sides.close();
    leave();
  }

  /** What is on the screen and the address say the same: the one that changed since the last time changes the other. */
  function followAddress() {
    const here = address.here();
    const viewAt = (name) => app.views().find(({ path }) => path === `GET /${name}`);
    const pathAt = (name) => viewAt(name)?.path ?? (navigation.parts.places().links.includes(name) ? name : undefined);
    let lost = false;
    if (here !== shown?.address) {
      const [, list, row] = here.match(/^([^/@]+)\/([^/]+)$/) ?? [];
      const path = pathAt(here);
      const id = app.places().find(({ name }) => addressOf(name) === here)?.id ?? null;
      const beside = row && viewAt(list)?.kind !== "pages" ? viewAt(list)?.path : undefined;
      lost = Boolean(here) && !path && !beside && id === null;
      if (beside) {
        const { items, loaded } = app.view(beside, true);
        if (!loaded) return void (state.center = { path: beside }); // the address stays until its rows are here
        const one = items.find((item) => String(item.id) === decodeURIComponent(row));
        if (one?.beside || one?.actions[0]?.folds) navigation.center.openRow(beside, one);
        else state.center = { path: beside };
      } else if (path) {
        state.beside = undefined;
        navigation.center.open(path);
      }
      else if (!shown) state.channel = id; // the page was loaded again: the one that was kept is only for what closes a page or a view
      else if (id !== state.channel || state.center || state.beside) navigation.open(id);
      if (lost) state.notice = "There is nothing at that address, or you cannot read it";
    } else if (state.center?.path && !pathAt(state.center.path.replace("GET /", ""))) state.center = undefined;
    const now = { address: wanted(), channel: state.channel, center: state.center && [state.center.path, state.center.inside].join() };
    const renamed = shown && now.channel === shown.channel && now.center === shown.center;
    if (now.address !== here) address.show(now.address, lost || renamed);
    shown = now;
  }

  /** Takes back a message that nobody read, to write it again or to forget it. */
  async function takeBack(id, edits) {
    const text = await navigation.takeBack(id);
    if (!edits) navigation.quoting.leave();
    else if (text) editor.open([text, field.value].filter(Boolean).join("\n"));
  }

  /** Copies a text, or says why it could not. */
  const copied = (text) => copy(text).then(() => true, ({ message }) => {
    state.notice = `could not copy: ${message}`;
    redraw();
    return false;
  });

  const said = Object.assign(element("div", "unseen-text"), { role: "status" });
  document.body.append(said);
  addEventListener("click", async (event) => {
    const node = event.composedPath()[0].closest?.(".copy-code"); // also in the shadow of what a field shows of another page
    if (!node || !await copied(node.code)) return;
    node.replaceChildren(icon("check"));
    said.textContent = "Copied";
    clearTimeout(node.timer);
    node.timer = setTimeout(() => {
      node.replaceChildren(icon("copy"));
      said.textContent = "";
    }, 2_000);
  });

  const address = createAddress(redraw);
  const beside = createBeside(document.getElementById("beside"), navigation, redraw);
  const over = createCenterPage({ node: document.getElementById("center"), app, navigation, places: () => sidebars.places, on: { redraw, close: focusField, menu: (id, place, from) => showMenu("", id, place, from, { where: "center" }) } });
  const filters = createFilters({ board: document.getElementById("center"), app, center: navigation.center, on: { redraw, byKeys: keys.are } });
  /** The pages that take all the place of the chat, by the name in their address. */
  const pages = { settings: createSettings({ node: page, app, redraw, shortcuts: navigation.shortcuts, on: { go: (section) => address.go("settings", section), leave, copy: copied } }) };
  const work = followWork(app, redraw);
  const question = createQuestionCard({ node: document.getElementById("question"), line: document.getElementById("telling"), app, navigation, redraw });
  const quoting = createQuotingBar(document.getElementById("quoting"), navigation, redraw);
  const sides = createSides({ chat, nodes, on: {
    byKeys: keys.are, redraw, drawer: draw,
    close() {
      if (navigation.sidebar("left").asks) navigation.leave(); // or it would be out again
      release();
    },
  } });
  const sidebars = createSidebars({
    navs: nodes, conversation: document.getElementById("conversation"), app, navigation, sides, byKeys: keys.are,
    on: { menu: (where, row, place, from) => showMenu(row.apart === "part" ? row.title : "", row.id, place, from, { where, create: row.apart ? undefined : () => sidebars[where].addInside(row) }), add, close: sides.close, focus: focusField, seek: goTo, taken: () => { taken = !keys.are(); }, redraw, still() {
      if (isLate) redraw();
      isLate = false;
    } },
  });
  /** What can go in a sidebar that has nothing. */
  function showDoor(where, from) {
    const images = navigation.parts.door(where).map((group) => group.map((option) => ({ ...option, image: imageFor(option) })));
    openMenu("", [...images, [{ title: "Settings", image: "sliders", run: () => address.go("settings") }]], from, { from, close: focusField });
  }

  const top = createHeader({
    header, goal, app, navigation, presses: [filters.bar, sidebars.press],
    on: {
      side(where, from) {
        if (sidebars[where].isEmpty()) showDoor(where, from);
        else sides.toggle(where);
      },
      search: (from) => goTo(from, ""),
      menu(id, from) {
        showMenu("", id, from, from, { rename: () => top.rename(id) });
      },
      redraw,
    },
  });
  const conversation = createThread({ scroll, thread, latest, app, navigation, work, on: { stop, takeBack, say: navigation.submit, redraw, close: focusField, write: () => field.focus({ preventScroll: true }) } });
  const greeting = Object.assign(document.getElementById("greeting"), { textContent: navigation.greeting });
  const composer = createComposer({
    where: document.getElementById("where"), box: document.getElementById("box"), field, app, computer: navigation.computer, work,
    on: { place: (from) => goTo(from), host(from) {
      if (!app.computer().host) return openMenu(app.computer().lines.join("\n"), [], from, { from, side: "top", close: focusField });
      places.from(from);
      navigation.chooseHost();
    }, attach: editor.attach, stickers: (from) => stickers.toggle(from), send: editor.submit, stop, added: (typing) => stickers.isOpen() || (typing ? field.focus({ preventScroll: true }) : focusField()) },
  });
  const places = createPlaces({ app, navigation, anchor: ({ start, over }) => (!start && !over && top.find()) || (composer.place.offsetWidth ? composer.place : header), close: focusField });
  const stickers = createStickers({ app, send: navigation.sendSticker, remove: navigation.removeSticker, close: focusField });
  const words = createWords({ field, box, app, navigation });
  const dialogs = createDialogs(navigation, { copy: (text) => navigation.copy(text, copy), close: focusField });
  const toasts = createToasts(state, navigation);
  const away = Object.assign(element("div", "away", element("span"), Object.assign(element("button", "", "Retry"), { type: "button" })), { role: "status", hidden: true });

  function fillSidebars() {
    const home = button("start", "start", element("b", "", "guri"));
    home.addEventListener("click", goHome);
    nodes.left.querySelector(".top").append(home);
    for (const [where, text] of [["left", "Hide the left sidebar"], ["right", "Hide the right sidebar"]]) { // a drawer is over the header, with the button that is there
      const hide = button("hide", "icon-button hide", icon(`panel-${where}`, { size: 17 }));
      hide.addEventListener("click", () => sides.toggle(where));
      nodes[where].querySelector(".top").append(named(hide, text));
    }
    nodes.left.append(createFoot({ app, mine: workspaces.options, openMenu, settings: () => address.go("settings"), close: focusField }));
  }

  const clearRead = showNotifications(app, (channel) => {
    navigation.open(channel);
    leave();
  });

  function save() {
    if (leaving) return;
    state.draft = field.value;
    sessionStorage.setItem("guri", JSON.stringify(Object.fromEntries(KEPT.map((key) => [key, state[key]]))));
  }

  /** The column needs room, and what covers the chat has none. */
  function measure() {
    const wide = document.getElementById("conversation").clientWidth;
    if (!wide) return;
    const isNarrow = NARROW.matches || wide < LEAST;
    if (isNarrow === state.isNarrow) return;
    state.isNarrow = isNarrow;
    redraw();
  }

  function draw() {
    const { name, of } = address.at();
    const full = pages[name];
    if (!full) followAddress();
    const changes = page.hidden === Boolean(full);
    app.look(!full && !state.center && !document.hidden && document.hasFocus());
    const hadKeys = document.activeElement !== document.body;
    if (changes) release();
    if (changes || channel !== state.channel) sides.close();
    channel = state.channel;
    if (pagesPath(app)) field.completeWith([EMBEDS, LINKS], createPagePreviews(app).options);
    createPagePreviews(app).update();
    const view = full ? undefined : navigation.center.shown();
    const covers = navigation.center.covers();
    [page.hidden, chat.hidden] = [!full, Boolean(full)];
    chat.classList.toggle("paged", Boolean(view && covers));
    chat.classList.toggle("silent", !navigation.center.hasInput());
    field.readOnly = !navigation.center.hasInput(); // it still has the keys
    selected.update();
    chat.classList.toggle("reading", Boolean(view));
    const isHome = !full && !view && channel === null;
    chat.classList.toggle("home", isHome);
    greeting.hidden = !isHome;
    over.update(view);
    filters.update(view);
    beside.update(full ? undefined : navigation.center.beside());
    work.follow();
    const { left, right } = sidebars;
    sidebars.update(Object.fromEntries(Object.entries({ left, right }).map(([where, one]) => [where, sides.isVisible(where, one.focused() || one.asks())])));
    top.update(sides.update({ left, right }), covers ? view : undefined, { left: left.isEmpty(), right: right.isEmpty() });
    question.update();
    quoting.update();
    composer.update(navigation.placeholder(), !navigation.center.hasInput() ? undefined : navigation.ways());
    if (!selecting && !full && !view && !isHome) conversation.update(); // after what is below it has its height
    words.update();
    stickers.update();
    places.update();
    dialogs.update();
    toasts.update(Boolean(app.link || navigation.small()?.place));
    away.hidden = !app.link;
    away.firstChild.textContent = linkText(app, workspaces.name());
    away.lastChild.hidden = app.link !== "lost";
    full?.update(of);
    paintAvatars(app);
    if (changes && full) full.focus();
    else if (!navigation.small() && (changes || (!full && hadKeys && (document.activeElement === document.body || !document.activeElement.checkVisibility())))) focusField(); // what had them is not there anymore
  }

  /** While a part of a sidebar is carried, or still goes to its place, only what is carried is drawn: what the agents do meanwhile is drawn once, after it. */
  function redraw() {
    if (sidebars.areMoving()) {
      isLate = true;
      return;
    }
    if (queued) return;
    queued = true;
    setTimeout(() => { // and not with the next frame, because a hidden tab has none
      queued = false;
      draw();
    });
  }

  addEventListener("mousedown", (event) => { // the keys stay in the field, but where a text is written or selected
    const { target } = event;
    if (!target.closest("input, textarea, #field, #thread, .part > :not(.about), [contenteditable], #page, ui-dialog-content") && !document.activeElement?.matches(".small")) event.preventDefault();
  });
  thread.addEventListener("pointerdown", ({ target, pointerType, button: pressed }) => { selecting = pointerType === "mouse" && !pressed && !target.closest("form"); });
  addEventListener("pointerup", () => {
    if (!selecting) return;
    selecting = false;
    if (!navigation.small() && getSelection().isCollapsed) focusField();
    redraw();
  });
  addEventListener("copy", (event) => {
    const selection = getSelection();
    if (selection.isCollapsed || event.target.closest?.("input, textarea, #field") || !selection.getRangeAt(0).intersectsNode(thread)) return;
    const range = selection.getRangeAt(0).cloneRange();
    event.clipboardData.setData("text/plain", selectedText(selection, conversation.messages()));
    selection.removeAllRanges();
    selection.addRange(range);
    event.preventDefault();
  });
  addEventListener("keydown", (event) => { // what is selected has no keys, and they are for the field: it gets this one too
    const { key, target } = event;
    if (target.closest("input, textarea, #field, button, a") || getSelection().isCollapsed || !page.hidden || ["Shift", "Control", "Alt", "Meta"].includes(key) || ((event.metaKey || event.ctrlKey) && ["a", "c", "insert"].includes(key.toLowerCase()))) return;
    focusField();
    if (!field.dispatchEvent(new KeyboardEvent("keydown", event))) event.preventDefault();
  });
  for (const event of ["resize", "focus", "blur"]) addEventListener(event, redraw);
  visualViewport.addEventListener("resize", redraw);
  document.addEventListener("visibilitychange", redraw);
  scroll.addEventListener("click", ({ target }) => {
    if (target.closest("button, a, form")) return;
    navigation.center.forget();
    navigation.close();
    if (getSelection().isCollapsed) focusField();
  });
  addEventListener("keydown", (event) => { // when nothing has the keys, or a button or the page does. What had them is the target, because a dialog is already closed here
    const { key, target } = event;
    if (key !== "Escape") return;
    if (chat.contains(target) && !target.closest("input, textarea, #field, [contenteditable]")) focusField();
    else if (target !== document.body && !page.contains(target)) return;
    else if (page.hidden) leave();
    else pages[address.at().name].escape();
  });
  field.addEventListener("input", leave); // who writes wants to see it
  addEventListener("pagehide", save);
  app.onReconnect = async () => {
    const now = await code();
    if (now !== null && now !== await loaded) location.reload(); // without an answer it would be lost, and the next time it looks again
  };
  app.onChange = () => {
    clearRead();
    redraw();
  };

  document.body.append(away);
  away.lastChild.addEventListener("click", () => app.retry());
  door.remove();
  addTooltip();
  fillSidebars();
  chat.hidden = false; // before the field gets its height
  measure();
  new ResizeObserver(measure).observe(document.getElementById("conversation"));
  editor.open(state.draft ?? "");
  draw();
}

followKeyboard();
document.addEventListener("touchstart", () => {}, { passive: true }); // without one, Safari on a phone does not apply :active
const code = () => fetch("/").then(({ headers }) => headers.get("etag"), () => null);
const loaded = code(); // of what was loaded, and not of what is there after a long login
const app = createApp({}, { state: saved, quit });
app.goOut = (path, input) => goOut(app.call, path, input);
app.onStartOver = startOver;
const workspaces = createWorkspaces({ app, copy: (text) => copy(text).then(() => true, () => false) });
const back = comeBack(app.call);
const { person } = saved;
const known = saved.token && await enter(door, app, saved.token, workspaces.name);
if (!known) for (const key in saved) delete saved[key]; // who logs in now can be another person
if (!known) await workspaces.asked;
const link = known ? back?.finish : await login(door, app, { back, person, nameOf: workspaces.name });
workspaces.allow(); // of who is in now, who can be another person
openChat(app);
link?.().catch(({ message }) => {
  saved.notice = message;
  app.onChange();
});
