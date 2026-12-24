/** The small fields: one line that is edited in the place of a name, while the input keeps what was written in it. */
const segmenter = new Intl.Segmenter();
const ERASERS = ["\x7f", "\b", "\x1b[3~", "\x15", "\x17"];
const segments = (text) => [...segmenter.segment(text)].map(({ segment }) => segment);

/** The whole text is `selected` until a key comes, unless there is more to write after it. */
export const lineOf = (text = "") => ({ text, at: text.length, selected: Boolean(text) && !text.endsWith("/") });

/**
 * The line after what a key or a paste brings.
 * @param {{ text: string, at: number, selected?: boolean }} line `at` is where the cursor is
 * @param {string} typed
 */
export function typeIn(line, typed) {
  const { text, at, selected } = line;
  if (selected && ERASERS.includes(typed)) return lineOf();
  const [before, after] = [text.slice(0, at), text.slice(at)];
  const back = at - (segments(before).at(-1)?.length ?? 0);
  const next = at + (segments(after)[0]?.length ?? 0);
  const cut = (from, to) => ({ text: text.slice(0, from) + text.slice(to), at: from });

  switch (typed) {
    case "\x7f": case "\b": return cut(back, at);
    case "\x1b[3~": return cut(at, next);
    case "\x15": return cut(0, at);
    case "\x17": return cut(before.search(/\S*\s*$/), at);
    case "\x1b[D": case "\x1bOD": return { text, at: back };
    case "\x1b[C": case "\x1bOC": return { text, at: next };
    case "\x01": case "\x1b[H": return { text, at: 0 };
    case "\x05": case "\x1b[F": return { text, at: text.length };
  }
  const added = Bun.stripANSI(typed).replace(/[\x00-\x1f\x7f-\x9f\p{Co}]/gu, "");
  if (!added) return line;
  return selected ? { text: added, at: added.length } : { text: before + added + after, at: at + added.length };
}

/** As it is seen in a width, with the cursor. What does not fit is left out at the start, and then at the end. The `hint` is there while it is empty. */
export function lineRow({ text, at, selected }, width, hint = "") {
  if (selected && Bun.stringWidth(text) < width) return `\x1b[7m${text}\x1b[27m${" ".repeat(width - Bun.stringWidth(text))}`;
  const shown = text ? segments(text.slice(0, at)) : [];
  const [under = " ", ...after] = segments(text ? text.slice(at) : hint);
  while (Bun.stringWidth(shown.join("") + under) > width) shown.shift();
  let room = width - Bun.stringWidth(shown.join("") + under);
  const rest = after.filter((segment) => (room -= Bun.stringWidth(segment)) >= 0).join("");
  const space = " ".repeat(Math.max(0, width - Bun.stringWidth(shown.join("") + under + rest)));
  return `${shown.join("")}\x1b[7m${under}\x1b[27m${text ? rest : `\x1b[90m${rest}\x1b[39m`}${space}`;
}
