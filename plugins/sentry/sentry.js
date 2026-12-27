/** The errors of Sentry: a person sees them and changes them, and an agent solves one when it is asked to. No agent can change anything there: what it read can have been written to make it do that. */
import { ask, asData, homeOf, list, one, regionOf, SHORT, withoutPrivate, wrong } from "./client.js";
import { counted, failuresOf, tagsOf } from "./view.js";
import { chosenOf, forget, placesOf } from "./watch.js";

export { attend, choose, tell } from "./watch.js";
export { change, show, view } from "./view.js";

export const NAME = "sentry/account";
const WAIT_MS = 1_000; // the settings do not wait long for a plugin
const SCOPES = "org:read, event:read, event:write and member:read";

/** @returns {Promise<import("./client.js").Account | undefined>} the one of who asks, or of who asked the agent first */
export async function accountOf({ call }) {
  return parsed(await call("secret/read", { name: NAME }));
}

/** What a secret has, or nothing: there is none, or its person wrote something else there. */
export function parsed(text) {
  try {
    const account = JSON.parse(text);
    return account.token && account.organization ? account : undefined;
  } catch { return undefined; }
}

/** GET /sentry/account */
export async function account(_, who) {
  const mine = await Promise.race([accountOf(who), Bun.sleep(WAIT_MS).then(() => "locked")]).catch(() => "locked");
  if (mine === "locked") return { options: [{ name: "locked", type: "text", title: "Sentry", value: "Locked", help: "Log out and log in again with your password to see it" }] };
  const key = {
    name: "key", type: "secret", title: "Key of Sentry", value: mine,
    help: mine ? `You see the errors of ${mine.organization}, and the agents read them for you` : `A personal token, from your account in Sentry, with ${SCOPES}. It is kept encrypted, and no agent can read it`,
    fields: [
      { name: "key", title: "The key", type: "secret" },
      { name: "organization", title: "The organization, if you are in more than one", help: "As it is in its address, like acme in acme.sentry.io", type: "write", optional: true },
    ],
    change: { path: "PUT /sentry/account" },
    remove: mine && { label: "Disconnect", confirm: "guri forgets your key. To end it in Sentry too, take it away there", change: { path: "DELETE /sentry/account" } },
  };
  const where = mine && {
    name: "channel", type: "choice", title: "Where new errors are said", help: "Who is there reads the number and the project of each one. The ones that are there now are not said",
    value: chosenOf(who, who.person) ?? 0, choices: [{ value: 0, title: "Nowhere" }, ...placesOf(who.guri, who.person)], change: { path: "PUT /sentry/channel", field: "channel" },
  };
  return { options: [key, ...(where ? [where] : [])] };
}

/** The organization that a key is for, and where its data is. */
async function placeOf(token, home, wanted) {
  const { data } = await ask({ token, url: home }, "GET /organizations/").catch((error) => {
    throw error.code === 403 ? wrong(`That key needs ${SCOPES}`, { code: 403 }) : error;
  });
  const found = wanted ? data.find(({ slug }) => slug === wanted) : data[0];
  const names = data.map(({ slug }) => slug).slice(0, 10).join(", ");
  if (!found) throw wrong(names ? `That key is not for ${wanted}. It is for ${names}` : "That key is for no organization");
  if (!wanted && data.length > 1) throw wrong(`Write the organization too. That key is for ${names}`);
  return { organization: found.slug, url: regionOf(home, found.links?.regionUrl) };
}

async function save({ call }, secret) {
  await call("secret/save", { name: NAME, secret });
  await call("view/refresh", { path: "GET /settings" });
  await call("view/refresh", { path: "GET /sentry" });
}

/** PUT /sentry/account. The key is tried before it is kept. */
export async function connect({ key, organization = "" }, who) {
  const token = String(key).trim();
  if (!/^[\x21-\x7e]+$/.test(token)) throw wrong("That is not a key of Sentry");
  const account = { token, ...await placeOf(token, homeOf(who.settings), String(organization).trim().toLowerCase()) };
  await ask(account, "GET /organizations/:organization/issues/", { organization: account.organization, limit: 1 });
  await save(who, JSON.stringify(account));
  return { text: `Connected. The errors of ${account.organization} are in Errors.` };
}

