/** What the keys do, once for every screen: it is what ? shows, by parts, and what each part says of its keys. The browser loads this file too. */

/**
 * `keys` are the usual ones, with `main` in the place of the main key. The ones with a `name` are shortcuts, which do the same from anywhere, and the ones
 * for the `terminal` are only there: the browser or the system already use them for something else.
 * @typedef {{ keys: string, does: string, name?: string, terminal?: boolean }} Key
 * @type {Record<string, Key[]>}
 */
export const KEYS = {
  Anywhere: [
    { name: "search", keys: "main+k", does: "searches" },
    { name: "above", keys: "alt+up", does: "goes to the conversation above" },
    { name: "below", keys: "alt+down", does: "goes to the conversation below" },
    { name: "waits-above", keys: "alt+shift+up", does: "goes to the one above that waits for you" },
    { name: "waits-below", keys: "alt+shift+down", does: "goes to the one below that waits for you" },
    { name: "terminal-above", keys: "main+p", does: "goes to the conversation above", terminal: true },
    { name: "terminal-below", keys: "main+n", does: "goes to the conversation below", terminal: true },
    { name: "next-part", keys: "tab", does: "goes to the next part", terminal: true },
    { name: "part-before", keys: "shift+tab", does: "goes to the part before", terminal: true },
    { name: "sidebar", keys: "main+b", does: "shows or hides the left sidebar" },
    { name: "options", keys: "main+o", does: "shows the options", terminal: true },
    { name: "settings", keys: "main+t", does: "opens the settings", terminal: true },
    { name: "keys", keys: "?", does: "shows all the keys, with nothing written" },
    { keys: "escape", does: "goes back" },
  ],
  Text: [
    { keys: "enter", does: "sends" },
    { keys: "shift+enter", does: "starts a new line" },
    { keys: "up down", does: "bring back what you wrote" },
    { keys: "left right", does: "go to the sidebars, with nothing written" },
    { name: "messages", keys: "main+x", does: "chooses a message, to change it or to copy it", terminal: true },
  ],
  Sidebars: [
    { keys: "up down", does: "choose" },
    { keys: "right", does: "opens what is inside" },
    { keys: "left", does: "closes it" },
    { keys: "enter", does: "opens" },
    { keys: "space", does: "opens and stays" },
    { name: "rename", keys: "main+r", does: "renames", terminal: true },
  ],
  Center: [
    { keys: "up down", does: "choose" },
    { keys: "left right", does: "go to another column, or on the tabs to another agent" },
    { keys: "enter", does: "opens" },
    { keys: "e", does: "changes a message" },
    { keys: "c", does: "copies it" },
    { keys: "h", does: "shows its changes" },
  ],
};

const SIGNS = { up: "↑", down: "↓", left: "←", right: "→" };
const said = (key) => SIGNS[key] ?? key[0].toUpperCase() + key.slice(1);

/** What a key that was pressed is called in the list, like ctrl+k. */
export const pressedBy = (keys) => keys.replace("main", "ctrl");
/** Some keys as they are read, like Ctrl+K or ↑ ↓. */
export const textOf = (keys) => pressedBy(keys).split(" ").map((one) => one.length === 1 ? one : one.split("+").map(said).join("+")).join(" ");

/**
 * The list of ? as the items of a drawer, with a `header` for each part, and only the ones that say what is written.
 * @param {string} text
 * @param {{ terminal?: boolean, press: (key: string) => void }} options
 */
export function listOf(text, { terminal, press }) {
  const word = text.trim().toLowerCase();
  return Object.entries(KEYS).flatMap(([part, all]) => {
    const found = Object.entries(Object.groupBy(all.filter((one) => terminal || !one.terminal), ({ does }) => does))
      .map(([does, [one, ...same]]) => ({ id: `${part} ${one.keys}`, title: [one, ...same].map(({ keys }) => textOf(keys)).join(" or "), help: does, run: () => one.name && part !== "Sidebars" && press(pressedBy(one.keys)) })) // those need a chosen row
      .filter(({ title, help }) => `${part} ${title} ${help}`.toLowerCase().includes(word));
    return found.length ? [{ id: part, title: part, help: "", header: true }, ...found] : [];
  });
}
