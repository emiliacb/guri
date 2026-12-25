/** What is seen after the login: it draws the window again when something changes, and does what the person asks for. */
import { createNavigation } from "guri/ui";
import { FLOATING, act, col, icon, row, text } from "./elements.js";
import { headerTree } from "./header.js";
import { leftTree } from "./left.js";

/**
 * @param {{ app: any, window: any }} options
 * @returns {{ hear: (said: any, focused: boolean) => void, close: () => void }}
 */
export function createChat({ app, window }) {
  const { state } = app;
  const copier = (words) => window.send({ copy: words });
  const field = { text: () => "", before: () => "", set() {}, replace() {} }; // nobody writes here yet
  const navigation = createNavigation({ app, field, cards: () => [], copier, redraw, whole: true, main: "cmd", keys: "browser", hide: () => actions.side("left") });
  let focused = true;
  let queued = false;
  let closed = false;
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
      channel = state.channel;
      window.send({ title: app.placeName(channel) || "guri" });
    }
    const seen = !state.hidden.left;
    const sidebar = navigation.sidebar("left", seen);
    window.show("root", row({ key: "chat", wide: true, tall: true, middle: false },
      seen && leftTree(app, sidebar),
      col({ key: "centre", grow: 1, basis: 0, shrink: true, tall: true },
        headerTree(app, { left: seen, isNew: navigation.news().left }),
        channel === null && col({ grow: 1, basis: 0, wide: true, center: true }, text("No channel is open", { size: 15, weight: 600 }))),
      toast()));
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

  app.onChange = redraw;
  app.onNotify = ({ channel: id, title, text }) => window.send({ notify: { id: String(id), title, text } });
  window.show("over");
  draw();

  return {
    hear,
    close() {
      closed = true;
      app.onChange = app.onSettings = app.onNotify = () => {};
      window.send({ keys: {} });
    },
  };
}
