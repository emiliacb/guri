/** The page: it puts its regions together, draws them again when the gateway says something, and attends the keys. It only talks to the server that gave it. */
import { createApp, createNavigation } from "/ui.js";
import { createAddress } from "./address.js";
import { avatar } from "./avatar.js";
import { createComposer } from "./composer.js";
import { createDialogs } from "./dialog.js";
import { createEditor } from "./editor.js";
import { button, element } from "./element.js";
import { createHeader } from "./header.js";
import { icon } from "./icon.js";
import { attachImages } from "./images.js";
import { login } from "./login.js";
import { selectedText } from "./markdown.js";
import { openMenu } from "./menu.js";
import { askToNotify, notifyState, showNotifications } from "./notify.js";
import { createPeeks } from "./peek.js";
import { createPlaces } from "./places.js";
import { ROUTINES, createRoutinePage, isRoutine, routineOf } from "./routine.js";
import { createSettings } from "./settings.js";
import { createSidebar } from "./sidebar.js";
import { createSides } from "./sides.js";
import { createThread } from "./thread.js";
import { createToasts } from "./toasts.js";
import { addTooltip, withHint } from "./tooltip.js";
import { createWaiting } from "./waiting.js";
import { comeBack, goOut } from "./ways.js";
import { createWords } from "./words.js";
import { createWork } from "./work.js";

const KEPT = ["channel", "scroll", "draft", "history", "token", "folded", "unfolded", "tabs", "sides"]; // of the state, when the page is loaded again
const [chat, page, door, field] = ["chat", "page", "door", "field"].map((id) => document.getElementById(id));
const saved = JSON.parse(sessionStorage.getItem("guri") ?? "{}");
const touch = matchMedia("(pointer: coarse)");

async function copy(text) {
  if (!navigator.clipboard) throw new Error("the browser only does it on this computer or over HTTPS");
  await navigator.clipboard.writeText(text);
}
let leaving = false;

