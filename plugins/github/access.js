/**
 * What the commands of an agent get to use GitHub: a token of an hour in their environment, only for the repositories that the agent said that it needs
 * in that channel and for that person. git and gh read it from there, so nothing is written in the disk by them, and the key stays in the gateway.
 *
 * An agent with an app does not fall back to the login that the computer has: without a token git fails and says why, and gh does not get in. GET /github
 * says why too.
 */
import { Fatal } from "guri";
import { appOf, ask, installLink, nameOf, personKey, placesOf, saveApp, signedBy, userOf } from "./apps.js";
import { PERMISSIONS } from "./connect.js";

const LEFT_MS = 10 * 60_000; // that a token has at least when a command starts
const AGAIN_MS = 30_000; // before asking again for one that failed: a command should not wait each time

/** @typedef {{ dir: string, agent: string, person: string, repositories: string[], ready?: Promise<string>, until: number }} Use */
/** @type {Map<string, Use>} by where it is: the agent, the channel and the person */
const uses = new Map();
const askerOf = ({ starter, person }) => starter ?? person; // also when another bot asked
const idOf = (who) => JSON.stringify([who.dir, who.bot, who.channel, askerOf(who)]);

/** The app of the bot that asks, and never of another one. It throws if who began the turn cannot use it. */
function allowed(who) {
  const { dir, bot, owner } = who;
  const app = appOf(dir, bot);
  if (!app) throw new Fatal(`${bot} is not connected to GitHub. ${owner} can connect it in the settings, in Team`);
  const asker = askerOf(who);
  if (asker !== owner && !app.people?.includes(personKey(who.holder, who.removed))) throw new Fatal(`${owner} does not let ${asker} make ${bot} use GitHub. They can change it in the settings, in Team`);
  return app;
}

/** Asks for a token of the app where its owner installed it. An app that somebody made public can be installed by strangers too. */
async function give(who, app, body) {
  const { dir, bot, owner } = who;
  const signed = await signedBy(who, bot, app);
  const installations = await ask(who, "GET", "/app/installations?per_page=100", { token: signed });
  const found = installations.find(({ account }) => account.id === app.owner.id);
  if (!found) throw new Fatal(`the GitHub App of ${bot} has no repositories yet. ${owner} chooses them in ${installLink(dir, app)}`);
  return ask(who, "POST", `/app/installations/${found.id}/access_tokens`, { token: signed, body });
}

/** @param {Use} use @returns {Promise<string>} its token, or another one if it ends soon */
function tokenOf(who, app, use) {
  if (use.until > Date.now()) return use.ready;
  use.until = Date.now() + AGAIN_MS;
  use.ready = give(who, app, { repositories: use.repositories, permissions: PERMISSIONS }).then(async ({ token, expires_at: end }) => {
    const user = app.user ?? await userOf(who, app, token);
    const now = appOf(use.dir, use.agent); // it can have changed, or be gone
    if (now && !now.user) saveApp(use.dir, use.agent, { ...now, user });
    use.until = Date.parse(end) - LEFT_MS;
    return token;
  });
  use.ready.catch(() => {});
  return use.ready;
}

const revoke = async (who, use) => { try { await ask(who, "DELETE", "/installation/token", { token: await use.ready }); } catch {} }; // without it, it ends on its own in an hour

/** Forgets the tokens of an agent, or only the ones for a person. GitHub ends them too, also where a command still has one. */
export async function end(who, agent, person) {
  const over = [...uses].filter(([, use]) => use.dir === who.dir && use.agent === agent && (!person || use.person === person));
  for (const [id] of over) uses.delete(id);
  await Promise.all(over.map(([, use]) => revoke(who, use)));
}

/** GET /github */
export async function status(_, who) {
  const app = allowed(who);
  const { token } = await give(who, app, { permissions: { metadata: "read" } });
  const { total_count: count, repositories } = await ask(who, "GET", "/installation/repositories?per_page=100", { token });
  const now = uses.get(idOf(who))?.repositories.join(", ");
  return { text: `You are ${nameOf(app)} in GitHub. The repositories that you can use are ${repositories.map((one) => one.full_name).join(", ") || "none"}${count > repositories.length ? `, and ${count - repositories.length} more` : ""}. ${now ? `Here git and gh work now in ${now}` : "Here you have not said yet which ones you need, with PUT /github/repositories"}.` };
}

