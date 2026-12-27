import { FORMATS } from "/ui.js";

/** The combinations of keys: how keys.js calls the ones that are pressed, and how a person reads them. */
const NAMES = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
const SIGNS = { Ctrl: "⌃", Cmd: "⌘", Alt: "⌥", Shift: "⇧" };
const isMac = navigator.platform.startsWith("Mac");

/** The main key of who did not choose one. */
export const MAIN = isMac ? "cmd" : "ctrl";

/** With the signs of a Mac, there. */
export const signs = (text) => isMac ? text.replace(/(Ctrl|Cmd|Alt|Shift)\+/g, (_, key) => SIGNS[key]) : text;

/** A letter with the key that an app of this computer uses for its own, as it is read. */
export const mainKey = (letter) => signs(`${isMac ? "Cmd" : "Ctrl"}+${letter.toUpperCase()}`);

/** What was pressed, or nothing while it is only a Shift or another one like it. With Option a Mac writes a symbol, so the letter is the one of the key. */
export function combinationOf({ key, code, ctrlKey, metaKey, altKey, shiftKey }) {
  if (["Control", "Meta", "Alt", "Shift"].includes(key)) return;
  const name = NAMES[key] ?? (altKey ? code.replace(/^(Key|Digit)/, "") : key).toLowerCase();
  const held = [ctrlKey && "ctrl", metaKey && "cmd", altKey && "alt"].filter(Boolean);
  return [...held, ...(shiftKey && (held.length || key.length > 1) ? ["shift"] : []), name].join("+");
}

/**
 * The shortcuts do the same from anywhere on the page, before what has the keys gets them. The ones of a format go first where one can be given: that field takes the event "format".
 * @param {any} field the one of the messages, which keeps its draft. Another one with something written would lose it
 * @param {any} shortcuts what navigation.shortcuts has
 * @param {(combination: string, shortcut: string) => void} press
 */
export function followShortcuts(field, shortcuts, press) {
  addEventListener("keydown", (event) => {
    const { target } = event;
    const combination = combinationOf(event);
    const format = event.isComposing ? undefined : FORMATS.flat().find(({ key }) => key && combination === `${MAIN}+${key}`);
    if (format && !target.dispatchEvent(new CustomEvent("format", { detail: format.name, cancelable: true }))) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const shortcut = combination && shortcuts.read(combination);
    if (!shortcut || event.isComposing || target.closest("ui-dialog-content, .waits")) return;
    if (target.isContentEditable && combination.length === 1) return;
    if (target.matches("input, textarea") && (combination.length === 1 || (!field.has(target) && !target.closest(".places") && target.value !== (target.start ?? "")))) return;
    event.preventDefault();
    event.stopPropagation();
    press(combination, shortcut);
  }, { capture: true });
}
