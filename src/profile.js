/** What is seen of a person or an agent in the center. The browser loads this file too. */
import { doingOf } from "./jobs.js";

export function profileOf(app, name) {
  const { model, profile, picture } = app.agents().find((one) => one.name === name) ?? {};
  const empty = model ? `Nothing is said about ${name} yet. Ask an agent to write it.` : name === app.state.person ? "Nothing is said about you yet. Write it in your settings, in Profile." : `Nothing is said about ${name} yet.`;
  const does = model || name === app.state.person ? [{ id: "picture", title: "Change picture" }, ...(picture ? [{ id: "animal", title: "Use the little animal" }] : [])] : [];
  const doing = doingOf(app.places(), name, app.state.person);
  return { kind: "profile", title: `Profile of ${name}`, name, role: model ? `Agent · ${model}` : "Person", about: profile || empty, does, doing, idle: doing.length ? "" : "No open chats that you can see", note: "" };
}