/** PUT /github/repositories */
export async function choose({ repositories }, who) {
  const app = allowed(who);
  const names = [repositories].flat().flatMap((one) => String(one).split(/[\s,]+/)).filter(Boolean).map((one) => {
    const [, account, name] = one.match(/^(?:([\w-]+)\/)?([\w.-]+)$/) ?? [];
    if (!name) throw new Fatal(`${one} is not the name of a repository, like ${app.owner.login}/website`);
    if (account && account.toLowerCase() !== app.owner.login.toLowerCase()) throw new Fatal(`your GitHub App is only for the repositories of ${app.owner.login}`);
    return name;
  });
  if (!names.length) throw new Fatal("say which repositories you need");
  /** @type {Use} */
  const use = { dir: who.dir, agent: who.bot, person: askerOf(who), repositories: [...new Set(names)], until: 0 };
  try {
    await tokenOf(who, app, use);
  } catch (error) {
    if (error.code === 422) throw new Fatal(`you cannot use all of them: ${error.message} GET /github says which ones you can. ${who.owner} chooses them in ${installLink(who.dir, app)}`);
    throw error;
  }
  const before = uses.get(idOf(who));
  uses.set(idOf(who), use);
  if (before) await revoke(who, before);
  return { text: `git and gh work now in ${use.repositories.map((name) => `${app.owner.login}/${name}`).join(", ")}, in this channel, as ${nameOf(app)}.` };
}

/** What git runs when GitHub asks who it is. Without `quit` it would go on asking in other places, like a window of the computer. */
const HELPER = '!f() { [ "$1" = get ] || exit 0; if [ -n "$GITHUB_PROBLEM" ]; then echo "$GITHUB_PROBLEM" >&2; echo quit=1; else echo username=x-access-token; echo "password=$GH_TOKEN"; fi; }; f';

/** For an address that still goes by ssh, like the one of somebody else when the computer sends https there. */
const sshFor = (hostname) => `f() { case "$*" in *${hostname}*) echo "use https for ${hostname}: ssh would use the key of the computer" >&2; exit 1;; esac; exec ssh "$@"; }; f`;

function envOf({ dir }, app, token, problem) {
  const { web } = placesOf(dir);
  const { hostname, host } = new URL(web);
  const ways = [`${web}/`, `git@${hostname}:`, `ssh://git@${hostname}/`];
  const mine = `url.${web.replace(host, `x-access-token@${host}`)}/${app.owner.login}/`; // with a name git asks for the token at once, and not first in .netrc
  const settings = [
    [`credential.${web}.helper`, ""], // it forgets the ones of the computer, which would give the login of its person, and keep the token
    [`credential.${web}.helper`, HELPER],
    ...ways.slice(1).map((way) => [`url.${web}/.insteadOf`, way]),
    // The longest one wins, so these go over what the computer says of all of GitHub.
    ...ways.flatMap((way) => ["insteadOf", "pushInsteadOf"].map((what) => [`${mine}.${what}`, way + app.owner.login + "/"])),
    ["commit.gpgSign", "false"], ["tag.gpgSign", "false"], // the signature would be of its person
  ];
  const email = `${app.user ? `${app.user}+` : ""}${nameOf(app)}@users.noreply.github.com`; // how GitHub knows whose a commit is
  return {
    GH_TOKEN: token || "none", GITHUB_PROBLEM: problem, GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: sshFor(hostname), GIT_SSH_VARIANT: "ssh",
    GIT_AUTHOR_NAME: nameOf(app), GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: nameOf(app), GIT_COMMITTER_EMAIL: email,
    GIT_CONFIG_COUNT: String(settings.length), ...Object.fromEntries(settings.flatMap(([key, value], i) => [[`GIT_CONFIG_KEY_${i}`, key], [`GIT_CONFIG_VALUE_${i}`, value]])),
  };
}

/** bash/env */
export async function environment(_, who) {
  const { env, secrets } = await who.call("bash/env");
  const app = appOf(who.dir, who.bot);
  if (!app) return { env, secrets };
  let token = "";
  let problem = "";
  try {
    allowed(who);
    const use = uses.get(idOf(who));
    if (!use) throw new Fatal("say first which repositories you need here, with PUT /github/repositories");
    token = await tokenOf(who, app, use);
  } catch (error) { problem = error.message; } // most commands do not need GitHub, so they run all the same
  return { env: { ...env, ...envOf(who, app, token, problem) }, secrets: token ? [...secrets, token] : secrets };
}
