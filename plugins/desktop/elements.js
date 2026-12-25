/**
 * What a tree is made of. draw.rs makes each node, and these are all the names that one can have:
 *   - t: row, col, text, field, icon, image, or part, which is the tree of that name. `in` is what it has inside, and `key` names it.
 *   - its place: w h minw minh maxw maxh grow shrink basis pad px py pt pr pb pl gap wide tall whole middle center baseline end between flow,
 *     `pin` with the distance to each side, `over` with the `key` that it goes next to, and `scroll`: y, x, or end when it stays at its end.
 *   - its look: fill hover color border edge focused glow sides radius shadow opacity size weight line track mono tabular italic wrap pretty mid right cut lines, `group` with `hovered` and
 *     `unhovered` for what is only seen with the mouse over the group, or without it, and with `lit` for the color that it has then, and pulse. `edge` is the border with the mouse over it, `focused` the one with the keys inside, `glow` what is around it then, `ring` says that the arrows chose it, and `keyed` that it is only seen by who uses the keys. `sides` is a border by side, of its color or of the one of the lines. A color is one of colors.js, or "#light|#dark", with "/50" for its opacity.
 *   - what it is for who does not see it: role label checked expanded level help helpkeys.
 *   - what it does: do rest (a click where there is nothing else) alt near (the mouse is over it) drop scrolled selected (what the mouse took of the texts that are `together`) keys modal submit. Each one is what the window says back when it happens. `off` if it cannot now. A field whose text is `picked` is born with it selected.
 * A text has `s`, or `runs` of texts, each one with its weight, italic, mono, strike, color, fill, do, and the color of the line `under` it, which can be `dashed`. `select` lets the mouse take it, and `together` all the ones inside.
 */
/** Shadows: how low, how blurred, and how dark by day and by night. */
export const LOW = [1, 2, 0.05, 0.05];
export const FLOATING = [8, 30, 0.14, 0.5];

const inside = (children) => children.flat(Infinity).filter(Boolean);

export const row = (props, ...children) => ({ t: "row", middle: true, ...props, in: inside(children) });
export const col = (props, ...children) => ({ t: "col", ...props, in: inside(children) });
export const text = (s, props) => ({ t: "text", s: String(s ?? ""), color: "text", ...props });
export const icon = (name, props) => ({ t: "icon", name, size: 16, color: "quiet", ...props });
export const part = (name, props) => ({ t: "part", name, ...props });
export const space = (props) => ({ t: "col", grow: 1, ...props });
export const dot = (color = "accent", props) => ({ t: "col", w: 7, h: 7, radius: 4, fill: color, ...props });

/** A square with an icon. */
export const iconButton = (name, label, action, { size = 17, help = label, ...props } = {}) => row({ w: 28, h: 28, radius: 7, center: true, group: true, hover: "hover", role: "button", label, help, do: action, ...props }, icon(name, { size, lit: "text" }));

/** A smaller one, in a row. */
export const act = (name, label, action, props) => iconButton(name, label, action, { size: 15, w: 24, h: 24, radius: 6, ...props });

/** A button with a text. `lead` goes before it, `ink` is another color for it, and `sign` the size of its icon. @param {"" | "primary" | "danger"} [kind] */
export const button = (label, action, kind = "", { small, lead, icon: name, sign = small ? 13 : 15, ink = "text", ...props } = {}) => {
  const color = kind ? "onaccent" : ink;
  return row({
    ...(small ? { h: 26, px: 10, gap: 5, radius: 7 } : { h: 32, px: 13, gap: 7, radius: 8 }), center: true, role: "button", label, do: action, key: `button ${label}`, shadow: LOW,
    ...(kind ? { fill: kind === "danger" ? "bad" : "accent" } : { border: "strong", fill: "raised", hover: "hover" }), ...props,
  }, lead, name && icon(name, { size: sign, color }), text(label, { size: small ? 13 : 14, weight: 500, color }));
};

/** A field with its box. */
export const field = (key, { fill = "raised", py = 8.5, ...props }) => col({ radius: 9, glow: "accent/18", wide: true }, col({ border: "strong", focused: "accent", radius: 9, fill, px: 12, py, wide: true }, { t: "field", key, size: 14, color: "text", wide: true, ...props }));
