/**
 * The keys that the window gives to the navigation instead of to the field. The program needs them before they are pressed, so after each
 * change it gets the ones that would do something now. The rest are for the text, as in any app.
 */
import { KEYS } from "guri/ui";

const HISTORY = 100;
const SIGNS = { Ctrl: "⌃", Cmd: "⌘", Alt: "⌥", Shift: "⇧" };
const SHORTCUTS = Object.values(KEYS).flat().filter(({ name, terminal }) => name && !terminal).map(({ name }) => name);

/** What textOf() of the shortcuts says, with the signs of a Mac there. @param {string} main the main key of the window */
export const signs = (text, main) => main === "cmd" ? text.replace(/(Ctrl|Cmd|Alt|Shift)\+/g, (_, key) => SIGNS[key]) : text;

/** What the person presses for a shortcut, by its name in keys.js of the core. */
export const pressedFor = (shortcuts, name) => shortcuts.hintsOf("Sidebars", name)[0].key;
export const allPressed = (shortcuts) => SHORTCUTS.map((name) => pressedFor(shortcuts, name));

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
    const side = navigation.focused();
    const { chosen } = navigation.drawer();
    if (side) return ["up", "down", "left", "right", "enter", "space", "tab", "escape", "/", "ctrl+o", "ctrl+r", ...(side.rows[side.chosen]?.actions ?? []).map(({ key }) => key)];
    if (chosen >= 0) return ["up", "down", "tab", "enter", "escape", "ctrl+o"];
    if (navigation.picked() !== undefined) return ["up", "down", "left", "right", "enter", "escape", "ctrl+x", "ctrl+o"];
    return ["escape", "ctrl+x", "ctrl+o", ...(!field.text() ? ["up", "down", "left", "right", "backspace"] : at < 0 ? [] : ["up", "down"])];
  }

  return {
    /**
     * @param {Record<string, any>} [others] the ones of what is over the conversation, instead of its own
     * @param {Record<string, any>} [first] the ones that go before its own, while no sidebar has the keys
     * @param {Record<string, any>} formats the ones that give a format now, which go before the shortcuts
     * @param {boolean} [isFree] whether the shortcuts work now. One that is a letter is only for who writes nothing
     */
    update(others, first, formats, isFree) {
      const all = others ?? Object.fromEntries([...wanted(), "pageup", "pagedown"].map((key) => [key, key.startsWith("page") ? ["page", key === "pageup" ? -1 : 1] : ["press", key]]));
      if (!others && !navigation.focused()) Object.assign(all, first);
      if (isFree) for (const key of allPressed(navigation.shortcuts)) if (navigation.shortcuts.read(key) && (key.length > 1 || others || !field.text())) all[key.length > 1 || !others ? key : `free ${key}`] = ["press", key];
      if (isFree) for (const { pressed } of navigation.additions()) if (pressed) all[pressed] = ["press", pressed];
      Object.assign(all, formats);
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
