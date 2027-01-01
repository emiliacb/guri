/** What the + of the field has: the same list in every screen, with what the plugins add to it. The browser loads this file too. */

/** `image` is the name of its icon, and `keys` its shortcut, as keys.js writes them. */
const OWN = [
  { id: "images", title: "Images", image: "image", keys: "main+shift+a" },
  { id: "stickers", title: "Stickers", image: "sticker" },
  { id: "voice", title: "Write by voice", image: "microphone", keys: "main+shift+e" },
];
const IN_TERMINAL = { images: { title: "Image from the clipboard", keys: "ctrl+v" } }; // it has no picker of files, and does not get Ctrl+Shift

/**
 * @typedef {{ id: string, title: string, image?: string, keys?: string, run: () => void }} Addition
 * @param {object} options
 * @param {any} options.app
 * @param {any} options.field where the person writes, as createNavigation() takes it
 * @param {() => Record<string, (() => void) | undefined>} options.adds what this screen does for each one of guri, by its id. One without it is not in the list
 * @param {(path: string, input: object) => Promise<any>} options.edit asks the gateway, and says what went wrong
 * @param {any} options.shortcuts what createShortcuts() gives
 * @param {boolean} options.terminal
 */
export function createAdditions({ app, field, adds = () => ({}), edit, shortcuts, terminal }) {
  /** What the path of a plugin answers is written where the cursor is, unless the person went to another channel meanwhile: the field has the draft of that one. */
  async function bring(path) {
    const { channel } = app.state;
    const { text } = await edit(path, { channel: channel ?? undefined }) ?? {};
    if (text && app.state.channel === channel) field.replace("", text);
  }

  /** @returns {Addition[]} */
  function all() {
    const does = adds();
    const own = OWN.map((one) => ({ ...one, ...(terminal && IN_TERMINAL[one.id]), run: does[one.id] })).filter(({ run }) => run);
    return [...own, ...(app.me().additions ?? []).map((one) => ({ ...one, run: () => bring(one.id) }))];
  }

  return {
    all,
    /** For a menu: each one with the combination that is `pressed` for it, if it works, and its `key` as a person reads it. */
    list: () => all().map((one) => {
      const pressed = shortcuts.ofAdded(one);
      return { ...one, pressed, key: pressed && shortcuts.textOf(pressed) };
    }),
    /** What a shortcut does, if it is of one of these. Without a field to write in it does nothing. @returns {boolean} whether it is */
    press(shortcut, hasField) {
      const one = all().find(({ id }) => shortcut === `add ${id}`);
      if (hasField) one?.run();
      return Boolean(one);
    },
  };
}
