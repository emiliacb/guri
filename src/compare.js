/**
 * What changed between two texts: which lines, and which words of a line that is almost the same. The browser loads this file too.
 */
const AROUND = 3; // lines with no changes that are seen beside a change
const LEAST = 4; // lines to fold, or it would hide less than it says
const MOST = 10_000_000; // pairs to compare. In two texts that are longer and have nothing in common, all is another one
const PAIRS = 2_500; // the same for the lines of one change
const ALIKE = 0.5; // how much of two lines is the same, for one to be the other with some words changed

const segmenter = new Intl.Segmenter("en", { granularity: "word" });
const wordsOf = (line) => Array.from(segmenter.segment(line), ({ segment }) => segment);

/** The places of what two lists have in common, in order: the most that there can be. */
export function common(some, others) {
  const [pairs, last] = [[], []];
  let from = 0;
  let [end, otherEnd] = [some.length, others.length];
  while (from < Math.min(end, otherEnd) && some[from] === others[from]) pairs.push([from, from++]);
  while (Math.min(end, otherEnd) > from && some[end - 1] === others[otherEnd - 1]) last.unshift([--end, --otherEnd]);
  const [rows, columns] = [end - from, otherEnd - from];
  if (rows && columns && rows * columns <= MOST) {
    const wide = columns + 1;
    const most = new Uint32Array((rows + 1) * wide); // how many there are from each place to the end
    for (let i = rows - 1; i >= 0; i--) {
      for (let j = columns - 1; j >= 0; j--) most[i * wide + j] = some[from + i] === others[from + j] ? most[(i + 1) * wide + j + 1] + 1 : Math.max(most[(i + 1) * wide + j], most[i * wide + j + 1]);
    }
    for (let i = 0, j = 0; i < rows && j < columns;) {
      if (some[from + i] === others[from + j]) pairs.push([from + i++, from + j++]);
      else if (most[(i + 1) * wide + j] >= most[i * wide + j + 1]) i++;
      else j++;
    }
  }
  return [...pairs, ...last];
}

/** Where the words that are not `kept` start and end. A space between two of them is of the change. */
function changedIn(words, kept) {
  const ranges = [];
  let at = 0;
  for (const [i, word] of words.entries()) {
    const end = at + word.length;
    if (!kept.has(i)) {
      const before = ranges.at(-1);
      if (before && !words.slice(before.next, i).join("").trim()) Object.assign(before, { end, next: i + 1 });
      else ranges.push({ start: at, end, next: i + 1 });
    }
    at = end;
  }
  return ranges.map(({ start, end }) => [start, end]);
}

/** The words that changed in a line and in the one that came in its place, or nothing if they are two other lines. */
function changedWords(line, other) {
  const [words, others] = [line, other].map(wordsOf);
  const pairs = common(words, others);
  const sizeOf = (some) => some.join("").replace(/\s/g, "").length;
  if (2 * sizeOf(pairs.map(([i]) => words[i])) < ALIKE * (sizeOf(words) + sizeOf(others))) return;
  return [changedIn(words, new Set(pairs.map(([i]) => i))), changedIn(others, new Set(pairs.map(([, j]) => j)))];
}

/** @typedef {{ is: "same" | "folded" | "added" | "removed", count: number, words?: [number, number][][] }} Part some lines that follow each other, and where the words that changed in each one start and end */

/**
 * @param {string} before
 * @param {string} after
 * @returns {{ before: string, after: string, parts: Part[] }} the two texts with the same line breaks. The parts go through all their lines: the ones that did not change are in both. An empty text has none
 */
export function compared(before, after) {
  const texts = [before, after].map((text) => text.replace(/\r\n?/g, "\n"));
  const [old, now] = texts.map((text) => text ? text.split("\n") : []);
  const parts = [];
  const add = (is, count, words = []) => {
    if (!count) return;
    const last = parts.at(-1);
    if (last?.is === is) Object.assign(last, { count: last.count + count, words: [...last.words, ...words] });
    else parts.push({ is, count, words });
  };
  const without = (count) => Array.from({ length: count }, () => []);

  /** The lines of one change, with each one that came beside the one that it changed. */
  function change([i, end], [j, otherEnd]) {
    const isShort = (end - i) * (otherEnd - j) <= PAIRS;
    for (let line = i; isShort && line < end; line++) {
      for (let other = j; other < otherEnd; other++) {
        const words = changedWords(old[line], now[other]);
        if (!words) continue;
        add("removed", line - i, without(line - i));
        add("added", other - j, without(other - j));
        add("removed", 1, [words[0]]);
        add("added", 1, [words[1]]);
        [i, j] = [line + 1, other + 1];
        break;
      }
    }
    add("removed", end - i, without(end - i));
    add("added", otherEnd - j, without(otherEnd - j));
  }

  let [i, j] = [0, 0];
  for (const [line, other] of [...common(old, now), [old.length, now.length]]) {
    change([i, line], [j, other]);
    if (line < old.length) add("same", 1);
    [i, j] = [line + 1, other + 1];
  }
  return { before: texts[0], after: texts[1], parts: parts.flatMap((part, at) => {
    const { is, count, words } = part;
    if (is !== "same") return [{ is, count, words }];
    const [first, last] = [at ? AROUND : 0, at < parts.length - 1 ? AROUND : 0];
    const folded = count - first - last;
    return folded < LEAST ? [{ is, count }] : [{ is, count: first }, { is: "folded", count: folded }, { is, count: last }].filter((one) => one.count);
  }) };
}

export const isChange = (part) => part?.is === "added" || part?.is === "removed";

/** The numbers of the parts to go to: where each change starts, and the ones that are folded. */
export const placesOf = (parts, opened) => parts.flatMap((part, at) => isChange(part) ? isChange(parts[at - 1]) ? [] : [at] : part.is === "folded" && !opened.includes(at) ? [at] : []);

/** The name of a part that is folded. */
export const foldedText = (count) => `${count} ${count === 1 ? "line" : "lines"} with no changes`;

/**
 * The lines of each part, for a screen that draws them itself.
 * @returns {{ is: string, count: number, lines?: { text: string, isChanged: boolean }[][] }[]} each line in pieces. A folded part has none
 */
export function linesOf({ before, after, parts }, opened) {
  const [old, now] = [before, after].map((text) => text.split("\n"));
  let [i, j] = [0, 0];
  return parts.map(({ is, count, words }, at) => {
    const lines = is === "removed" ? old.slice(i, i + count) : now.slice(j, j + count);
    if (is !== "added") i += count;
    if (is !== "removed") j += count;
    if (is === "folded" && !opened.includes(at)) return { is, count };
    return { is, count, lines: lines.map((line, which) => {
      const edges = [0, ...(words?.[which] ?? []).flat(), line.length];
      return edges.slice(1).map((end, k) => ({ text: line.slice(edges[k], end), isChanged: k % 2 === 1 })).filter(({ text }) => text);
    }) };
  });
}
