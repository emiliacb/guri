/** The page: it draws what the gateway says and attends the keys. It only talks to the server that gave it. */
import { EMPTY, activityOf, createApp, createNavigation, loadingText, threadOf } from "/ui.js";
import { element } from "./element.js";
import { attend, smallField } from "./field.js";
import { accountNode, login } from "./forms.js";
import { icon } from "./icon.js";
import { keepSideways, markdownNodes, selectedText } from "./markdown.js";
import { openMenu } from "./menu.js";
import { showNotifications } from "./notify.js";
import { addTooltip, withHint } from "./tooltip.js";

const IMAGE_SIDE = 1568; // pixels, larger ones are reduced
const PINNED_LINES = 3; // of the message that stays at the top
const KEPT = ["channel", "scroll", "draft", "history", "token", "folded", "tabs", "sides"]; // of the state, when the page is loaded again
const [chat, left, right, scroll, thread, pinned, drawer, status, prompt, field, door] = ["chat", "left", "right", "scroll", "thread", "pinned", "drawer", "status", "prompt", "field", "door"].map((id) => document.getElementById(id));
const saved = JSON.parse(sessionStorage.getItem("guri") ?? "{}");
const KEYS = { Backspace: "backspace", ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", Enter: "enter", Tab: "tab", Escape: "escape" };
const CONTROL = ["g", "o", "r", "s"]; // with Ctrl. Only the first one is for any moment, and the other ones for what is chosen in a sidebar
const HISTORY = 200;

// ─── What it draws ──────────────────────────────────────────────────────────────────────────────────

const noticeNode = (text) => element("span", "notice", text);

/** A reply on its way has `loading` instead of text. With `again` the name is not seen. */
function messageNode({ person, author, content, waiting, color }, again = false, picked = false) {
  const { system, child, loading: progress, text } = content;
  const who = element("div", "who", person || !system ? `@${author}` : "system");
  const body = element("div", "text", ...(progress === undefined && !child ? markdownNodes(text?.trim() ? text : "(no reply)") : [progress ?? "opened a subchannel"]));
  const kinds = { message: true, person, system: system && !person, waiting, again, loading: progress !== undefined };

  if (color && !kinds.system) who.style.color = color;
  if (child) {
    const title = element("div", "", element("strong", "", child.name), picked ? "  Enter to go in" : "");
    body.append(element("div", picked ? "card picked" : "card", title, element("small", "", activityOf(child))));
  }
  return element("article", Object.keys(kinds).filter((kind) => kinds[kind]).join(" "), who, body);
}

/** Where the person is, over what is written: who writes, and the place or the `small` field to go to another one. A narrow page has its sidebars at the sides. */
function promptNodes(person, channel, small) {
  const side = (where, hint) => withHint(button(where, `act side ${where}`, icon(`panel-${where}`, { size: 16 })), hint);
  const place = small ?? withHint(button("place", channel ? "place" : "place none", channel || "no channel"), "Go to another place, Ctrl+G");
  return [side("left", "Channels"), element("span", "me", `@${person}`), place, side("right", "Private conversations")];
}

/** The lines to choose from. `chosen` is -1 when they are only a reminder. */
function drawerNodes(items, chosen) {
  return items.map(({ title, help }, i) => element("div", i === chosen ? "option chosen" : "option", element("span", "", title), element("small", "", help)));
}

/** Something to click in a sidebar. */
const button = (act, className, ...children) => Object.assign(element("button", className, ...children), { tabIndex: -1, act });

/** The tabs of a side, and one level of what it shows, below the name of the row it is in and grouped by status. `fieldFor` makes a small field. */
function sidebarNodes({ tabs, onBar, note, failed, above, up, rows, bottom, current, chosen, held }, fieldFor) {
  const bar = element("div", "tabs", ...tabs.map(({ title, path, current }) => {
    const kinds = ["act tab", current && "current", current && onBar && "chosen", current && onBar && held && "held"];
    return withHint(Object.assign(button("tab", kinds.filter(Boolean).join(" "), title), { path }), title);
  }));
  const nodes = rows.map((row, i) => {
    if (row.naming) return element("div", "row naming", fieldFor(row.naming));
    const { header, title, text, view, actions = [], folded, count, pinned, collapsed, key, more } = row;
    const kinds = [header ? "status" : "channel", i === bottom && "bottom", i === current && "current", i === chosen && "chosen", i === chosen && held && "held"];
    const parts = header && view ? [element("small", "", count || "")] : header ? [
      withHint(button("pin", pinned ? "act on" : "act", icon(pinned ? "unpin" : "pin")), pinned ? "Stop keeping it above the others" : "Keep it above the others"),
      withHint(button("default", "act", icon(collapsed ? "unfold" : "fold")), `Now it is ${collapsed ? "folded" : "unfolded"} when guri opens. Change it`),
      withHint(button("key", key ? "act on" : "act", key ?? icon("key")), "Click and press the key that gives this status to a channel"),
      element("small", "", count || ""),
    ] : [
      ...(text ? [element("small", "about", text)] : []),
      ...actions.slice(1).map((action, at) => withHint(Object.assign(button("action", "act more", action.key), { action: at + 1 }), action.title)),
      ...(view ? [] : [withHint(button("menu", "act more", icon("more")), "What to do with it")]),
      ...(more ? [withHint(button("inside", "act", icon("chevron-right")), "See what is inside")] : []),
    ];
    const node = Object.assign(element("div", ["row", ...kinds].filter(Boolean).join(" "), header ? icon(folded ? "chevron-right" : "chevron-down") : "", element("span", "", title), ...parts), { row });
    return node;
  });
  return [
    ...(tabs.length ? [bar] : []),
    ...(above ? [withHint(Object.assign(button("back", above.open ? "act line back open" : "act line back", icon("chevron-left"), above.name), { up: up?.id ?? null, id: above.id }), "Back")] : []),
    ...(note ? [element("p", failed ? "note notice" : "note", note)] : []),
    ...nodes,
  ];
}

const copy = (text) => navigator.clipboard.writeText(text);

/** An image as POST /images takes it: reduced here when the browser can read it, and whole if not, for the gateway to do it. */
async function imageData(file) {
  let reduced;
  try {
    const picture = await createImageBitmap(file);
    const scale = Math.min(1, IMAGE_SIDE / Math.max(picture.width, picture.height));
    const canvas = Object.assign(element("canvas"), { width: Math.round(picture.width * scale), height: Math.round(picture.height * scale) });
    const context = canvas.getContext("2d");
    context.fillStyle = "#fff"; // a JPEG has nothing transparent
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);
    reduced = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  } catch {}
  return new Uint8Array(await (reduced ?? file).arrayBuffer()).toBase64();
}

