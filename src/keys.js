/** What the keys do, once for every screen: it is what ? shows, by parts, and what each part says of its keys. The browser loads this file too. */

/**
 * `keys` are the usual ones, with `main` in the place of the main key, which each person chooses. The ones with a `name` are shortcuts, which do the same from anywhere, and the ones
 * for the `terminal` are only there: the browser or the system already use them for something else. The ones of a `sidebar` are for the text while no sidebar has the keys.
 * The `fixed` ones are in the page of the browser too, but only with Ctrl, because with Cmd they are of the browser.
 * `short` is for the line below. In the settings the ones that are used `often` are seen first, and one with a `pair` shares its row with the shortcut of that name, which says what `both` do.
 * @typedef {{ keys: string, does: string, short?: string, name?: string, terminal?: boolean, fixed?: boolean, sidebar?: boolean, often?: boolean, pair?: string, both?: string }} Key
 * @type {Record<string, Key[]>}
 */
export const KEYS = {
  Anywhere: [
    { name: "search", keys: "main+k", does: "searches", often: true },
    { name: "home", keys: "main+g", does: "goes to the start screen", often: true },
    { name: "above", keys: "alt+up", does: "goes to the conversation above", often: true, pair: "below", both: "goes to the conversation above or below" },
    { name: "below", keys: "alt+down", does: "goes to the conversation below" },
    { name: "waits-above", keys: "alt+shift+up", does: "goes to the one above that waits for you", pair: "waits-below", both: "goes to the one above or below that waits for you" },
    { name: "waits-below", keys: "alt+shift+down", does: "goes to the one below that waits for you" },
    { name: "terminal-above", keys: "main+p", does: "goes to the conversation above", terminal: true, pair: "terminal-below", both: "also goes to the conversation above or below" },
    { name: "terminal-below", keys: "main+n", does: "goes to the conversation below", terminal: true },
    { name: "next-part", keys: "tab", does: "goes to the next part", short: "next part", terminal: true, pair: "part-before", both: "goes to the next part or to the one before" },
    { name: "part-before", keys: "shift+tab", does: "goes to the part before", terminal: true },
    { name: "sidebar", keys: "main+b", does: "shows or hides the left sidebar", often: true },
    { name: "options", keys: "main+o", does: "shows the options", short: "options", terminal: true, fixed: true },
    { name: "workspaces", keys: "main+l", does: "goes to the row of the workspaces", terminal: true },
    { keys: "alt+1 … alt+9", does: "goes to the workspace with that number", terminal: true },
    { name: "settings", keys: "main+t", does: "opens the settings", terminal: true },
    { name: "keys", keys: "?", does: "shows all the keys, with nothing written", short: "all the keys", often: true },
    { keys: "escape", does: "goes back, or stops the agent" },
  ],
  Text: [
    { keys: "enter", does: "sends" },
    { keys: "shift+enter", does: "starts a new line" },
    { keys: "cmd+enter", does: "saves a change in the page and the window, and Ctrl+Enter too in the page" },
    { keys: "up down", does: "bring back what you wrote" },
    { keys: "left right", does: "go to the sidebars, with nothing written" },
    { name: "messages", keys: "main+x", does: "chooses a message, to change it or to copy it", terminal: true, fixed: true },
  ],
  Sidebars: [
    { keys: "up down", does: "choose" },
    { keys: "right", does: "opens what is inside" },
    { keys: "left", does: "closes it" },
    { keys: "enter", does: "opens" },
    { keys: "space", does: "opens and stays", short: "stays" },
    { keys: "/", does: "goes to a channel by how its name starts" },
    { keys: "master", does: "takes a channel, a favorite or a part, by its title, and the arrows move it" },
    { keys: "+ -", does: "show more or fewer rows of a part, on its title", terminal: true },
    { keys: "ctrl+z", does: "undoes the last change of the parts, for some seconds", terminal: true },
    { name: "rename", keys: "main+r", does: "renames", terminal: true },
    { name: "edge-left", keys: "alt+shift+left", does: "moves its edge to the left", sidebar: true, pair: "edge-right", both: "moves the edge of a sidebar to the left or to the right" },
    { name: "edge-right", keys: "alt+shift+right", does: "moves its edge to the right", sidebar: true },
  ],
  Center: [
    { keys: "up down", does: "choose" },
    { keys: "left right", does: "go to another column, and to the filters of a board" },
    { keys: "master", does: "takes a card, and the arrows move it to another column or order it by hand. A file goes to a folder" },
    { keys: "enter", does: "opens" },
    { keys: "e", does: "changes a message" },
    { keys: "c", does: "copies it" },
    { keys: "q", does: "quotes it" },
    { keys: "t", does: "opens its thread" },
    { keys: "a", does: "adds the task that it offers, or shows the plugin that waits for a yes" },
    { keys: "d", does: "dismisses it, or refuses the plugin" },
    { keys: "o", does: "goes to that task once it is added" },
    { keys: "g", does: "goes to the one that it quotes" },
    { keys: "h", does: "shows its changes" },
    { keys: "x", does: "deletes it, if you wrote it" },
    { keys: "m", does: "shows a page as Source, Live preview or Preview", terminal: true },
    { keys: "/", does: "opens the search, on a page" },
  ],
};

