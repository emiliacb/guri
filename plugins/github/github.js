/**
 * Each agent as a GitHub App of its own, so git and gh work in its commands and what it does there has its name. The owner connects each one in
 * the settings.
 */
import { Fatal } from "guri";
import { shownName, userName } from "guri/ui";
import { end } from "./access.js";
import { appOf, installLink, keepApps, nameOf, personKey, saveApp, saveKey } from "./apps.js";
import { NO_ADDRESS } from "./connect.js";

export { choose, environment, status } from "./access.js";
export { callback, connect, installed, start } from "./connect.js";

/** github/reset: the agents that stay keep their apps. */
export const reset = ({ agents, owner }, { dir }) => keepApps(dir, agents, owner);

const callingOf = (everybody) => (name) => shownName({ agents: () => everybody }, name);

/** GET /github/apps/:agent, what the settings of an agent have of GitHub */
export async function options({ agent }, { dir, url, call, person: owner }) {
  const everybody = await call("GET /agents");
  const called = callingOf(everybody);
  const app = appOf(dir, agent);
  if (!app && !url) return { options: [{ name: "connect", type: "text", title: "Connect to GitHub", help: NO_ADDRESS, value: "Not yet" }] };
  if (!app) return { options: [{
    name: "connect", type: "action", title: "Connect to GitHub", help: `With an app of its own, ${called(agent)} writes code, issues and pull requests with its name, in the repositories that you choose`, label: "Connect",
    fields: [{ name: "organization", title: "The organization that has the repositories", help: "Nothing if they are in your own account", type: "write", optional: true }],
    change: { path: "POST /github/apps/:agent", input: { agent } },
  }] };
  const people = everybody.filter(({ name, model }) => !model && name !== owner).map(({ name }) => name);
  const keys = await Promise.all(people.map(async (name) => {
    const { holder, removed } = await call("person/access", { name });
    return personKey(holder, removed);
  }));
  return { options: [
    { name: "app", type: "text", title: "Its app", help: `In the account of ${app.owner.login}`, value: nameOf(app) },
    { name: "repositories", type: "text", title: "Its repositories in GitHub", help: "Open this address to choose them", value: installLink(dir, app) },
    ...people.map((name, i) => {
      const on = Boolean(app.people?.includes(keys[i]));
      const change = { path: "PUT /github/apps/:agent/people/:person", input: { agent, person: name }, field: "on" };
      return { name: `people.${name}`, type: "switch", title: `Let ${called(name)} make it use GitHub`, help: `When ${called(name)} asks ${called(agent)} for something, in any channel`, value: on, change, confirm: on ? undefined : `${called(name)} will be able to make ${called(agent)} read and change every repository of its app` };
    }),
    { name: "disconnect", type: "action", title: "Disconnect from GitHub", help: "What it did there stays", label: "Disconnect", danger: true, confirm: `${called(agent)} stops being ${nameOf(app)} and goes back to the login of the computer: what it does in GitHub will have your name. Its key is forgotten, so to connect it again it needs a new app`, change: { path: "DELETE /github/apps/:agent", input: { agent } } },
  ] };
}

/** The app of an agent, to change it. */
function find(dir, agent) {
  const app = appOf(dir, agent);
  if (!app) throw new Fatal(`${userName(agent)} is not connected to GitHub`, 404);
  return app;
}

/** PUT /github/apps/:agent/people/:person */
export async function share({ agent, person: name, on }, who) {
  const app = find(who.dir, agent);
  const agents = await who.call("GET /agents");
  const called = callingOf(agents);
  if (!agents.some((one) => one.name === name && !one.model)) throw new Fatal(`there is no person called ${name}`, 404);
  if (typeof on !== "boolean") throw new Fatal("on is true or false", 400);
  const { holder, removed } = await who.call("person/access", { name });
  const others = (app.people ?? []).filter((one) => one.split("/")[0] !== holder);
  saveApp(who.dir, agent, { ...app, people: on ? [...others, personKey(holder, removed)] : others });
  if (!on) await end(who, agent, name);
  await who.call("view/refresh", { path: "GET /settings" });
  return { text: `${called(name)} ${on ? "can" : "cannot"} make ${called(agent)} use GitHub${on ? "" : " anymore"}.` };
}

/** DELETE /github/apps/:agent. GitHub has no way to delete an app from here. */
export async function disconnect({ agent }, who) {
  const app = find(who.dir, agent);
  const called = callingOf(await who.call("GET /agents"));
  saveApp(who.dir, agent);
  await saveKey(who, agent, null);
  await end(who, agent);
  await who.call("view/refresh", { path: "GET /settings" });
  return { text: `${called(agent)} is not connected to GitHub anymore. The app ${app.slug} is still there, without use: delete it in GitHub, in the settings of ${app.owner.login}, Developer settings, GitHub Apps.` };
}
