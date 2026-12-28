/**
 * What a tree is made of. draw.rs makes each node, and these are all the names that one can have:
 *   - t: row, col, text, field, note, which is the field of Rubric, icon, image, table, which has so many `columns`, or part, which is the tree of that name. sides has both sidebars and what is between them, places what one of them has, as `group`s with the `head` of each part, start the button that the header begins with, on the line of a conversation as wide as the `column` of sides, and tools what is at the end of the header: sides.js makes them. `in` is what it has inside, and `key` names it.
 *   - its place: w h minw minh maxw maxh (with `leaves`, what the window keeps below and over it) grow shrink basis pad px py pt pr pb pl gap wide tall whole middle center baseline end between flow,
 *     `pin` with the distance to each side, `over` with the `key` that it goes next to, which is "selection" for where what is selected in the field of Rubric starts, and `scroll`: y, x, or end when it stays at its end, with `sharp` if what scrolls is cut there and does not fade.
 *   - its look: fill hover color border edge focused glow sides radius round shadow opacity size weight line track mono tabular italic wrap pretty anywhere mid right cut lines, clips (what goes out of it is not seen), `group` with `hovered` and
 *     `unhovered` for what is only seen with the mouse over the group, or without it, and with `lit` for the color that it has then, and pulse. `thick` is how wide the border is, `edge` the one with the mouse over it, `focused` the one with the keys inside, `glow` what is around it then, `ring` says that the arrows chose it, and a group is then as with the mouse over it, also with `chosen`, which has no ring, and `keyed` that it is only seen by who uses the keys. `sides` is a border by side, of its color or of the one of the lines. `radius` can be one for each corner, and its curve is the one of Apple, but in what is `round`: a circle or a capsule. A color is one of colors.js, or "#light|#dark", with "/50" for its opacity.
 *   - how it moves: enter, which is how it opens and closes: menu, dialog, shade, notice, question, found, line or card. `grows` takes it, and what is in it, from one size to another: true while it opens, and false, faster, while it closes. `raised` is over all the rest. What leaves a node that `cuts` does it at once. A line goes to its new place, and a card also to another list, if the list that has it `moves`, which it says as true or false. The rest is there at once; behind (all of the window, below what goes next to that `key`); turn (degrees); x (points to the right, and `lasts` the milliseconds that it, or a line that goes to its place, takes) y (points down, at once and over the others) shown (or not, without leaving its place); sinks (a bit, while it is pressed); with (only seen while that field has the keys); fades (the milliseconds that what is `hovered` takes).
 *   - what it is for who does not see it: role label checked expanded level help helpkeys. The help of a text that can be cut only shows while it is.
 *   - what it does: do rest (a click where there is nothing else) alt near (the mouse is over it) drop carries (what the mouse takes with it, which can be left in one that `takes` it, if the first word there is the one of `to`, and that says it too, also with the `place` between two cards where it goes, which is drawn as a line: `at` which one of its `column` it is, the key of what is lit `in` it, and whether it takes one of `any` column) scrolled (it went more than half of its height from its end, or came back; `far` is which one it knows, and `early` what it does when its beginning is near) spy (of what scrolls a page: when it scrolls it says "read" with the last title, of `count`, that is over its top, whether it is at its end and whether it is scrolled, unless that is what it `was`) stays (it sticks to the top with `small` of it in view, which `face` comes over; `swaps` if it cannot hold while it shrinks, `do` when it is small and clicked, `top` where the screen begins) keys modal submit pull (the mouse takes it to a side, with the `step`, how far `by`, the `clicks` and where in the node it is `at`, from 0 to 1. One that `aims` has a cross for the mouse) tells (what a node that `carries` says with start, and with dropped, escaped or left when it ends, and one that `takes` when something is over it). Each one is what the window says back when it happens. With `clicks` at the root a click takes the keys from the field, and Tab goes on from it. `off` if it cannot now. A field that is `idle` leaves the mouse and the keys to what it is in. One whose text is `picked` is born with it selected, and one that is `away` has no caret, because the arrows are for something else.
 * An image has its `name`, what is seen `instead` if it cannot be read, and in `maxw` and `maxh` how large it is, or smaller where it does not fit.
 * A text has `s`, or `runs` of texts, each one with its weight, italic, mono, strike, color, fill, do, help, and the color of the line `under` it. One with `do` is a link, which has a line also under the mouse or the keys. `select` lets the mouse take it, and `together` all the ones inside.
 */
