/**
 * The names that people had before. A person can change their user name, and in what was written until then the old one still means them,
 * also when somebody else has it now. The log of their row says until when they had each one.
 */
const MENTION = /(?<![\w.@/-])@([a-z0-9_-]+)/gi; // as mentionsOf() finds them

/**
 * @param {{ id: number, name: string, names: { at: number, was: string | null, channels: number }[] }[]} people each one with the names that they had, oldest first. One that begins with null got a name that had been of somebody else
 * @returns {{ holders: Map<string, string>, held: Map<string, string>, former: Map<string, { until: number, name: string, channels: number }[]> }} by the name of now, the one that a person never changes, which all that is kept of them outside the database has; the same the other way; and by each old name, who had it, until when, and the last channel that there was then
 */
export function namesOf(people) {
  const holders = new Map(people.map(({ id, name, names }) => {
    const [first, next] = names;
    return [name, !first ? name : first.was ?? `${next?.was ?? name}.${id}`]; // with a dot, which no user name has
  }));
  const old = people.flatMap(({ name, names }) => names.filter(({ was }) => was).map(({ at, was, channels }) => ({ was, until: at, name, channels }))).sort((a, b) => a.until - b.until);
  return { holders, held: new Map([...holders].map(([name, holder]) => [holder, name])), former: Map.groupBy(old, ({ was }) => was) };
}

/**
 * What a message says, with the names that its people have now.
 * @param {Record<string, any>} content
 * @param {(name: string, at: number) => string} called the name of now of who had that one then
 * @param {number} at when it was written
 * @param {number} [changed] when its text was
 */
export function withNamesOfNow(content, called, at, changed = at) {
  const { text, added, offer, task, archived, attached } = content;
  const all = (one, fields, when) => ({ ...one, ...Object.fromEntries(fields.filter((field) => typeof one[field] === "string").map((field) => [field, called(one[field], when)])) });
  return {
    ...content,
    ...(text && { text: textOfNow(text, called, changed) }),
    ...(added && { added: called(added, at) }),
    ...(task && { task: all(task, ["to", "offered"], at) }),
    ...(offer && { offer: { ...all(offer, ["to", "offered"], offer.at), goal: textOfNow(offer.goal, called, offer.at), ...(offer.answer && { answer: all(offer.answer, ["by"], offer.answer.at) }) } }),
    ...(archived && { archived: all(archived, ["by"], archived.at) }),
    ...(attached && { attached: all(attached, ["asked"], at) }),
  };
}
const TEXTS = ["text", "goal", "description", "profile"];
/**
 * The texts of a row with the user names of now. Each one was written when the log says that it changed last.
 * @param {Record<string, any>} fields
 * @param {{ at: number, was: Record<string, any> }[]} log what changed until then, oldest first
 * @param {(name: string, at: number) => string} called
 * @param {number} born when it was written what never changed
 */
export const withTextsOfNow = (fields, log, called, born) => ({
  ...fields,
  ...Object.fromEntries(TEXTS.filter((field) => fields[field]?.includes("@")).map((field) => [field, textOfNow(fields[field], called, log.findLast(({ was }) => field in was)?.at ?? born)])),
});
export const textOfNow = (text, called, at) => String(text).replace(MENTION, (whole, name) => {
  const now = called(name.toLowerCase(), at);
  return now === name.toLowerCase() ? whole : `@${now}`;
});