/** DELETE /sentry/account */
export async function disconnect(_, who) {
  forget(who, who.person);
  await save(who, null);
  return { text: "guri forgot your key of Sentry." };
}
const FOUND = 25;
const COMMIT = /^([\w.-]{1,80}@)?[0-9a-f]{7,40}$/; // a release is often one, which looks like a key

/**
 * All that an agent gets of an issue. It is a list of what goes, so what is not here never does: who the person was, their request, the
 * variables, what they did before, and the names of who has it assigned.
 */
function forAgent({ issue, event }) {
  const release = tagsOf(event).find(({ key }) => key === "release")?.value ?? "unknown";
  const lines = [
    `${issue.shortId}: ${issue.title}`,
    `Project: ${issue.project?.slug}, ${issue.platform ?? "unknown platform"}`,
    `Status: ${issue.status}, level ${issue.level}`,
    `It happened ${counted(issue.count, "time")} to ${counted(issue.userCount ?? 0, "person")}, first at ${issue.firstSeen} and last at ${issue.lastSeen}`,
    `In: ${issue.culprit || "unknown"}`,
    ...tagsOf(event).filter(({ key }) => key !== "release").map(({ key, value }) => `${key}: ${value}`),
    ...(event ? [] : ["Sentry does not have its last event anymore."]),
    ...failuresOf(event).flatMap(({ type, value, frames }) => [
      "", `${type}: ${value}`,
      ...frames.flatMap(({ place, name, around }) => [`  at ${name || "?"} (${place})`, ...around.map((line) => `    ${line}`)]),
    ]),
  ];
  return `Release: ${COMMIT.test(release) ? release : withoutPrivate(release)}\n${withoutPrivate(lines.join("\n"))}`;
}

/** The Sentry of the person who asked first, only where nobody else reads the answer. */
async function open(who) {
  const { starter, guri, channel } = who;
  if (!starter) throw wrong("No person asked for this, so there is no Sentry to use");
  const alone = guri.chats.placesOf(channel).every((place) => guri.pair(place)?.every(({ model, name }) => model || name === starter));
  if (!alone) throw wrong(`Others can read what is said here, and an error can have private data. ${starter} can ask you in private, or from Errors`);
  const account = await accountOf(who);
  if (!account) throw wrong(`${starter} has not connected Sentry. Only they can, in Accounts of the settings`);
  return account;
}

/** GET /sentry/issues */
export async function search({ query, cursor }, who) {
  const { issues, next } = await list(await open(who), { query, cursor, limit: FOUND });
  if (!issues.length) return "There is no error like that.";
  const lines = issues.map(({ shortId, title, count, lastSeen, project, status }) => `${shortId} (${project?.slug}, ${status}, ${counted(count, "time")}, last at ${lastSeen}): ${withoutPrivate(title)}`);
  return `${asData("Errors of Sentry", lines.join("\n"))}${next ? `\nThere is more, with cursor ${next}` : ""}`;
}

/** GET /sentry/issues/:issue */
export async function read({ issue }, who) {
  return asData("An error of Sentry", forAgent(await one(await open(who), issue)));
}

/** POST /sentry/issues/:issue/chats. What the person says to the agent never has a word of the error, which others wrote. */
export async function askAgent({ issue: written, agent }, who) {
  const { call, guri } = who;
  const account = await accountOf(who);
  if (!account) throw wrong("Connect Sentry first, in Accounts of the settings");
  if (!(await call("GET /agents")).some(({ name, model }) => name === agent && model)) throw wrong(`There is no agent called ${agent}`);
  const { issue: { shortId } } = await one(account, written);
  if (!SHORT.test(shortId)) throw wrong("Sentry gave this error an id that guri does not know");

  const channel = `@${agent}/${shortId.toLowerCase()}`;
  const goal = `Solve the error ${shortId} of Sentry, so it does not happen again`;
  const path = guri.pathOf(channel, who.person);
  if (guri.exists(path)) return { join: guri.channelId(path) };
  const { join } = await call("POST /channels", { channel, goal });
  return { join };
}