import { answeredIn, colorOf, critterOf, pictureOf, quotedText, turnOf } from "guri/ui";

/** The radii of the corners, which are the ones of page.css. What is inside of another thing has its radius less the space between them. */
export const CORNER = { mark: 4, small: 6, medium: 8, large: 12, huge: 16, avatar: 0.25 };

/** Shadows: how low, how blurred, how dark by day and by night, and how much wider than what has it, which is nothing if it does not say it. */
export const LOW = [1, 2, 0.05, 0.05];
export const FLOATING = [8, 30, 0.14, 0.5];

const inside = (children) => children.flat(Infinity).filter(Boolean);

export const row = (props, ...children) => ({ t: "row", middle: true, ...props, in: inside(children) });
export const col = (props, ...children) => ({ t: "col", ...props, in: inside(children) });
export const text = (s, props) => ({ t: "text", s: String(s ?? ""), color: "text", ...(props?.wrap && { anywhere: true }), ...props });
/** A link that is said as it is. */
export const linkText = (href, props) => ({ t: "text", runs: [{ s: href, do: ["open", href] }], ...props });
export const icon = (name, props) => ({ t: "icon", name, size: 16, color: "quiet", ...props });
export const part = (name, props) => ({ t: "part", name, ...props });
export const space = (props) => ({ t: "col", grow: 1, ...props });
export const dot = (color = "accent", props) => ({ t: "col", w: 7, h: 7, radius: 4, round: true, fill: color, ...props });

/** The arrow of what opens in place or a menu: down, and up while that is open. */
export const arrow = (isOpen, props) => icon("chevron-down", { ...props, turn: turnOf(isOpen) });

/** How many there are of something that waits for the person. */
export const counter = (count) => row({ h: 18, minw: 18, px: 5, radius: 9, round: true, center: true, fill: "accent" }, text(count, { size: 11.5, line: 18, weight: 600, tabular: true, color: "onaccent" }));

/** There is something new in what it is over, apart from it by a line of the back. */
export const badge = (top, right, props) => row({ pin: [top - 2, right - 2, null, null], pad: 2, radius: 6, round: true, fill: "back" }, dot("accent", props));

/** Pulls a sidebar to make it wider. It is over the conversation too, and beside what scrolls. */
export const edge = (where) => row({ key: `edge ${where}`, pin: where === "right" ? [0, null, 0, -3] : [0, -6, 0, null], w: 8, group: true, pull: ["width", where] }, col({ pin: [0, null, 0, 1], w: 2, fill: "accent", hovered: true, fades: 150 }));

/** All of the window behind what is open next to something, where a click closes it. */
export const away = (key, action) => col({ key: "away", behind: key, wide: true, tall: true, rest: action });

/** What asks for something, in the middle of the window, with all the rest darker. What closes goes by itself, so they are not one inside the other. */
export const dialog = (props, leave, ...children) => [
  col({ key: "shade", pin: [0, 0, 0, 0], fill: "#00000052", enter: "shade" }),
  col({ key: `place of ${props.key}`, pin: [0, 0, 0, 0], middle: true, center: true, modal: leave, enter: "dialog" }, col({ radius: CORNER.huge, fill: "raised", border: "line", shadow: [16, 50, 0.25, 0.25], role: "dialog", ...props }, children)),
];

/** A quiet text that does something, with a line below while the mouse is over it. */
export const quietLink = (label, action, size, props = {}) => row({ group: true, role: "button", label, do: action, radius: CORNER.mark, ...props }, text(label, { size, color: "quiet", lit: "text", ...(props.shrink && { wrap: true, shrink: true }) }), col({ pin: [null, 0, size > 12 ? 1 : 0, 0], h: 1, fill: "text", hovered: true }));

