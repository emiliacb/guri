/** What is seen after the login: it draws the window again when something changes, and does what the person asks for. */
import { createNavigation } from "guri/ui";
import { FLOATING, act, col, icon, row, text } from "./elements.js";
import { goalTree, headerTree } from "./header.js";
import { leftTree } from "./left.js";
import { PAGE, threadTree, workTree } from "./thread.js";
import { createWork } from "./work.js";

/**
 * @param {{ app: any, window: any }} options
 * @returns {{ hear: (said: any, focused: boolean) => void, close: () => void }}
 */
export function createChat({ app, window }) {
  const { state } = app;
  const copier = (words) => window.send({ copy: words });
  const field = { text: () => "", before: () => "", set() {}, replace() {} }; // nobody writes here yet
  const navigation = createNavigation({ app, field, cards: () => [], copier, redraw, whole: true, main: "cmd", keys: "browser", hide: () => actions.side("left") });
  const work = createWork(app);
  let focused = true;
  let queued = false;
  let closed = false;
  let size = PAGE; // how many messages are drawn
  let channel; // the one on the screen

  state.hidden ??= {}; // the sidebars that are not seen

  function toast() {
    const words = state.notice || navigation.done();
    if (!words) return undefined;
    return row({ pin: [60, 0, null, 0], center: true }, row({ key: "toast", w: 400, pl: 14, pr: 9, py: 11, gap: 9, radius: 11, middle: false, fill: "raised", border: "line", shadow: FLOATING, enter: true, role: "status", label: words },
      !state.notice && row({ pt: 2 }, icon("check", { color: "good" })), text(words, { size: 13.5, wrap: true, grow: 1, basis: 0, shrink: true }), row({ h: 20 }, act("x", "Close", ["quiet"]))));
  }

  function draw() {
    app.look(focused);
    if (channel !== state.channel) {
      [channel, size] = [state.channel, PAGE];
      window.send({ title: app.placeName(channel) || "guri" });
    }
    work.follow();
    const seen = !state.hidden.left;
    const sidebar = navigation.sidebar("left", seen);
    drawClocks();
    window.show("root", row({ key: "chat", wide: true, tall: true, middle: false },
      seen && leftTree(app, sidebar),
      col({ key: "centre", grow: 1, basis: 0, shrink: true, tall: true },
        headerTree(app, { left: seen, isNew: navigation.news().left }),
        goalTree(app),
        threadTree(app, app.messages(channel), { size })),
      toast()));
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

  const actions = {
    row: (id, where = "left") => navigation.click(where, id),
    unfold: (id) => navigation.unfold("left", id),
    go: (id) => navigation.open(id),
    side(where) { state.hidden[where] = !state.hidden[where]; },
    before: () => { size += PAGE; },
    open: (link) => /^https?:|^mailto:/i.test(link) && window.send({ open: link }),
    copy: (words) => navigation.copy(words, copier),
    /** A notification that was clicked. */
    told(id) {
      window.send({ front: true });
      navigation.open(id);
    },
    quiet: () => { state.notice = ""; },
  };

  function hear(said, isFocused) {
    focused = isFocused !== false;
    const [name, ...given] = said.act ?? [];
    if (name && Object.hasOwn(actions, name)) actions[name](...given);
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