const SHORTCUTS = Object.values(KEYS).flat().filter(({ name }) => name);
const SIGNS = { up: "↑", down: "↓", left: "←", right: "→" };
const said = (key) => SIGNS[key] ?? key[0].toUpperCase() + key.slice(1);

/** Some keys as they are read, like Ctrl+K or ↑ ↓. */
export const textOf = (keys) => keys.split(" ").map((one) => one.length === 1 ? one : one.split("+").map(said).join("+")).join(" ");

/** A key for the line below. A click on it presses it, if it is only one. */
export const hint = (keys, does) => ({ text: `${textOf(keys)} ${does}`, ...(!keys.includes(" ") && { key: keys === "space" ? " " : keys }) });

/** The hints for some keys, each one with what it does. */
export const hints = (does) => Object.entries(does).map(([keys, text]) => hint(keys, text));

/** The hints for some actions: Enter does the first one, and each one of the others has its key. */
export const hintsOfActions = (actions) => actions.map(({ title, key }, i) => i ? { text: `${key} ${title}`, key } : hint("enter", title));

/** How far the arrows go, in a list and to its sides. */
export const STEP = { up: -1, down: 1 };
export const ACROSS = { left: -1, right: 1 };

/** Up and Down choose another one of a list with `count` of them, from one end to the other. False for any other key. */
export function moves(list, key, count) {
  const step = STEP[key];
  if (step) list.chosen = (list.chosen + step + count) % count;
  return Boolean(step);
}

// ─── What a person changed ───────────────────────────────────────────────────────────────────────

/**
 * Only what is not the usual: `main`, and the combination of each shortcut by its name.
 * @typedef {{ main?: "ctrl" | "cmd" | "option", [name: string]: string | undefined }} Mine
 */
const MAINS = { ctrl: "ctrl", cmd: "cmd", option: "alt" };
export const COMBINATION = /^(main|ctrl|cmd|alt)\+(shift\+)?(up|down|left|right|tab|[^\s+A-Z])$/;
/** What no plugin can take: copy, paste, cut, undo, redo and select all, and what a terminal reads as another key or closes with. */
export const RESERVED = /^(main|ctrl|cmd)\+((shift\+)?[cdhijmvxyz]|a)$/;
const KEPT = { "ctrl+c": "closes the terminal", "ctrl+d": "closes the terminal", "ctrl+h": "is Backspace in a terminal", "ctrl+i": "is Tab in a terminal", "ctrl+j": "starts a new line in a terminal", "ctrl+m": "is Enter in a terminal" };
const refused = (text) => Object.assign(new Error(text), { fatal: true }); // what whoever asked reads, and is not a failure

/**
 * What a person has after changing one, or what is wrong with it. Without `keys` it goes back to the usual one, and without a name all of them do.
 * @param {Mine} mine
 * @returns {Mine}
 */
export function changed(mine, name, keys) {
  if (name === undefined) return {};
  const { [name]: _, ...others } = mine;
  const shortcut = SHORTCUTS.find((one) => one.name === name);
  if (!shortcut && name !== "main") throw refused(`there is no shortcut called ${name}`);
  if (!keys || keys === shortcut?.keys) return checked(others);
  if (!shortcut && !Object.hasOwn(MAINS, keys)) throw refused(`the main key can be ${Object.keys(MAINS).join(", ")}`);
  if (shortcut && !COMBINATION.test(keys)) throw refused("a shortcut is a letter, a number, a sign, an arrow or Tab with the main key, Ctrl, Cmd or Option. Alone they are to write and to move");
  return checked({ ...others, [name]: keys });
}