/** A square with an icon. */
export const iconButton = (name, label, action, { size = 17, turn, color, ...props } = {}) => row({ w: 28, h: 28, radius: CORNER.small, center: true, group: true, hover: "hover", sinks: true, role: "button", label, do: action, ...props }, icon(name, { size, turn, lit: color ?? "text", ...(color && { color }) }));

export const ROW = 32; // how high each row and title of a sidebar is
export const SPACE = 2; // between two of them

/** A smaller one, in a row. */
export const act = (name, label, action, props) => iconButton(name, label, action, { size: 15, w: 24, h: 24, radius: CORNER.small, ...props });

const RAISED = "#f4f3f2|#302d29"; // `hover` over `raised`, because the program puts one in the place of the other

/** A button with a text. `lead` goes before it and `after` after it, `ink` is another color for it, and `sign` the size of its icon. @param {"" | "primary" | "danger"} [kind] */
export const button = (label, action, kind = "", { small, lead, after, icon: name, sign = small ? 13 : 15, ink = "text", ...props } = {}) => {
  const color = kind ? "onaccent" : ink;
  return row({
    ...(small ? { h: 26, px: 10, gap: 5, radius: CORNER.small } : { h: 32, px: 13, gap: 7, radius: CORNER.medium }), center: true, sinks: true, role: "button", label, do: action, key: `button ${label}`, shadow: LOW,
    ...(kind ? { fill: kind === "danger" ? "bad" : "accent" } : { border: "strong", fill: "raised", hover: RAISED }), ...props,
  }, lead, name && icon(name, { size: sign, color }), text(label, { size: small ? 13 : 14, weight: 500, color }), after);
};

/** What a message quotes, in a line. A click goes to it, if it is there. */
export const quoteNode = (quote, props) => row({ gap: 9, shrink: true, group: true, ...props }, col({ w: 2, h: 19, fill: "strong" }), { t: "text", runs: [...(quote.author ? [{ s: `${answeredIn(quote)} `, weight: 600 }] : []), { s: quotedText(quote) }], size: 13.5, line: 19, color: "quiet", lit: "text", cut: true, shrink: true });

/** Around the text that the arrows chose. */
export const around = (out, radius) => col({ pin: [-out, -out, -out, -out], radius, ring: true });

/** A field with its box. */
export const field = (key, { fill = "raised", py = 8.5, ...props }) => col({ radius: CORNER.medium, glow: "accent/18", wide: true }, col({ border: "strong", focused: "accent", radius: CORNER.medium, fill, px: 12, py, wide: true }, { t: "field", key, size: 14, color: "text", wide: true, ...props }));

const MOST = 14; // lines that are seen of a long field

const saveButtons = (save, cancel) => row({ gap: 8 }, button("Cancel", cancel, "", { small: true, key: "cancel the change" }), button("Save", save, "primary", { small: true, key: "save the change" }));

const problemNode = (problem) => problem && text(problem, { size: 13, color: "bad", wrap: true, role: "status" });

/** Where a long text is written again, in the place where it is read. `line` is how tall each line is. */
export const longField = (key, { label, value, size = 14, line, problem }, save, cancel) => col({ key: `writing ${key}`, wide: true, gap: 8 },
  field(key, { label, value, size, line, long: true, keys: { escape: cancel, "cmd+enter": save }, py: 10, minh: Math.min(MOST, value.split("\n").length + 2) * line, maxh: MOST * line, fill: "back" }),
  problemNode(problem),
  row({ gap: 8, wide: true, end: true }, saveButtons(save, cancel)));

/** The field of Rubric, or without one for this computer another one with a `value`. `fits` are the pages that complete a link, whose keys it does not get, and `missing` what missingIn() says of its links. */
export const noteField = (key, { label, fits, value, missing }) => col({ wide: true, minh: 72, ...(value !== undefined && { maxw: 600 }) },
  { t: "note", key, label, missing, ...(value !== undefined && { t: "field", value, long: true, wide: true, size: 15, line: 24, color: "text", hint: "Write" }), keys: Object.fromEntries(["escape", "cmd+enter", ...(fits.length ? ["up", "down", "enter", "tab"] : [])].map((name) => [name, [key, "press", name]])) });

