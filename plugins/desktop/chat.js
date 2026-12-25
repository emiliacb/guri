/** What is seen after the login: it draws the window again when something changes, and does what the person asks for. */
import { createNavigation, createWork } from "guri/ui";
import { composerTree } from "./composer.js";
import { FLOATING, act, col, icon, row, text } from "./elements.js";
import { finderTree, keysTree } from "./finder.js";
import { goalTree, headerTree } from "./header.js";
import { createKeys, pressedFor, signs } from "./keys.js";
import { leftTree } from "./left.js";
import { PAGE, threadTree, workTree } from "./thread.js";

/**
 * @param {{ app: any, window: any }} options
 * @returns {{ hear: (said: any, focused: boolean) => void, close: () => void }}
 */
export function createChat({ app, window }) {
  const { state } = app;
  const field = {
    text: () => window.field("draft").text,
    before: () => window.field("draft").text.slice(0, window.field("draft").before),
    set: (words) => window.write("draft", words),
    /** Puts a word where there was the start of one, or where the cursor is. */
    replace(typed, word) {
      const { text: all, before } = window.field("draft");
      const start = all.slice(0, before - typed.length) + (/^@.*\S$/.test(word) ? `${word} ` : word);
      window.write("draft", start + all.slice(before), start.length);
    },
  };
  const copier = (words) => window.send({ copy: words });
  const navigation = createNavigation({ app, field, cards: () => [], copier, redraw, whole: true, main: "cmd", keys: "browser", hide: () => actions.side("left") });
  app.onAccount = undefined; // it would take the next message as the secret, and here there is nowhere to write one apart
  const work = createWork(app, redraw);
  const keys = createKeys({ app, navigation, field, window });
  let focused = true;
  let queued = false;
  let closed = false;
  let size = PAGE; // how many messages are drawn
  let far = false; // the end of the conversation is not seen
  let channel; // the one on the screen
  let small; // the field that is open over the others
  let from; // the key of what the field to find a channel opens next to
  let focus; // the field that gets the keys after the next draw, or none if it is empty
  let reached; // what the arrows chose the last time

  state.hidden ??= {}; // the sidebars that are not seen

  /** What the person presses for a shortcut, as it is read. */
  const keysOf = (name) => signs(navigation.shortcuts.textOf(pressedFor(navigation.shortcuts, name)));
  /** Whether the shortcuts work: not while the list of the keys has them. */
  const isFree = () => !navigation.small()?.list;

  function toast() {
    const words = state.notice || navigation.done();
    if (!words || navigation.small()?.place) return undefined;
    return row({ pin: [60, 0, null, 0], center: true }, row({ key: "toast", w: 400, pl: 14, pr: 9, py: 11, gap: 9, radius: 11, middle: false, fill: "raised", border: "line", shadow: FLOATING, enter: true, role: "status", label: words },
      !state.notice && row({ pt: 2 }, icon("check", { color: "good" })), text(words, { size: 13.5, wrap: true, grow: 1, basis: 0, shrink: true }), row({ h: 20 }, act("x", "Close", ["quiet"]))));
  }

  /** Before the trees, because the field is born with the first one that has it. */
  function followSmall() {
    const now = navigation.small();
    if (now === small) return;
    window.forget("find");
    if (now) window.write("find", now.start);
    focus = now ? "find" : "draft";
    small = now;
    if (!now) from = undefined;
  }

  function drawOver() {
    const over = small?.list ? keysTree(navigation.drawer(), small) : small?.place ? finderTree(app, navigation.drawer(), small, from ?? "place", state.notice) : undefined;
    window.show("over", over);
  }

  function draw() {
    app.look(focused);
    if (channel !== state.channel) {
      [channel, size, far] = [state.channel, PAGE, false];
      window.send({ title: app.titleOf(channel) || "guri" });
      focus = "draft";
    }
    followSmall();
    work.follow();
    const messages = app.messages(channel);
    const queue = work.queued(channel);
    const seen = !state.hidden.left;
    const drawer = navigation.drawer();
    const sidebar = navigation.sidebar("left", seen);
    drawClocks();
    window.show("root", row({ key: "chat", wide: true, tall: true, middle: false },
      seen && leftTree(app, sidebar, keysOf("search")),
      col({ key: "centre", grow: 1, basis: 0, shrink: true, tall: true },
        headerTree(app, { left: seen, isNew: navigation.news().left, keys: keysOf("sidebar") }),
        goalTree(app),
        threadTree(app, messages.filter(({ id }) => !queue.some((one) => one.id === id)), { size }),
        composerTree(app, { ways: navigation.ways(), written: field.text(), words: drawer.items.length && !small?.place ? drawer : undefined, waiting: queue, busyWith: work.busyWith, far })),
      toast()));
    drawOver();
    keys.update(small ? {} : undefined, isFree());
    follow();
    if (focus !== undefined) window.send({ focus }); // the last one, when what has it is there and nothing is over it
    focus = undefined;
  }

  /** What the arrows choose is always seen. */
  function follow() {
    const { chosen: at } = navigation.drawer();
    const next = at >= 0 ? `word ${at}` : "";
    if (next !== reached && next) window.send({ reveal: next });
    reached = next;
  }

  /** What changes each second, apart from the rest. */
  function drawClocks() {
    window.show("work", workTree(app.work(channel), work.lasts(channel)));
  }

  function redraw() {
    if (queued || closed) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      if (!closed) draw();
    });
  }

  function send() {
    if (navigation.press("enter")) return;
    const words = field.text().trim();
    keys.remember(words);
    field.set("");
    window.send({ end: `thread ${channel}` });
    navigation.submit(words);
  }

  const actions = {
    row: (id, where = "left") => navigation.click(where, id),
    unfold: (id) => navigation.unfold("left", id),
    seek(start, at) {
      from = at;
      navigation.seek(start ?? undefined);
    },
    step: (by) => navigation.type(window.field("find").text, by),
    found: () => navigation.finish(window.field("find").text),
    leave: () => navigation.leave(),
    word: (i) => navigation.pick(i),
    go: (id) => navigation.open(id),
    enter: (where) => navigation.enter(where),
    side(where) { state.hidden[where] = !state.hidden[where]; },
    stop: () => app.work(channel) && navigation.edit("DELETE /channels/:channel/turn", { channel }),
    before: () => { size += PAGE; },
    say: (words) => navigation.submit(words),
    mention() {
      navigation.close();
      navigation.press("@"); // so a list that Escape closed can open again
      field.replace("", /\S$/.test(field.before()) ? " @" : "@");
      window.send({ focus: "draft" });
    },
    async take(id, edits) {
      const back = await navigation.edit("DELETE /messages/:id", { id });
      if (back && edits) field.set([back.text, field.text()].filter(Boolean).join("\n"));
    },
    send,
    end: () => window.send({ end: `thread ${channel}` }),
    page: (by) => window.send({ page: `thread ${channel}`, by }),
    press(key) {
      if (!navigation.shortcuts.read(key) || isFree()) keys.press(key);
    },
    open: (link) => /^https?:|^mailto:/i.test(link) && window.send({ open: link }),
    copy: (words) => navigation.copy(words, copier),
    focus: (key) => window.send({ focus: key }),
    /** A notification that was clicked. */
    told(id) {
      window.send({ front: true });
      navigation.open(id);
    },
    quiet: () => { state.notice = ""; },
  };

  function hear(said, isFocused) {
    focused = isFocused !== false;
    if (said.typed === "find") navigation.type(said.text);
    if (said.typed === "draft") {
      keys.wrote();
      navigation.press("typed");
    }
    const [name, ...given] = said.act ?? [];
    if (name === "scrolled") far = Boolean(said.far);
    else if (name && Object.hasOwn(actions, name)) actions[name](...given);
    redraw();
  }

  const clock = setInterval(drawClocks, 500);

  app.onChange = redraw;
  app.onNotify = ({ channel: id, title, text }) => window.send({ notify: { id: String(id), title, text } });
  window.show("over");
  draw();

  return {
    hear,
    close() {
      closed = true;
      clearInterval(clock);
      app.onChange = app.onSettings = app.onNotify = () => {};
      window.send({ keys: {} });
    },
  };
}
