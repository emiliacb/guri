/**
 * Each agent as a GitHub App of its own, so git and gh work in its commands and what it does there has its name. The owner connects each one in
 * the settings.
 */
import { appOf, installLink, nameOf } from "./apps.js";
import { NO_ADDRESS } from "./connect.js";

export { choose, environment, status } from "./access.js";
export { callback, connect, installed, start } from "./connect.js";

/** GET /github/apps/:agent, what the settings of an agent have of GitHub */
export function options({ agent }, { dir, url }) {
  const app = appOf(dir, agent);
  if (!app && !url) return { options: [{ name: "connect", type: "text", title: "Connect to GitHub", help: NO_ADDRESS, value: "Not yet" }] };
  if (!app) return { options: [{
    name: "connect", type: "action", title: "Connect to GitHub", help: `With an app of its own, @${agent} writes code, issues and pull requests with its name, in the repositories that you choose`, label: "Connect",
    fields: [{ name: "organization", title: "The organization that has the repositories", help: "Nothing if they are in your own account", type: "write", optional: true }],
    change: { path: "POST /github/apps/:agent", input: { agent } },
  }] };
  return { options: [
    { name: "app", type: "text", title: "GitHub", help: `Its app, in the account of ${app.owner.login}`, value: nameOf(app) },
    { name: "repositories", type: "text", title: "Its repositories in GitHub", help: "Open this address to choose them", value: installLink(dir, app) },
  ] };
}
