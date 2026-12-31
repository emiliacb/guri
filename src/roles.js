/** What each role can do: the words that the `by` of a path can have. The browser loads this file too, only to hide what the gateway would refuse. */

/** From the one that can do the least. There is only one owner: the first person, until they give it to another one. */
export const ROLES = ["guest", "member", "admin", "owner"];
const LEVELS = ["anyone", ...ROLES]; // "anyone" has not logged in

export const isOver = (role, other) => ROLES.indexOf(role) > ROLES.indexOf(other);

const LEASTS = { member: "a member", admin: "an admin", owner: "the owner" };
/** Who can use something, for who cannot. */
export const leastOf = (by) => LEASTS[by.split(" ").find((word) => word in LEASTS)];

/**
 * Whether who asks can use what has that `by`, which says the lowest role that can. Without one, or with a word that is not known, it is closed.
 * @param {string | undefined} role the one of the person, or nothing for who did not log in or cannot anymore
 * @param {string} [by]
 * @param {boolean} [tool] a bot asks, for that person: it needs the word "bot", and with only that one the person has to be a member
 */
export function allows(role, by = "", tool = false) {
  const words = by.split(" ");
  if (!words.every((word) => word === "bot" || word === "plugin" || LEVELS.includes(word))) return false;
  const least = words.find((word) => LEVELS.includes(word)) ?? (tool ? "member" : undefined);
  return least !== undefined && (!tool || words.includes("bot")) && LEVELS.indexOf(role ?? "anyone") >= LEVELS.indexOf(least);
}
