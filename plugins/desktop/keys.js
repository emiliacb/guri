/**
 * The keys that the window gives to the navigation instead of to the field. The program needs them before they are pressed, so after each
 * change it gets the ones that would do something now. The rest are for the text, as in any app.
 */
const HISTORY = 100;

/** @param {{ app: any, navigation: any, field: any, window: any }} options */
export function createKeys({ app, navigation, field, window }) {
  const { state } = app;
  let at = -1; // the message of the history that is in the field, or -1
  let last;

  state.history ??= [];

  function look(step) {
    const next = Math.max(-1, Math.min(state.history.length - 1, at + step));
    if (next === at) return;
    at = next;
    field.set(state.history[at] ?? "");
  }

  /** Which ones are for the navigation now. */
  function wanted() {
    const side = ["left", "right"].map((where) => navigation.sidebar(where)).find((one) => one.focused);
    const { chosen } = navigation.drawer();
    if (side) return ["up", "down", "left", "right", "enter", "space", "tab", "escape", ...(side.rows[side.chosen]?.actions ?? []).map(({ key }) => key)];
    if (chosen >= 0) return ["up", "down", "tab", "enter", "escape"];
    if (navigation.picked() !== undefined) return ["up", "down", "enter", "escape"];
    return ["escape", ...(!field.text() ? ["up", "down", "left", "backspace"] : at < 0 ? [] : ["up", "down"])];
  }

  return {
    update() {
      const all = Object.fromEntries([...wanted(), "pageup", "pagedown"].map((key) => [key, key.startsWith("page") ? ["page", key === "pageup" ? -1 : 1] : ["press", key]]));
      if (JSON.stringify(all) === last) return;
      last = JSON.stringify(all);
      window.send({ keys: all });
    },
    press(key) {
      if (navigation.press(key === "space" ? " " : key)) return;
      if (key === "up") look(1);
      else if (key === "down") look(-1);
      else if (key === "enter") window.onSay({ act: ["send"] });
    },
    wrote() { at = -1; },
    remember(text) {
      at = -1;
      if (text && text !== state.history[0]) state.history = [text, ...state.history].slice(0, HISTORY);
    },
  };
}