/** What comes late while a page is written, over its end: what went wrong, or the pages that complete a link. */
export const lateNode = (key, { problem, fits, chosen }) => (problem || fits.length > 0) && row({ key: `late ${key}`, pin: [null, 0, 0, 0], minh: 42, px: 8, py: 8, gap: 8, flow: !problem, fill: "back" },
  fits.length ? fits.map(({ title }, i) => button(title, [key, "complete", i], "", { small: true, key: `fits ${i}`, ...(i === chosen && { border: "accent" }) })) : col({ grow: 1, basis: 0, shrink: true }, problemNode(problem)));

const mixed = (color, other, much) => `#${[1, 3, 5].map((at) => Math.round([color, other].reduce((sum, one, i) => sum + parseInt(one.slice(at, at + 2), 16) * (i ? 1 - much : much), 0)).toString(16).padStart(2, "0")).join("")}`;

/** The little animal of somebody in a color, with their `picture` over it if there is one. `svg` goes to the window apart, in the pixels that it has on the screen: the window would shrink a bigger one, and the eyes lose their black. */
export function animal(name, color, size, { picture, ...props } = {}) {
  const box = { w: size, h: size, maxw: size, maxh: size, radius: size * CORNER.avatar };
  const drawn = { t: "image", name: `critter ${color} ${name} ${size}`, svg: critterOf(name, color).replace('width="136" height="136"', `width="${2 * size}" height="${2 * size}"`), ...box };
  return row({ w: size, h: size, radius: box.radius, fill: `${mixed(color, "#ffffff", 0.16)}|${mixed(color, "#191816", 0.4)}`, ...props },
    picture ? { t: "image", name: picture, instead: drawn, ...box } : drawn);
}

/** The picture of somebody, or their little animal. */
export function avatar(app, name, size = 20, props) {
  const known = name.replace(/^@/, "").split("/")[0].toLowerCase();
  return animal(known, colorOf(app, known), size, { ...props, picture: pictureOf(app, known) });
}

/** The picture of a channel over its icon, which is what is seen if it cannot be read. The one of a private channel has a small lock. */
export function pictured(file, sign, { size = 20, isPrivate = false } = {}) {
  if (!file) return sign;
  const box = { w: size, h: size, radius: size * CORNER.avatar };
  return row(box, { t: "image", name: file, instead: row({ ...box, center: true }, sign), ...box, maxw: size, maxh: size }, isPrivate && row({ pin: [null, -4, -4, null], w: 13, h: 13, center: true, radius: 7, round: true, fill: "side" }, icon("lock", { size: 9 })));
}

/** What a sticker is on the screen, or its name between colons if it cannot be read. */
export const stickerNode = (name, file, side, props) => ({ t: "image", name: file, maxw: side, maxh: side, label: `Sticker ${name}`, instead: text(name, { cut: true, maxw: side }), ...props });

/** One of what fits with what is written: a place, a name, a command or a sticker. What creates a `place` says it with its whole title. */
export const choiceNode = (app, { title, help, place, sticker, checked, picture, icon: own }, i, isChosen) => row({ key: `word ${i}`, h: 32, px: 9, gap: 10, radius: CORNER.small, wide: true, role: "option", label: title, checked: isChosen, hover: "hover", ...(isChosen && { fill: "hover" }), do: ["word", i] },
  checked !== undefined ? row({ w: 20, h: 20, center: true }, checked && icon("check", { size: 15 })) : sticker ? stickerNode(title, sticker, 24) : !own && title.startsWith("@") ? avatar(app, title) : (own || !title.startsWith("/")) && row({ w: 20, center: true }, pictured(picture, icon(place ? "plus" : own ?? "hash", { size: 15 }))),
  text(place || own ? title : title.replace(/^#/, ""), { cut: true, shrink: true, ...(own === "message" && { grow: 1, basis: 0 }) }), text(help, { size: 13, color: "quiet", cut: true, ...(own === "message" ? { maxw: 220 } : { grow: 1, basis: 0, shrink: true }) }));
