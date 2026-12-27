/** What happens each minute with nobody asking: the screens that show the errors ask for them again, and each new one is said in the channel that a person chose. */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NAME, parsed } from "./sentry.js";
import { list, withoutPrivate, wrong } from "./client.js";
import { wasLooked } from "./view.js";

const MINUTE_MS = 60_000;
const LATE_MS = 10 * MINUTE_MS; // Sentry can know of an error after another one that is newer
const MAX_PAGES = 3;
const MAX_SAID = 5; // in one message
const MAX_TITLE = 120;

/**
 * @typedef {{ channel: number, organization?: string, at?: number, ids?: string[], refused?: string }} Mark of a person: where their new errors are said,
 * up to where they were, and the last ones that were, or the key that Sentry did not take. It is in a file, so it never has a key
 */

const pathOf = (dir) => join(dir, "sentry.json");
/** @returns {Record<string, Mark>} */
function marksOf(dir) {
  try { return JSON.parse(readFileSync(pathOf(dir), "utf8")); } catch { return {}; }
}
const keep = (dir, marks) => writeFileSync(pathOf(dir), JSON.stringify(marks));

export const chosenOf = ({ dir }, person) => marksOf(dir)[person]?.channel;

/** Says where the new errors of a person go from now, or nowhere. */
export function forget({ dir }, person, channel) {
  const { [person]: _, ...others } = marksOf(dir);
  keep(dir, channel ? { ...others, [person]: { channel } } : others);
}

/** The channels of a person, where they can have the new errors said. */
export const placesOf = (guri, person) => guri.channelsOf(person).filter(({ path, status }) => !guri.pair(path) && status !== "archived" && guri.isIn(person, path)).map(({ id, path }) => ({ value: id, title: `#${path}` }));

/** PUT /sentry/channel */
export async function choose({ channel }, who) {
  const id = Number(channel) || 0;
  if (id && !placesOf(who.guri, who.person).some(({ value }) => value === id)) throw wrong("That is not a channel of yours");
  forget(who, who.person, id);
  await who.call("view/refresh", { path: "GET /settings" });
}

/** A message of the person that wakes no agent. Nothing if they left the channel. */
function say(guri, person, channel, text) {
  if (placesOf(guri, person).some(({ value }) => value === channel)) guri.dispatch({ channel, author: person, content: { text, upto: 0, quiet: true } });
}

/** service/sentry/open */
export async function attend(_, { call, signal }) {
  while (!signal.aborted) {
    await Bun.sleep(MINUTE_MS);
    if (wasLooked(2 * MINUTE_MS)) await call("view/refresh", { path: "GET /sentry" }).catch(() => {});
    await call("sentry/tell").catch(() => {}); // the next minute is another try
  }
}

const firstOf = ({ firstSeen }) => Date.parse(firstSeen);

/** The ones that are new since a mark, the newest first, and whether there can be more. */
async function newOnes(account, { at, ids }) {
  const found = [];
  let cursor;
  for (let page = 0; page < MAX_PAGES; page++) {
    const { issues, next, problem } = await list(account, { sort: "new", cursor });
    if (problem) throw new Error(problem);
    found.push(...issues.filter((issue) => firstOf(issue) > at - LATE_MS && !ids.includes(issue.id)));
    if (!next || firstOf(issues.at(-1)) <= at - LATE_MS) return { found, more: false };
    cursor = next;
  }
  return { found, more: true };
}

/** A title is of strangers and goes to a channel: one line, that calls nobody. */
const titleOf = ({ title }) => withoutPrivate(title).replace(/\s+/g, " ").replaceAll("@", "(at)").replaceAll("[", "(").replaceAll("]", ")").trim().slice(0, MAX_TITLE);

function textOf({ found, more }) {
  const lines = found.slice(0, MAX_SAID).map((issue) => `- ${issue.shortId}, in ${issue.project?.slug}: ${titleOf(issue)}`);
  const rest = found.length - lines.length;
  return [found.length === 1 ? "A new error in Sentry" : "New errors in Sentry", ...lines, ...(rest ? [`And ${rest}${more ? " or more" : ""} others, in Errors`] : [])].join("\n");
}

/** Says what is new for one person, and gives where the next time starts. */
async function tellOne({ call, guri }, person, mark) {
  const account = parsed(await call("secret/read", { name: NAME }, { person }));
  if (!account) return mark;
  const { organization } = account;
  const key = Bun.hash(account.token).toString(36);
  if (mark.refused === key) return mark;
  try {
    if (mark.organization !== organization) { // the ones that were there before are not new
      const { issues, problem } = await list(account, { sort: "new" });
      if (problem) return mark;
      const at = issues.length ? firstOf(issues[0]) : Date.now();
      return { channel: mark.channel, organization, at, ids: issues.filter((issue) => firstOf(issue) > at - 2 * LATE_MS).map(({ id }) => id) };
    }
    const { found, more } = await newOnes(account, mark);
    if (!found.length) return mark.refused ? { ...mark, refused: undefined } : mark;
    say(guri, person, mark.channel, textOf({ found, more }));
    return { channel: mark.channel, organization, at: Math.max(mark.at, ...found.map(firstOf)), ids: [...found.map(({ id }) => id), ...mark.ids].slice(0, MAX_PAGES * 100) };
  } catch (error) {
    if (![401, 403].includes(error.code)) throw error;
    say(guri, person, mark.channel, `${error.message}. Until then, no new error is said here`);
    return { at: Date.now(), ids: [], ...mark, organization, refused: key };
  }
}

/** sentry/tell. What cannot be read now, like the key of who did not log in after the gateway opened, waits for the next minute. */
export async function tell(_, who) {
  for (const [person, mark] of Object.entries(marksOf(who.dir))) {
    const next = await tellOne(who, person, mark).catch(() => mark);
    const marks = marksOf(who.dir); // they can have chosen another channel meanwhile
    if (marks[person]?.channel === mark.channel && JSON.stringify(next) !== JSON.stringify(mark)) keep(who.dir, { ...marks, [person]: next });
  }
}
