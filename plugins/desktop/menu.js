/** The menus: the one that is open over the window, and what guri adds to the menu bar. */
import { CORNER, FLOATING, act, away, col, counter, dot, icon, row, text } from "./elements.js";
import { allPressed, pressedFor } from "./keys.js";

const BOX = { minw: 200, maxw: 300, pad: 6, radius: CORNER.large, fill: "floating", border: "line", shadow: FLOATING, enter: "menu", role: "menu" };
const isAt = (one, other) => one.join() === other.join();
/** A menu that can be longer than the window goes through its rows. */
const listed = (long, rows) => long ? col({ key: "menu list", scroll: "y", maxh: 420, shrink: true, wide: true }, rows) : rows;

/**
 * One at a time. The arrows go through it, and what an option has inside is in another one at its side.
 * @param {{ redraw: () => void, focus: (key: string) => void }} on
 */
export function createMenu({ redraw, focus }) {
  let shown; // the row of a long menu that has to be seen
  let menu;

  const all = () => menu.groups().flat();
  /** The options where the last number of a path chooses. */
  const around = (at) => at.slice(0, -1).reduce((options, i) => options[i].inside, all());

  function close() {
    const { back = "draft" } = menu.place;
    menu = undefined;
    focus(back);
  }

  function lineNode({ title, key, image, checked, inside, cut, quiet, news, named, more }, at) {
    const isOpen = inside && at.every((i, depth) => i === menu.chosen[depth]);
    return row({ key: `menu ${at.join(" ")}`, h: 32, wide: true, pl: checked === undefined ? 9 : 34, pr: 9, gap: 9, radius: CORNER.small, role: "menuitem", label: named ? `${title}, ${named} for you` : news ? `${title}, something new` : quiet ? `${title}, ${key}` : title, checked, ...(inside && { expanded: isOpen }), ...((isOpen || isAt(at, menu.chosen)) && { fill: "hover" }), ...(more && { group: true, alt: ["menu", "more", ...at] }), near: ["menu", "near", ...at], do: ["menu", "pick", ...at] },
      checked && icon("check", { size: 14, color: "text", pin: [9, null, null, 10] }), image && icon(image), text(title, { ...(cut && { cut: true, shrink: true }), ...(quiet && { color: "quiet" }) }), col({ grow: 1 }), (named || news || key) && row({ gap: 9, center: true, ...(more && { unhovered: true }) }, named ? counter(named) : news && dot(), key && text(key, { size: 12, color: "quiet" })), more && row({ pin: [4, 4, null, null], hovered: true }, act("more", "What to do with it", ["menu", "more", ...at])), inside && [icon("chevron-right", { size: 12 }), col({ key: `beside ${at.join(" ")}`, pin: [-6, 0, null, null], w: 1, h: 1 })]);
  }

  function open(title, groups, place) {
    menu = { title, groups, place, chosen: [] };
    shown = `menu ${all().findIndex(({ checked }) => checked)}`;
    focus("");
    redraw();
  }

  const does = {
    close,
    near: (...at) => { menu.chosen = at; },
    pick(...at) {
      const { run, inside } = around(at)[at.at(-1)];
      if (inside) return void (menu.chosen = at);
      close();
      run();
    },
    /** What can be done with what an option is about takes the place of the menu. */
    more(...at) {
      const { title, more } = around(at)[at.at(-1)];
      open(title, more, menu.place);
    },
    step(by) {
      const at = menu.chosen.length ? menu.chosen : [by < 0 ? 0 : -1];
      const { length } = around(at);
      if (!length) return;
      menu.chosen = [...at.slice(0, -1), (at.at(-1) + by + length) % length];
      shown = `menu ${menu.chosen.join(" ")}`;
    },
    enter: () => does.inside(false) || (menu.chosen.length && does.pick(...menu.chosen)),
    /** Into what the option has inside, to the one that it has now, or to what can be done with it. */
    inside(takesMore = true) {
      const { inside, more } = (menu.chosen.length && around(menu.chosen)[menu.chosen.at(-1)]) || {};
      if (more && takesMore) does.more(...menu.chosen);
      if (inside) menu.chosen = [...menu.chosen, Math.max(0, inside.findIndex(({ checked }) => checked))];
      return Boolean(inside);
    },
    back: () => { if (menu.chosen.length > 1) menu.chosen = menu.chosen.slice(0, -1); },
  };

  return {
    isOpen: () => Boolean(menu),
    /** Whether the one of that key is open. */
    isAt: (key) => menu?.place.key === key,
    seen: () => menu?.place.long ? shown : undefined,
    keys: { up: ["menu", "step", -1], down: ["menu", "step", 1], right: ["menu", "inside"], left: ["menu", "back"], enter: ["menu", "enter"], space: ["menu", "enter"], escape: ["menu", "close"], tab: ["menu", "close"] },
    /**
     * @param {string} title the name of what it is for
     * @param {() => any[][]} groups of options, as navigation.options() gives them, with an `image` if they have an icon, and with `more`, which gives the groups of what can be done with what they are about. They are asked for each time that it is drawn
     * @param {{ key?: string, side?: string, align?: string, x?: number, y?: number, back?: string }} place what it goes next to, or a point, and the field that gets the keys `back`
     */
    open,
    act: (what, ...given) => menu && does[what](...given),
    tree() {
      const { title, groups, place: { key = "menu place", side = "bottom", align = "start", x, y, long }, chosen } = menu;
      const beside = [];
      for (let depth = 1, options = all(); depth <= chosen.length && options[chosen[depth - 1]]?.inside; depth++) {
        const { inside, about } = options[chosen[depth - 1]];
        beside.push({ at: chosen.slice(0, depth), options: options = inside, about });
      }
      let count = 0;
      return [x !== undefined && col({ key, pin: [y, null, null, x], w: 1, h: 0 }), away(key, ["menu", "close"]),
        col({ key: "menu", ...BOX, over: { key, side, align, gap: 4 }, label: title || "Choices" }, title && text(title, { size: 12.5, color: "quiet", px: 9, pt: 4, pb: 5, wrap: true }),
          listed(long, groups().map((group, i) => [i > 0 && col({ h: 11, px: 4, py: 5, wide: true }, col({ h: 1, fill: "line", wide: true })), group.map((option) => lineNode(option, [count++]))]))),
        beside.map(({ at, options, about }) => col({ key: `menu inside ${at.join(" ")}`, ...BOX, over: { key: `beside ${at.join(" ")}`, side: "right", align: "start", gap: 0 } }, about && text(about, { size: 12.5, color: "quiet", px: 9, pt: 4, pb: 5, wrap: true }), options.map((option, i) => lineNode(option, [...at, i]))))];
    },
  };
}

