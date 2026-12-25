/** The combinations of keys: how keys.js calls the ones that are pressed, and how a person reads them. */
const NAMES = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
const SIGNS = { Ctrl: "⌃", Cmd: "⌘", Alt: "⌥", Shift: "⇧" };
const isMac = navigator.platform.startsWith("Mac");

/** The main key of who did not choose one. */
export const MAIN = isMac ? "cmd" : "ctrl";

/** With the signs of a Mac, there. */
export const signs = (text) => isMac ? text.replace(/(Ctrl|Cmd|Alt|Shift)\+/g, (_, key) => SIGNS[key]) : text;

/** What was pressed, or nothing while it is only a Shift or another one like it. With Option a Mac writes a symbol, so the letter is the one of the key. */
export function combinationOf({ key, code, ctrlKey, metaKey, altKey, shiftKey }) {
  if (["Control", "Meta", "Alt", "Shift"].includes(key)) return;
  const name = NAMES[key] ?? (altKey ? code.replace(/^(Key|Digit)/, "") : key).toLowerCase();
  const held = [ctrlKey && "ctrl", metaKey && "cmd", altKey && "alt"].filter(Boolean);
  return [...held, ...(shiftKey && (held.length || key.length > 1) ? ["shift"] : []), name].join("+");
}
