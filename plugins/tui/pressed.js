/** What a terminal sends for each key, with the names that navigation.press() takes. */

const KEYS = { "\x7f": "backspace", "\b": "backspace", "\x1b[A": "up", "\x1b[B": "down", "\x1b[C": "right", "\x1b[D": "left", "\r": "enter", "\t": "tab", "\x1b": "escape", "\x1b[Z": "shift+tab" };

/**
 * The name of a key, or what arrived if it has none. Ctrl+C and Ctrl+D have none: the editor closes the screen with them.
 * @param {string} part
 */
export function nameOf(part) {
  const key = part.replace(/^\x1bO/, "\x1b[");
  const [, some, arrow] = key.match(/^\x1b\[1;([2-8])([A-D])$/) ?? key.match(/^\x1b(\x1b)\[([A-D])$/) ?? [];
  const held = some === "\x1b" ? 2 : Number(some) - 1; // Shift is 1, Alt 2 and Ctrl 4
  if (arrow) return `${held & 4 ? "ctrl+" : ""}${held & 2 ? "alt+" : ""}${held & 1 ? "shift+" : ""}${KEYS[`\x1b[${arrow}`]}`;
  if (KEYS[key]) return KEYS[key];
  if (/^[\x01\x02\x05-\x1a]$/.test(key)) return `ctrl+${String.fromCharCode(key.charCodeAt(0) + 96)}`;
  const [, letter] = key.match(/^\x1b([^\x00-\x20\x7f])$/u) ?? [];
  return letter ? `alt+${letter === letter.toLowerCase() ? "" : "shift+"}${letter.toLowerCase()}` : part;
}
