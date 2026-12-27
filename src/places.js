/**
 * The names of the channels, and how a person writes one to go there. The browser loads this file too, so it cannot use anything of Bun.
 *
 * A name can have spaces, so in the middle of a text it goes between quotes, like #terminal/'new trip'. They are only for who writes:
 * a screen takes them out, and everything else has the name as it is.
 */
const LETTER = "(?=[\\p{Ll}0-9_\\-])(?![ıȷĸſẛ])[a-z0-9_\\-ß-ɏḀ-ỿ]"; // only of the Latin alphabet, and without the ones that look like others, because admın would pass for admin
const NAME = `(?:${LETTER})+(?: (?:${LETTER})+)*`;
const PATH = new RegExp(`^${NAME}(?:/${NAME})*$`, "u");
const PART = `(?:'[^'\\n]*'|"[^"\\n]*"|[^\\s'"/][^\\s/]*)?`; // a quote only opens at the start of a name, because of texts like "@guri's idea"
const WHOLE = new RegExp(`^[@#](?=\\S)${PART}(?:/${PART})*$`);
const OPEN = new RegExp(`^([@#](?:${PART}/)*)(?:'([^'\\n]*)|"([^"\\n]*))$`);

export const NAMES = "lowercase letters, numbers, - and _, with single spaces inside";
export const isPath = (path) => PATH.test(path);
/** An é can be one character or two, and a name is always written with one. */
export const whole = (name) => name.normalize("NFC");
/** How a name is looked for: without accents or capitals. */
export const bare = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const withoutQuotes = (text) => text.replace(/(^[@#]|\/)(['"])(.*?)\2(?=\/|$)/g, "$1$3");

/** Puts what has fewer levels first, so nothing is after what it has inside. */
export const byLevel = (a, b) => a.split("/").length - b.split("/").length;

/** A place as a person has to write it, with quotes in the names that have spaces. */
export const writePlace = (name) => name.replace(/[^@#/]* [^/]*/g, "'$&'");

/**
 * The place that a text is, without its quotes. Nothing if the text says something else, and it throws if a quote is not closed.
 * @param {string} text
 * @returns {string | undefined}
 */
export function readPlace(text) {
  if (OPEN.test(text)) throw new Error(`a quote is not closed in ${text}`);
  return WHOLE.test(text) || /^[@#]\S+$/.test(text) ? whole(withoutQuotes(text)) : undefined;
}

/** The start of a place, to complete it: the `name` so far, and whether it is `open`, in the middle of a quote. Nothing if the text says something else. */
export function startOfPlace(text) {
  const [, before, single, double] = text.match(OPEN) ?? [];
  if (before) return { name: withoutQuotes(before) + (single ?? double), open: true };
  return text === "#" || text === "@" || WHOLE.test(text) ? { name: withoutQuotes(text), open: false } : undefined;
}