/**
 * @param {File[]} files
 * @param {(data: string) => Promise<string>} attach saves one, in base64, and returns its mark
 */
async function attachImages(files, attach) {
  const marks = [];
  for (const file of files) marks.push(`${await attach(await imageData(file))} `);
  return marks.join("");
}

let leaving = false;

/** A page cannot close its tab, so it goes back to the door. */
function quit() {
  leaving = true; // what it kept is not saved again
  sessionStorage.clear();
  location.reload();
}

// ─── The box where the person writes ────────────────────────────────────────────────────────────────

/**
 * @param {HTMLTextAreaElement} field
 * @param {Record<string, any>} state keeps the draft and the history
 * @param {object} on what to do with each thing: press, control, submit, paste, quit, page, attach and redraw
 */
function createEditor(field, state, on) {
  let at = -1; // in the history, from the last one
  let search = ""; // what was typed before looking in it
  let attaching = Promise.resolve();

  state.history ??= [];

  function resize() {
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight}px`;
  }

  function insert(text) {
    if (text) document.execCommand("insertText", false, text); // the only way that undo knows about
    else document.execCommand("delete");
  }

  function put(text) {
    field.value = text;
    field.setSelectionRange(text.length, text.length);
    resize();
  }

  /** The next one that starts with what was typed, back in time or forward. */
  function look(step) {
    if (at < 0) search = field.value.slice(0, field.selectionStart);
    let next = at + step;
    while (state.history[next] !== undefined && (!state.history[next].startsWith(search) || state.history[next] === field.value)) next += step;
    if (next >= state.history.length || (step < 0 && at < 0)) return;
    at = Math.max(-1, next);
    put(at < 0 ? search : state.history[at]);
  }

  async function submit() {
    await attaching; // an image that is on its way goes too
    const text = field.value.trim();
    if (text && text !== state.history[0]) state.history = [text, ...state.history].slice(0, HISTORY);
    at = -1;
    put("");
    on.submit(text);
  }

  function attach(files) {
    attaching = attaching.then(async () => {
      try {
        insert(await on.attach(files));
      } catch (error) { state.notice = error.message; }
      on.redraw();
    });
  }

  /** Takes the images, and the text without what a line of it cannot have. */
  function take(event, { files, types }, text) {
    const images = [...files].filter(({ type }) => type.startsWith("image/"));
    if (!types.length) return;
    event.preventDefault();
    on.paste();
    state.notice = "";
    if (images.length && on.attach) attach(images);
    else insert(text.replace(/\r\n?/g, "\n").replace(/\t/g, "  "));
    on.redraw();
  }

  field.addEventListener("keydown", (event) => {
    const { key, shiftKey, altKey, ctrlKey, metaKey, isComposing } = event;
    const name = KEYS[key];
    const cursor = field.selectionStart;

    if (isComposing || ["Shift", "Control", "Alt", "Meta"].includes(key)) return;
    if ((key === "Enter" && (shiftKey || altKey || ctrlKey || metaKey)) || (ctrlKey && key === "j")) insert("\n");
    else if (key === "PageUp" || key === "PageDown") on.page(key === "PageUp" ? -1 : 1);
    else if (ctrlKey && key === "d" && !field.value) on.quit();
    else if (ctrlKey && (key === "u" || key === "w")) {
      const kept = key === "u" ? 0 : field.value.slice(0, cursor).search(/\S+\s*$/);
      if (cursor) field.setSelectionRange(Math.max(0, kept), cursor);
      if (cursor) insert("");
    } else if (ctrlKey && !metaKey && !altKey && !shiftKey && CONTROL.includes(key.toLowerCase())) {
      if (!on.control(`ctrl+${key.toLowerCase()}`)) return;
    } else if (metaKey || ctrlKey || (name && (shiftKey || altKey))) return; // of the browser
    else if (on.press(name ?? key)) {}
    else if (key === "Enter") submit();
    else if (key === "ArrowUp" || key === "ArrowDown") look(key === "ArrowUp" ? 1 : -1);
    else if (key !== "Tab") return;
    event.preventDefault();
  });
  field.addEventListener("input", () => {
    at = -1;
    resize();
    on.redraw();
  });
  field.addEventListener("paste", (event) => take(event, event.clipboardData, event.clipboardData.getData("text/plain")));
  addEventListener("dragover", (event) => event.preventDefault());
  addEventListener("drop", (event) => {
    field.focus();
    take(event, event.dataTransfer, event.dataTransfer.getData("text/plain"));
  });

  return {
    text: () => field.value,
    before: () => field.value.slice(0, field.selectionStart),
    replace(typed, word) {
      field.setSelectionRange(field.selectionStart - typed.length, field.selectionStart);
      insert(word);
    },
    set: put,
    open(text) {
      put(text);
      field.focus();
    },
  };
}

// ─── The page ───────────────────────────────────────────────────────────────────────────────────────

function openChat(app) {
  const { state } = app;
  let shown; // the channel on the screen
  let nodes = []; // of the messages on it
  let progress; // the text of the reply on its way
  let since = 0;
  let selecting = false; // while the mouse drags, and then the screen stays still
  let queued = false;
  let popup; // the one that asks for an account
  let small; // the small field that is open
  const drawn = {}; // what each sidebar has

  const editor = createEditor(field, state, {
    press: (key) => navigation.press(key),
    control(key) {
      const side = [left, right].find((node) => node.classList.contains("focused"));
      if (key !== "ctrl+o" || !side) return (key === "ctrl+g" || side) && navigation.press(key);
      const row = side.querySelector(".row.chosen");
      const { x, bottom } = row?.getBoundingClientRect() ?? {};
      row?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: x + 10, clientY: bottom }));
      return true;
    },
    submit: (text) => navigation.submit(text),
    paste: () => navigation.close(),
    quit: app.quit,
    page: (direction) => scroll.scrollBy(0, direction * scroll.clientHeight / 2),
    attach: (files) => attachImages(files, async (data) => (await app.call("POST /images", { data })).text),
    redraw,
  });
  const navigation = createNavigation({ app, field: editor, cards, copier: copy, redraw });

  const clearRead = showNotifications(app, navigation.open);

  function save() {
    if (leaving) return;
    state.draft = field.value;
    sessionStorage.setItem("guri", JSON.stringify(Object.fromEntries(KEPT.map((key) => [key, state[key]]))));
  }

  function drawPopup() {
    const asking = navigation.asking();
    if (Boolean(asking) === Boolean(popup)) return;
    if (asking) {
      popup = accountNode(asking, { connect: navigation.connect, cancel: navigation.cancel, copy: (text) => navigation.copy(text, copy) });
      document.body.append(popup);
      popup.showModal();
      popup.querySelector("input").focus();
    } else {
      popup.remove();
      popup = undefined;
      field.focus();
    }
  }

  /** The subchannels that can be seen, as messages. */
  function cards() {
    const top = scroll.getBoundingClientRect().top + pinned.offsetHeight;
    const bottom = scroll.getBoundingClientRect().bottom;
    return nodes.filter(({ message, node }) => {
      const box = node.getBoundingClientRect();
      return message.content.child && box.top + 20 > top && box.top < bottom;
    }).map(({ message }) => ({ id: message.id, channel: message.content.child.id }));
  }

  /** The last message of a person that starts above the screen, cut if it is long. The next one pushes it out. */
  function pin() {
    const asked = nodes.filter(({ message }) => message.person && !message.content.child);
    const last = asked.findLast(({ node }) => node.offsetTop < scroll.scrollTop);
    const line = parseFloat(getComputedStyle(scroll).lineHeight);

    pinned.hidden = !last || scroll.clientHeight < 4 * PINNED_LINES * line;
    if (pinned.hidden) return;
    const more = Math.round(last.node.querySelector(".text").offsetHeight / line) - PINNED_LINES;
    const next = asked.find(({ node }) => node.offsetTop >= scroll.scrollTop);
    pinned.replaceChildren(messageNode(last.message), more > 0 ? element("small", "", `… +${more}`) : "");
    const room = next ? next.node.offsetTop - scroll.scrollTop : Infinity;
    pinned.style.transform = `translateY(${Math.min(0, room - pinned.offsetHeight)}px)`;
  }

  function drawStatus() {
    status.replaceChildren(...[
      state.scroll > 1 && element("span", "", icon("arrow-down"), "more below"),
      navigation.done() && element("span", "done", navigation.done()),
      state.notice ? noticeNode(state.notice) : !(state.scroll > 1) && element("span", "", navigation.about()),
    ].filter(Boolean));
    drawPrompt();
  }

  function drawPrompt() {
    const asked = navigation.small();
    const channel = app.placeName(state.channel);
    const now = asked?.place ? asked : channel;
    if (drawn.prompt === now) return; // drawing it again would close the hint under the mouse, or the field where somebody writes
    drawn.prompt = now;
    prompt.replaceChildren(...promptNodes(state.person, channel, asked?.place && openSmall(asked)));
    if (asked?.place) attend(small);
  }

  function drawThread(work) {
    const place = scroll.scrollTop;
    const putSideways = keepSideways(thread);
    const loading = () => loadingText(work, Date.now() - since);
    nodes = [];
    progress = undefined;
    if (state.channel === null) {
      shown = null;
      return thread.replaceChildren(element("div", "empty", ...EMPTY.map((text) => element("p", "", text))));
    }
    thread.replaceChildren(...threadOf(app.messages(state.channel), Boolean(work)).flatMap(({ type, message, again }) => {
      if (type === "cleared") return element("div", "cleared");
      if (type === "message") {
        const node = messageNode(message, again, message.id === navigation.picked());
        nodes.push({ message, node });
        return node;
      }
      if (!work) return [];
      const node = messageNode({ author: work.bot, color: work.color, content: { system: work.type === "command", loading: loading() } });
      progress = () => { node.querySelector(".text").textContent = loading(); };
      return node;
    }));
    if (shown === state.channel) putSideways();
    if (state.scroll > 1 && shown === state.channel) scroll.scrollTop = place; // what is being read stays still
    else scroll.scrollTop = scroll.scrollHeight - scroll.clientHeight - (state.scroll ?? 0);
    shown = state.channel;
  }

  const openSmall = (asked) => small = smallField(asked, navigation);

  function draw() {
    app.look(!document.hidden && document.hasFocus());
    if (selecting) return;
    const work = app.work(state.channel);
    const { items, chosen } = navigation.drawer();

    since = work ? since || Date.now() : 0;
    if (small && small.asked !== navigation.small()) {
      small = undefined;
      field.focus({ preventScroll: true });
    }
    drawPopup();
    drawStatus();
    for (const [where, node] of Object.entries({ left, right })) {
      const list = navigation.sidebar(where, node.offsetWidth > 0);
      const now = JSON.stringify(list, (key, value) => key === "last" ? undefined : value); // the last message is not seen here
      node.classList.toggle("focused", list.focused);
      if (drawn[where] === now || (small && node.contains(small))) continue; // drawing it again would close the hint under the mouse, or the field where somebody writes
      drawn[where] = now;
      node.replaceChildren(...sidebarNodes(list, openSmall));
      if (!list.path && list.rows.every(({ naming }) => !naming || naming.id !== undefined)) node.insertBefore(withHint(button("new", "act line", icon("plus"), "status"), "Create a status to group the channels"), node.querySelector(".bottom"));
      node.querySelector(".chosen, .naming")?.scrollIntoView({ block: "nearest" });
      if (small && node.contains(small)) attend(small);
    }
    drawer.hidden = !items.length;
    drawer.replaceChildren(...drawerNodes(items, chosen));
    drawer.children[chosen]?.scrollIntoView({ block: "nearest" });
    drawThread(work);
    pin();
  }

  /** The clicks and the drags in a sidebar. The screen stays still until the button goes up. */
  function attendSidebar(where, node) {
    let held; // the row, where it was taken, and before which one it would go

    /** Below what was pressed, or where the mouse is. */
    function showMenu({ id, name }, place) {
      selecting = false; // so letting the button go does not take the keys from the menu
      openMenu(name, navigation.options(where, id), place, () => { if (!navigation.small()) field.focus({ preventScroll: true }); });
    }

    function click(target, row) {
      const { act, up, id, path, action } = target;
      const { name, pinned, collapsed } = row ?? {};
      if (act === "menu") showMenu(row, target.getBoundingClientRect());
      else if (act === "new") navigation.askName(where);
      else if (act === "back") navigation.enter(where, up, id);
      else if (act === "inside") navigation.enter(where, row.id);
      else if (act === "tab") navigation.choose(where, path);
      else if (act === "action") navigation.click(where, row.id, { action });
      else if (act === "pin") navigation.edit("PUT /statuses/:name", { name, pinned: !pinned });
      else if (act === "default") navigation.edit("PUT /statuses/:name", { name, collapsed: !collapsed });
      else if (act === "key") navigation.enter(where, undefined, row.id);
      else if (row) navigation.click(where, row.id);
    }

    node.addEventListener("pointerdown", (event) => {
      if (event.button || event.target === small) return;
      held = { target: event.target, node: event.target.closest(".row"), y: event.clientY };
      node.setPointerCapture(event.pointerId);
    });
    node.addEventListener("pointermove", ({ clientY }) => {
      if (!held?.node || held.node.row.view || held.target.act || (held.index === undefined && Math.abs(clientY - held.y) < 4)) return;
      const rows = [...node.querySelectorAll(".row")];
      const below = rows.findIndex((one) => one !== held.node && one.getBoundingClientRect().top + one.offsetHeight / 2 > clientY);
      held.index = below < 0 ? rows.length : below;
      held.node.classList.add("dragged");
      held.node.style.transform = `translateY(${clientY - held.y}px)`;
      for (const [i, one] of rows.entries()) {
        one.classList.toggle("before", i === held.index);
        one.classList.toggle("after", i === rows.length - 1 && held.index === rows.length);
      }
    });
    node.addEventListener("pointerup", () => {
      const { target, node: one, index } = held ?? {};
      held = undefined;
      if (index !== undefined) navigation.click(where, one.row.id, { index });
      else if (target) click(target, one?.row);
      drawn[where] = undefined; // the row that was dragged goes back
      redraw();
    });
    node.addEventListener("contextmenu", (event) => {
      const row = event.target.closest(".row")?.row;
      event.preventDefault();
      held = undefined;
      if (row) showMenu(row, { x: event.clientX, y: event.clientY, width: 0, height: 0 });
    });
    node.addEventListener("pointercancel", () => {
      held = undefined;
      drawn[where] = undefined;
      redraw();
    });
  }

  function redraw() {
    if (queued) return;
    queued = true;
    setTimeout(() => { // and not with the next frame, because a hidden tab has none
      queued = false;
      draw();
    });
  }

  scroll.addEventListener("scroll", () => {
    state.scroll = Math.max(0, scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop);
    drawStatus();
    pin();
  });
  chat.addEventListener("pointerdown", ({ target, button }) => { selecting = target !== field && target !== small && !target.closest("#prompt, #drawer") && !(button && target.closest("nav")); });
  for (const node of [prompt, drawer]) node.addEventListener("mousedown", (event) => { if (event.target !== small) event.preventDefault(); }); // the keys stay where they are
  addEventListener("pointerup", async () => {
    if (!selecting) return;
    await navigation.copy(selectedText(getSelection(), nodes), copy);
    selecting = false;
    field.focus({ preventScroll: true });
    redraw();
  });
  for (const event of ["resize", "focus", "blur"]) addEventListener(event, redraw);
  document.addEventListener("visibilitychange", redraw);
  attendSidebar("left", left);
  attendSidebar("right", right);
  scroll.addEventListener("click", ({ target }) => {
    const card = target.closest(".card");
    if (card && getSelection().isCollapsed) navigation.open(nodes.find(({ node }) => node.contains(card)).message.content.child.id);
    else navigation.close();
  });
  drawer.addEventListener("click", ({ target }) => navigation.pick([...drawer.children].indexOf(target.closest(".option"))));
  prompt.addEventListener("click", ({ target: { act } }) => {
    if (act === "place") navigation.seek();
    else if (act) navigation.enter(act);
  });
  addEventListener("pagehide", save);
  app.onReconnect = () => location.reload(); // the code of the page may be another one
  app.onChange = () => {
    navigation.forget();
    clearRead();
    redraw();
  };
  setInterval(() => progress?.(), 100);

  door.remove();
  addTooltip();
  chat.hidden = false;
  editor.open(state.draft ?? "");
  draw();
}

const app = createApp({}, { state: saved, quit });
const known = saved.token && await app.login({ token: saved.token }).then(() => true, () => false);
if (!known) await login(door, app.login);
openChat(app);
