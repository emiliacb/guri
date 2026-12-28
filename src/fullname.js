/** The full name of a person or an agent, which everybody sees next to what guri itself says. */
import { Fatal } from "./db.js";

const BREAKS = /[\p{Cc}\p{Zl}\p{Zp}]/u; // a line, or what a terminal does
const HIDDEN = /(?!\u{200d}|\u{fe0f})\p{Default_Ignorable_Code_Point}/u; // letters that are not seen, or that turn the ones after them, but not what joins an emoji

const BLANK = /^[\p{M}\s\u{200d}\u{2800}]+$/u; // what is seen only with other letters, or never

/** What was written as it is kept, or empty to have none. */
function readName(given) {
  const text = given.trim();
  if (BREAKS.test(text) || HIDDEN.test(text) || BLANK.test(text)) throw new Fatal("a full name is one line, with nothing that is not seen", 400);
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
  return readName(given);
}
