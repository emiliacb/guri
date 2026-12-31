/**
 * The names of the channels, and how a person writes one to go there. The browser loads this file too, so it cannot use anything of Bun.
 *
 * A name can have spaces, so in the middle of a text it goes between quotes, like #terminal/'new trip'. They are only for who writes:
 * a screen takes them out, and everything else has the name as it is.
 */
const PART = `(?:'[^'\\n]*'|"[^"\\n]*"|[^\\s'"/][^\\s/]*)?`; // a quote only opens at the start of a name, because of texts like "@guri's idea"
const WHOLE = new RegExp(`^[@#](?=\\S)${PART}(?:/${PART})*$`);
const OPEN = new RegExp(`^([@#](?:${PART}/)*)(?:'([^'\\n]*)|"([^"\\n]*))$`);

/** Characters that nobody sees are only good inside an emoji, or between letters of the scripts that join them, like the one of Persian. */
const JOINED = /\p{Extended_Pictographic}[\u{FE0F}\p{Emoji_Modifier}]*(?:\u{200D}\p{Extended_Pictographic}[\u{FE0F}\p{Emoji_Modifier}]*)+|\p{Extended_Pictographic}\u{FE0F}|[0-9#*]\u{FE0F}\u{20E3}|\u{1F3F4}[\u{E0061}-\u{E007A}]{5}\u{E007F}|(?<=[\p{L}\p{M}])(?<![\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}])[\u{200C}\u{200D}](?=\p{L})/gu;
const UNSEEN = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Default_Ignorable_Code_Point}\u{2800}]|(?! )\p{Z}/u;
const ALIKE = [/\p{Script=Latin}/u, /\p{Script=Cyrillic}/u, /\p{Script=Greek}/u]; // some of their letters look the same, so a mix could pass for another name

/**
 * What is wrong with a name, in plain words. Nothing if it is good: it can be in any language, with any sign that breaks nothing.
 * @param {string} name of one level
 * @param {"channel" | "page" | "status"} [of]
 * @param {boolean} [isFirst] of its path
 */
export function wrongName(name, of = "channel", isFirst = false) {
  if (!name.trim()) return "a name cannot be empty";
  if (name.includes("/")) return "a name cannot have /, which separates it from what is inside";
  if (/^ | $| {2}/.test(name)) return "a name cannot start or end with a space, nor have two together";
  if (UNSEEN.test(name.replace(JOINED, ""))) return "a name cannot have characters that are not seen, because two names would look the same";
  if (ALIKE.filter((letters) => letters.test(name)).length > 1) return "a name cannot mix Latin, Cyrillic and Greek letters, because some look the same";
  if (/^\.\.?$/.test(name)) return "a name cannot be only . or .., which in an address are the place itself and the one above";
  if (/^\.\d+$/.test(name)) return "a name cannot be a dot and a number, which is what stays of what was deleted";
  if (of !== "status" && /[[\]]/.test(name)) return "a name cannot have [ or ], which tell the agents who wrote each message";
  if (of === "page" && /[#|]/.test(name)) return "the name of a page cannot have # or |, which are parts of the links to it";
  if (isFirst && /^[@#]/.test(name)) return "the name of a channel cannot start with @ or #, which say if a place is of a person or a channel";
}
/** The same of each level of a path. */
export const wrongPath = (path, isPage = false) => path.split("/").map((name, i) => wrongName(name, isPage && i ? "page" : "channel", !i)).find(Boolean);
export const isPath = (path) => !wrongPath(path);
/** "/" is above every first level. */
export const parentOf = (path) => path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "/";
/** An é can be one character or two, and a name is always written with one. */
export const whole = (name) => name.normalize("NFC");
const folded = (name) => name.normalize("NFKC").toLowerCase().replace(/\p{Default_Ignorable_Code_Point}/gu, "").replaceAll("ς", "σ").replaceAll("ı", "i").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').normalize("NFC");
/** What two names that are the same place have in common: capitals, letters that look the same, like a wide one or an i without its dot, the way of a quote and what is not seen do not tell them apart. */
export const fold = (path) => path.split("/").map((name) => folded(name).replaceAll("/", "\u{2044}")).join("/"); // a wide / separates no levels
/** The one of some names that another one means: the same, or else the first that only fold() makes the same. */
export const sameIn = (names, name) => names.includes(name) ? name : names.find((one) => fold(one) === fold(name));
/** A path as it is written in the ones that there are, level by level. Two that already differ only in capitals are each one its own. */
export function pathAmong(paths, path) {
  if (paths.includes(path)) return path;
  let among = paths.map((one) => one.split("/"));
  return path.split("/").map((name, i) => {
    const found = sameIn(among.flatMap((names) => names[i] ?? []), name) ?? name;
    among = among.filter((names) => names[i] === found);
    return found;
  }).join("/");
}
/** How a name is looked for: without accents or capitals. */
export const bare = (text) => fold(text).normalize("NFD").replace(/\p{M}/gu, "");

const withoutQuotes = (text) => text.replace(/(^[@#]|\/)(['"])(.*?)\2(?=\/|$)/g, "$1$3");

/** Puts what has fewer levels first, so nothing is after what it has inside. */
export const byLevel = (a, b) => a.split("/").length - b.split("/").length;

/** A text between quotes, if without them it would be read as another one. One that has the two quotes gets another apostrophe, which fold() takes as the same. */
export const quoted = (text, needs = /\s|^['"]/) => !needs.test(text) ? text : !text.includes("'") ? `'${text}'` : text.includes('"') ? `'${text.replaceAll("'", "’")}'` : `"${text}"`;
/** A place as a person has to write it, with quotes in the names that need them. */
export const writePlace = (name) => name.replace(/(^[@#]?|\/)([^/]+)/g, (_, before, one) => before + quoted(one));
/** What somebody writes to look for a place, without the quotes around its names, also while one is not closed. */
export const lookedFor = (text) => text.trim().replace(/(^[@#]?|\/)(['"])(.*?)(?:\2(?=\/|$)|$)/g, "$1$3");

/**
 * The place that a text is, without its quotes. Nothing if the text says something else, and it throws if a quote is not closed.
 * @param {string} text
 * @returns {string | undefined}
 */
export function readPlace(text) {
  if (OPEN.test(text)) throw Object.assign(new Error(`a quote is not closed in ${text}`), { fatal: true });
  return WHOLE.test(text) || /^[@#]\S+$/.test(text) ? whole(withoutQuotes(text)) : undefined;
}

/** The start of a place, to complete it: the `name` so far, and whether it is `open`, in the middle of a quote. Nothing if the text says something else. */
export function startOfPlace(text) {
  const [, before, single, double] = text.match(OPEN) ?? [];
  if (before) return { name: withoutQuotes(before) + (single ?? double), open: true };
  return text === "#" || text === "@" || WHOLE.test(text) ? { name: withoutQuotes(text), open: false } : undefined;
}