const BAR = [
  { title: "Settings", keys: "main+,", do: ["settings"] },
  { menu: "File", title: "Search", name: "search" },
  { menu: "File", title: "New Channel", keys: "main+n", do: ["seek", "#", ""] },
  { menu: "File", title: "Attach Images", keys: "main+shift+a", do: ["images"] },
  { menu: "View", title: "Left Sidebar", name: "sidebar" },
  { menu: "View", title: "Right Sidebar", keys: "main+ctrl+r", do: ["side", "right"] },
  { menu: "View", title: "Conversation Above", name: "above" },
  { menu: "View", title: "Conversation Below", name: "below" },
  { menu: "View", title: "All the Keys", name: "keys" },
  { menu: "Channel", title: "Stop the Agent", keys: "main+.", do: ["stop"] },
  { menu: "Channel", title: "Change Your Last Message", keys: "main+e", do: ["edit", "start"] },
  { menu: "Channel", title: "Go to the End", keys: "main+down", do: ["end"] },
];

/**
 * What guri adds to the menu bar. What is a shortcut has its `name`, and the rest the usual keys of the system, unless the person gave them to a shortcut.
 * @param {any} shortcuts what navigation.shortcuts has
 * @param {boolean} isWaiting whether a combination is being chosen, and then the menu bar takes none
 * @param {string[]} taken the ones that are of something else now
 * @param {string} main the main key of the window
 */
export const barOf = (shortcuts, isWaiting, taken, main) => BAR.map(({ name, keys: usual, ...item }) => {
  const keys = usual?.replace("main", main);
  const own = name ? pressedFor(shortcuts, name) : allPressed(shortcuts).includes(keys) ? "" : keys;
  return { ...item, ...(name && { do: ["press", own] }), keys: isWaiting || own.length === 1 || taken.includes(own) ? "" : own };
});
