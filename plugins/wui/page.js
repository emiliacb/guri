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
import { isNew } from "./keep.js";
import { login } from "./login.js";
import { selectedText } from "./markdown.js";
import { openMenu } from "./menu.js";
import { createPeeks } from "./peek.js";
import { createPlaces } from "./places.js";
import { ROUTINES, createRoutinePage, isRoutine } from "./routine.js";
import { createSidebar } from "./sidebar.js";
import { createSides } from "./sides.js";
import { createThread } from "./thread.js";
import { createToasts } from "./toasts.js";
import { addTooltip, withHint } from "./tooltip.js";
import { createWaiting } from "./waiting.js";
import { createWords } from "./words.js";
import { createWork } from "./work.js";

const KEPT = ["channel", "scroll", "draft", "history", "token", "folded", "unfolded", "tabs", "sides"]; // of the state, when the page is loaded again
const PAGES = {}; // what draws the ones that take all the place of the chat, by the name in their address
const [chat, page, door, field] = ["chat", "page", "door", "field"].map((id) => document.getElementById(id));
const saved = JSON.parse(sessionStorage.getItem("guri") ?? "{}");
const touch = matchMedia("(pointer: coarse)");

const copy = (text) => navigator.clipboard.writeText(text);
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
      const side = Object.values(sidebars).find((one) => one.focused());
      if (key === "ctrl+g") places.from(undefined);
      if (key !== "ctrl+o" || !side) return (key === "ctrl+g" || side) && navigation.press(key);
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
  const navigation = createNavigation({ app, field: editor, cards: () => conversation.cards(), copier: copy, redraw, nested: true });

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
   * The options of a row, in the way of this page: what is inside is already seen, and the names are written in their place.
   * @param {any} own what opens the fields: `addStatus`, and `create` and `rename` if it does not leave it to createNavigation()
   */
  function showMenu(title, options, place, from, own) {
    const ways = {
      key: ({ run }) => ({ run: () => takeKey(run) }),
      status: () => ({ more: [{ title: "New status…", image: "plus", run: own.addStatus }] }),
      create: ({ run }) => ({ run: own.create ?? run }),
      rename: ({ run }) => own.rename ? { run: own.rename } : { key: "⌃R", run },
    };
    const groups = options.map((group) => group.filter(({ is }) => is !== "inside").map((option) => ({ ...option, ...ways[option.is]?.(option) }))).filter((group) => group.length);
    openMenu(title, groups, place, { from, close: () => { if (!document.activeElement?.matches(".small")) focusField(); } });
  }

  /** The key of a status is the next one that is pressed, so its row has to be seen as chosen. */
  function takeKey(run) {
    taken = false;
    keys.use();
    run();
  }

  /** Creates a channel, or goes to the one that has that name. Only a new one gets the status. */
  async function add(name, status, above) {
    const place = `${above ? `${above.name}/` : "#"}${name}`;
    const known = app.places().some((one) => one.name === place);
    try {
      await app.visit(place);
    } catch (error) {
      state.notice = error.message;
      return false;
    }
    if (!known && status) await navigation.edit("PATCH /channels/:channel", { channel: state.channel, status });
    return true;
  }

  /** Gives a channel a status, which is created if there is none with that name. */
  async function giveStatus(status, channel) {
    if (!app.statuses().some(({ name }) => name === status) && !await navigation.edit("PUT /statuses/:name", { name: status })) return false;
    return Boolean(await navigation.edit("PATCH /channels/:channel", { channel, status }));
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

  const address = createAddress(redraw);
  const routine = createRoutinePage(document.getElementById("routine"), app, navigation, { leave: address.leave, close: focusField });
  const work = createWork(app, redraw);
  const waiting = createWaiting(document.getElementById("waiting"), app, work, takeBack);
  const sides = createSides({ chat, nodes, on: { byKeys: keys.are, close: release, redraw } });
  const sidebars = Object.fromEntries(Object.entries(nodes).map(([where, node]) => [where, createSidebar({
    where, app, navigation, work, tabs: node.querySelector(".tabs"), list: node.querySelector(".list"),
    on: { menu: (row, place, from) => showMenu(row.title, navigation.options(where, row.id), place, from, { addStatus: () => sidebars[where].addStatus(row), create: () => sidebars[where].addInside(row) }), add, status: giveStatus, routine: openRoutine, leave: address.leave, taken: () => { taken = !keys.are(); }, redraw },
  })]));
  const top = createHeader({
    header, goal, app, navigation,
    on: {
      side: sides.toggle,
      menu(id, from) {
        const options = navigation.options(undefined, id).map((group) => group.filter(({ is }) => is !== "open"));
        showMenu(app.placeName(id), options, from, from, { addStatus: () => top.addStatus(id), rename: () => top.rename(id) });
      },
      status: giveStatus,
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
    const find = button("find", "find", icon("search", { size: 15 }), element("span", "", "Go to or create…"), element("kbd", "", "⌃G"));
    const me = button("me", "me", avatar(state.person, app.colorOf(state.person), "medium"), element("span", "name", state.person), icon("chevrons-up-down", { size: 15 }));
    for (const [where, text] of [["left", "Hide the channels"], ["right", "Hide the direct messages"]]) {
      const hide = button("hide", "icon-button", icon(`panel-${where}`, { size: 17 }));
      hide.addEventListener("click", () => sides.toggle(where));
      nodes[where].querySelector(".top").append(withHint(hide, text));
    }
    find.addEventListener("click", () => goTo(find, ""));
    me.setAttribute("aria-haspopup", "menu");
    me.addEventListener("click", () => openMenu(state.person, [[{ title: "Log out", image: "log-out", run: app.quit }]], me, { side: "top", from: me, close: focusField }));
    nodes.left.querySelector(".top").after(find);
    nodes.left.append(me);
  }

  function save() {
    if (leaving) return;
    state.draft = field.value;
    sessionStorage.setItem("guri", JSON.stringify(Object.fromEntries(KEPT.map((key) => [key, state[key]]))));
  }

  function draw() {
    const hadField = document.activeElement?.matches(".small");
    if (channel !== state.channel) sides.close();
    if (channel !== undefined && channel !== state.channel) address.leave();
    channel = state.channel;
    const { name, of } = address.at();
    const opened = name === "routines" ? Number(of) : undefined;
    const drawPage = PAGES[name];
    if (isNew(page, "name", drawPage && name)) page.replaceChildren(...(drawPage ? [drawPage()] : []));
    [page.hidden, chat.hidden] = [!drawPage, Boolean(drawPage)];
    chat.classList.toggle("paged", opened !== undefined);
    routine.update(opened);
    work.follow();
    for (const [where, sidebar] of Object.entries(sidebars)) sidebar.update(sides.isVisible(where, sidebar.focused()), opened);
    top.update(sides.update(Object.fromEntries(Object.entries(sidebars).map(([where, sidebar]) => [where, sidebar.focused()]))), opened === undefined ? undefined : "Routines");
    waiting.update();
    composer.update();
    if (!selecting) conversation.update(); // after what is below it has its height
    if (conversation.messages().some(({ message }) => message.content.routine)) app.view(ROUTINES, true); // so a click finds them
    words.update();
    places.update();
    dialogs.update();
    toasts.update(Boolean(navigation.small()?.place));
    if (hadField && document.activeElement === document.body) focusField();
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
    if (!target.closest("input, textarea, #thread, ui-dialog-content") && !document.activeElement?.matches(".small")) event.preventDefault();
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
  scroll.addEventListener("click", ({ target }) => {
    if (target.closest("button, a")) return;
    navigation.close();
    if (getSelection().isCollapsed) focusField();
  });
  addEventListener("keydown", (event) => { // when a button has the keys
    if (event.key === "Escape" && document.activeElement === document.body) address.leave();
    if (!event.ctrlKey || event.key !== "g" || event.target === field) return;
    event.preventDefault();
    goTo();
  });
  field.addEventListener("input", address.leave); // who writes wants to see it
  addEventListener("resize", redraw);
  addEventListener("pagehide", save);
  app.onReconnect = () => location.reload(); // the code of the page may be another one
  app.onChange = () => {
    navigation.forget();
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
const known = saved.token && await app.login({ token: saved.token }).then(() => true, () => false);
if (!known) await login(door, app.login);
openChat(app);