/** Without a main key of the person it is Ctrl in some screens and Cmd in others, and with Cmd it is Ctrl in the terminal. */
function checked(mine) {
  for (const main of mine.main === "option" ? ["alt"] : ["ctrl", "cmd"]) {
    const seen = new Map();
    for (const one of SHORTCUTS) {
      const { name, keys: usual } = one;
      const keys = (mine[name] ?? usual).replace("main", main);
      if (KEPT[keys]) throw refused(`${textOf(keys)} ${KEPT[keys]}`);
      if (seen.has(keys)) {
        const { does, terminal } = mine[name] ? seen.get(keys) : one;
        throw refused(terminal ? `those keys are already of a shortcut of the terminal, the one that ${does}. Choose others, or change that one first in the settings of a terminal` : `those keys are already of the one that ${does}`);
      }
      seen.set(keys, one);
    }
  }
  return mine;
}

/** What to know of the one that was changed, which works anyway. */
export function warningOf(mine, name) {
  const { terminal } = SHORTCUTS.find((one) => one.name === name) ?? {};
  const keys = mine[name] ?? "";
  if (/^alt\+(shift\+)?\w$/.test(keys.replace("main", MAINS[mine.main] ?? "ctrl"))) return "Many terminals of a Mac write a symbol with Option and a letter, until Option is set as Meta in their settings.";
  if (!terminal && /^(main|ctrl|cmd)\+[tnw]$/.test(keys)) return "The browser usually keeps that one for itself.";
}

/**
 * The shortcuts of the person in a screen.
 * @param {{ mine: () => Mine, terminal?: boolean, usual?: "ctrl" | "cmd", inSidebar?: () => boolean, added?: () => import("./additions.js").Addition[] }} options `usual` is the main key of who did not choose one, `inSidebar` whether a sidebar has the keys, and `added` what the + of the field has, whose `keys` are shortcuts too
 */
export function createShortcuts({ mine, terminal = false, usual = "ctrl", inSidebar = () => true, added = () => [] }) {
  /** Cmd does not arrive to a terminal. */
  const main = () => terminal && mine().main === "cmd" ? "ctrl" : MAINS[mine().main] ?? usual;
  const here = (keys) => keys.replace("main", main());
  const now = ({ name, keys }) => here(mine()[name] ?? keys);
  const has = (one) => terminal || !one.terminal;
  const listed = (one) => has(one) ? now(one) : one.keys.replace("main", "ctrl");

  /** The shortcut of a combination that was pressed, as the code calls it: its usual one with Ctrl, or `add` and the id of what the + has. It is empty for one that the person left, and nothing for what never was one. */
  function read(pressed) {
    const all = SHORTCUTS.filter((one) => has(one) && (!one.sidebar || inSidebar())).map((one) => ({ now: now(one), usual: one.keys.replace("main", "ctrl") }));
    const one = added().find(({ keys }) => keys && here(keys) === pressed);
    return all.find((one) => one.now === pressed)?.usual ?? (one && `add ${one.id}`) ?? (pressed.includes("+") && all.some(({ usual }) => usual === pressed) ? "" : undefined);
  }

  return {
    read,
    /** What is pressed for one that the + has, or nothing while that is of another shortcut. */
    ofAdded: ({ id, keys }) => keys && read(here(keys)) === `add ${id}` ? here(keys) : undefined,
    /** A combination as it is kept, with `main` if it has it. */
    kept: (pressed) => pressed.startsWith(`${main()}+`) ? pressed.replace(main(), "main") : pressed,
    textOf: (keys) => textOf(here(keys)),
    /** Hints for some of a part, by the name of a shortcut or by their keys. */
    hintsOf: (part, ...which) => which.map((one) => {
      const found = [...KEYS[part], ...KEYS.Anywhere].find(({ name, keys }) => one === (name ?? keys));
      return hint(now(found), found.short ?? found.does);
    }),
    /**
     * The list of ? as the items of a drawer, with a `header` for each part, and only the ones that say what is written.
     * @param {string} text
     * @param {{ master: string, press: (key: string) => void }} options `master` is the key that takes what the arrows move
     */
    listOf(text, { master, press }) {
      const word = text.trim().toLowerCase();
      const titleOf = (one) => textOf(listed(one).replace("master", master));
      return Object.entries(KEYS).flatMap(([part, all]) => {
        const found = Object.entries(Object.groupBy(all.filter((one) => has(one) || one.fixed), ({ does }) => does))
          .map(([does, [one, ...same]]) => ({ id: `${part} ${one.keys}`, title: [one, ...same].map(titleOf).join(" or "), help: does, run: () => one.name && part !== "Sidebars" && press(listed(one)) })) // those need a chosen row
          .filter(({ title, help }) => `${part} ${title} ${help}`.toLowerCase().includes(word));
        return found.length ? [{ id: part, title: part, help: "", header: true }, ...found] : [];
      });
    },
  };
}