/** A page cannot close its tab, so it goes back to the door. */
function quit() {
  leaving = true; // what it kept is not saved again
  sessionStorage.clear();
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

function openChat(app) {
  const { state } = app;
  const keys = followKeys();
  const [scroll, thread, pinned, latest, header, goal, box] = ["scroll", "thread", "pinned", "latest", "header", "goal", "box"].map((id) => document.getElementById(id));
  const nodes = { left: document.getElementById("left"), right: document.getElementById("right") };
  let selecting = false; // while the mouse drags over the messages, and then they stay still
  let queued = false;
  let taken = false; // the mouse gave the keys to a sidebar, which the person does not see
  let channel; // the one on the screen

  const editor = createEditor(field, state, {
    press(key) {
      if (taken) release();
      const row = key === "enter" && Object.values(sidebars).find((one) => one.focused())?.chosen()?.row;
      if (row && isRoutine(row)) {
        navigation.close();
        openRoutine(row.id);
        return true;
      }
      if ((key === "enter" || key === "escape") && address.at().name && !Object.values(sidebars).some((one) => one.focused())) { // the field is not seen
        address.leave();
        return true;
      }
      if (key === "escape" && sides.close()) {
        redraw();
        return true;
      }
      return navigation.press(key);
    },
    control(key) {
      if (taken) release();
      if (key === "ctrl+t") return navigation.press(key);
      const side = Object.values(sidebars).find((one) => one.focused());
      if (key !== "ctrl+o" || !side) return side && navigation.press(key);
      const row = side.chosen();
      const { x, bottom } = row?.getBoundingClientRect() ?? {};
      row?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: x + 10, clientY: bottom }));
      return true;
    },
    submit: (text) => navigation.submit(text),
    paste: () => navigation.close(),
    quit: app.quit,
    page: (direction) => conversation.page(direction),
    attach: (files) => attachImages(files, async (data) => (await app.call("POST /images", { data })).text),
    write: () => composer?.update(),
    redraw,
  });
  const navigation = createNavigation({ app, field: editor, cards: () => conversation.cards(), copier: copy, redraw, nested: true, openSettings: (section) => address.go("settings", section || undefined) });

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
   * The options of a row, in the way of this page: what is inside and the statuses are not for it, and the names are written in their place.
   * @param {any} own what opens the fields: `create` and `rename`, if it does not leave it to createNavigation()
   */
  function showMenu(title, options, place, from, own) {
    const ways = {
      create: ({ run }) => ({ run: own.create ?? run }),
      rename: ({ run }) => own.rename ? { run: own.rename } : { key: "⌃R", run },
    };
    const groups = options.map((group) => group.filter(({ is }) => !["inside", "status"].includes(is)).map((option) => ({ ...option, ...ways[option.is]?.(option) }))).filter((group) => group.length);
    const levels = groups.flat().flatMap(({ inside = [] }) => inside);
    for (const level of levels) level.title = level.title.replace(/, only the count$/, ""); // there are no counts here
    openMenu(title, groups, place, { from, close: () => { if (!document.activeElement?.matches(".small")) focusField(); } });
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

  /** @returns {boolean} false if it is not known, because it was stopped or it is of another person */
  function openRoutine(id) {
    if (!app.view(ROUTINES, true).items.some((one) => one.id === id)) return false;
    sides.close();
    address.go("routines", id);
    return true;
  }

  /** Takes back a message that nobody read, to write it again or to forget it. */
  async function takeBack(id, edits) {
    const taken = await navigation.edit("DELETE /messages/:id", { id });
    if (taken && edits) editor.open([taken.text, field.value].filter(Boolean).join("\n"));
  }

  /** Copies a text, or says why it could not. */
  const copied = (text) => copy(text).then(() => true, ({ message }) => {
    state.notice = `could not copy: ${message}`;
    redraw();
    return false;
  });

  const address = createAddress(redraw);
  const routine = createRoutinePage(document.getElementById("routine"), app, navigation, { leave: address.leave, close: focusField });
  /** The pages that take all the place of the chat, by the name in their address. */
  const pages = { settings: createSettings({ node: page, app, redraw, on: { go: (section) => address.go("settings", section), leave: address.leave, copy: copied } }) };
  const work = createWork(app, redraw);
  const waiting = createWaiting(document.getElementById("waiting"), app, work, takeBack);
  const sides = createSides({ chat, nodes, on: { byKeys: keys.are, close: release, redraw } });
  const sidebars = Object.fromEntries(Object.entries(nodes).map(([where, node]) => [where, createSidebar({
    where, app, navigation, tabs: node.querySelector(".tabs"), list: node.querySelector(".list"),
    on: { menu: (row, place, from) => showMenu(row.title, navigation.options(where, row.id), place, from, { create: () => sidebars[where].addInside(row) }), add, routine: openRoutine, leave: address.leave, close: sides.close, focus: focusField, seek: goTo, taken: () => { taken = !keys.are(); }, redraw },
  })]));
  const top = createHeader({
    header, goal, app, navigation,
    on: {
      side: sides.toggle,
      menu(id, from) {
        const options = navigation.options(undefined, id).map((group) => group.filter(({ is }) => is !== "open"));
        showMenu(app.placeName(id), options, from, from, { rename: () => top.rename(id) });
      },
      redraw,
    },
  });
  const conversation = createThread({ scroll, thread, pinned, latest, app, navigation, work, peek: createPeeks(app, redraw), on: { stop, routine: openRoutine, say: navigation.submit, find: (from) => goTo(from, ""), mention } });
  const composer = createComposer({
    where: document.getElementById("where"), tools: document.getElementById("tools"), field, app, work,
    on: { place: (from) => goTo(from), attach: editor.attach, mention, send: editor.submit, stop },
  });
  const places = createPlaces({ app, navigation, anchor: () => composer.place.offsetWidth ? composer.place : header, close() { address.leave(); focusField(); } });
  const words = createWords({ field, box, app, navigation });
  const dialogs = createDialogs(navigation, { copy: (text) => navigation.copy(text, copy), close: focusField });
  const toasts = createToasts(state, navigation);

  function mention() {
    release();
    navigation.press("@"); // so a list that Escape closed can open again
    editor.mention();
  }

  function fillSidebars() {
    const find = button("find", "find", icon("search", { size: 15 }), element("span", "", "Go to or create…"));
    const me = button("me", "me", avatar(app, state.person, "medium"), element("span", "name", state.person), icon("chevrons-up-down", { size: 15 }));
    for (const [where, text] of [["left", "Hide the left sidebar"], ["right", "Hide the right sidebar"]]) { // a drawer is over the header, with the button that is there
      const hide = button("hide", "icon-button hide", icon(`panel-${where}`, { size: 17 }));
      hide.addEventListener("click", () => sides.toggle(where));
      nodes[where].querySelector(".top").append(withHint(hide, text));
    }
    find.addEventListener("click", () => goTo(find, ""));
    me.setAttribute("aria-haspopup", "menu");
    me.addEventListener("click", () => openMenu(state.person, [
      [{ title: "Settings", image: "sliders", run: () => address.go("settings") }],
      ...(notifyState() === "ask" ? [[{ title: "Allow notifications", image: "bell", run: askToNotify }]] : []),
      [{ title: "Log out", image: "log-out", run: app.quit }],
    ], me, { side: "top", from: me, close: focusField }));
    nodes.left.querySelector(".top").after(find);
    nodes.left.append(me);
  }

  const clearRead = showNotifications(app, (channel) => {
    address.leave();
    navigation.open(channel);
  });

  function save() {
    if (leaving) return;
    state.draft = field.value;
    sessionStorage.setItem("guri", JSON.stringify(Object.fromEntries(KEPT.map((key) => [key, state[key]]))));
  }

  function draw() {
    const { name, of } = address.at();
    const full = pages[name];
    const changes = page.hidden === Boolean(full);
    app.look(!full && !document.hidden && document.hasFocus());
    const hadField = document.activeElement?.matches(".small");
    if (changes) release();
    if (changes || channel !== state.channel) sides.close();
    if (!full && channel !== undefined && channel !== state.channel) address.leave();
    channel = state.channel;
    const opened = name === "routines" ? Number(of) : undefined;
    [page.hidden, chat.hidden] = [!full, Boolean(full)];
    chat.classList.toggle("paged", opened !== undefined);
    routine.update(opened);
    work.follow();
    for (const [where, sidebar] of Object.entries(sidebars)) sidebar.update(sides.isVisible(where, sidebar.focused()), opened);
    top.update(sides.update(sidebars), opened === undefined ? undefined : "Routines");
    waiting.update();
    composer.update();
    if (!selecting && !full) conversation.update(); // after what is below it has its height
    if (conversation.messages().some(({ message }) => routineOf(message))) app.view(ROUTINES, true); // so a click finds them
    words.update();
    places.update();
    dialogs.update();
    toasts.update(Boolean(navigation.small()?.place));
    full?.update(of);
    if (changes && full) full.focus();
    else if (changes || (hadField && document.activeElement === document.body)) focusField();
  }

  function redraw() {
    if (queued) return;
    queued = true;
    setTimeout(() => { // and not with the next frame, because a hidden tab has none
      queued = false;
      draw();
    });
  }

  addEventListener("mousedown", (event) => { // the keys stay in the field, but where a text is written or selected
    const { target } = event;
    if (!target.closest("input, textarea, #thread, #page, ui-dialog-content") && !document.activeElement?.matches(".small")) event.preventDefault();
  });
  thread.addEventListener("pointerdown", ({ pointerType, button: pressed }) => { selecting = pointerType === "mouse" && !pressed; });
  addEventListener("pointerup", async () => {
    if (!selecting) return;
    const text = selectedText(getSelection(), conversation.messages());
    selecting = false;
    await navigation.copy(text, copy);
    if (!navigation.small()) focusField();
    redraw();
  });
  for (const event of ["resize", "focus", "blur"]) addEventListener(event, redraw);
  document.addEventListener("visibilitychange", redraw);
  scroll.addEventListener("click", ({ target }) => {
    if (target.closest("button, a")) return;
    navigation.close();
    if (getSelection().isCollapsed) focusField();
  });
  addEventListener("keydown", (event) => { // when nothing has the keys, or the page does. What had them is the target, because a dialog is already closed here
    if (event.key !== "Escape" || !(event.target === document.body || page.contains(event.target))) return;
    if (page.hidden) address.leave();
    else pages[address.at().name].escape();
  });
  field.addEventListener("input", address.leave); // who writes wants to see it
  addEventListener("pagehide", save);
  app.onReconnect = () => location.reload(); // the code of the page may be another one
  app.onChange = () => {
    navigation.forget();
    clearRead();
    redraw();
  };

  door.remove();
  addTooltip();
  fillSidebars();
  chat.hidden = false; // before the field gets its height
  editor.open(state.draft ?? "");
  draw();
}

const app = createApp({}, { state: saved, quit });
app.goOut = (path, input) => goOut(app.call, path, input);
const back = comeBack(app.call);
const known = saved.token && await app.login({ token: saved.token }).then(() => true, () => false);
if (!known) await login(door, app, back);
openChat(app);
if (known) back?.finish().catch(({ message }) => { // it links an account
  saved.notice = message;
  app.onChange();
});
