/**
 * What the commands of an agent get to use GitHub. An agent with an app does not fall back to the login that the computer has: without a token git fails
 * and says why, and gh does not get in.
 */
import { appOf, nameOf, placesOf } from "./apps.js";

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
  const { env, secrets } = await who.before();
  const app = appOf(who.dir, who.bot);
  return { env: app ? { ...env, ...envOf(who, app, "", "this agent has no token for GitHub") } : env, secrets };
}
