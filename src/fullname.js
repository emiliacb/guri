/** The full name of a person or an agent, which everybody sees next to what guri itself says. */
import { Fatal } from "./db.js";
import { folded } from "./who.js";

const MOST = 60; // characters
const OURS = ["guri", "system"];
const FITS = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .'’·-]*$/u;
const HIDDEN = /\p{Default_Ignorable_Code_Point}|\p{M}{4}/u; // letters that are not seen, and marks that cover the lines next to them
const RARE = /(?![\0-ɏḀ-ỿ])\p{Script=Latin}/u; // the ones of phonetics, which look like others
const LATIN = /\p{Script=Latin}/u;
const OTHER = /(?!\p{Script=Latin})\p{L}/u;

/** What was written as it is kept, or empty to have none. `name` is the user name of who has it. */
function readName(given, name) {
  const text = given.normalize("NFKC").trim().replace(/ +/g, " ");
  if (!text) return "";
  const words = text.split(" ");
  if (text.length > MOST) throw new Fatal(`a full name has ${MOST} characters at most`, 400);
  if (!FITS.test(text) || !/\p{L}/u.test(text) || HIDDEN.test(text) || RARE.test(text)) throw new Fatal("a full name has letters, numbers, spaces and . ' · - and begins with a letter or a number", 400);
  if (words.some((word) => LATIN.test(word) && OTHER.test(word))) throw new Fatal("each word of a full name is of one alphabet", 400);
  const isOurs = [[text], words].some((parts) => parts.every((part) => OURS.includes(folded(part))));
  if (isOurs && folded(text) !== name) throw new Fatal("that is the name of guri itself", 403);
  return text;
}

/**
 * What somebody gives as a full name, if they can: each person changes theirs, and an admin the one of an agent. No bot does, because what it read could have asked for it.
 * @param {import("./guri.js").Guri} guri
 * @param {string | undefined} given
 * @param {import("./guri.js").Member} agent whose it is
 * @param {import("./guri.js").Who} who
 */
export function fullNameFor(guri, given, agent, who) {
  if (given === undefined) return undefined;
  if (who.tool) throw new Fatal("only a person can change a full name, in the settings", 403);
  if (!agent.model && agent.name !== who.person) throw new Fatal(`only ${agent.name} can change their full name`, 403);
  if (agent.model && !guri.can(who, "admin")) throw new Fatal("only an admin can change an agent", 403);
  return readName(given, agent.name);
}
