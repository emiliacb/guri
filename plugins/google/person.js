/** What a person sees and changes of their account of Google, in the settings. */
import { Fatal } from "guri";
import { read, revoke, save } from "./account.js";
import { clientOf } from "./client.js";
import { GIVES, PLACES } from "./gives.js";
import { forgetLogins } from "./login.js";

const WAIT_MS = 1_000; // the settings do not wait long for a plugin
const ENDED = "https://myaccount.google.com/connections";

/** GET /google/account */
export async function account(_, who) {
  const { person, owner } = who;
  const { id, missing } = await clientOf(who);
  const mine = await Promise.race([read(who, person), Bun.sleep(WAIT_MS).then(() => "locked")]).catch(() => "locked");
  const about = { name: "account", type: "text", title: "Gmail and Calendar" };
  if (mine === "locked") return { options: [{ ...about, value: "Locked", help: "Log out and log in again with your password to see it" }] };
  if (!mine && !id) return { options: [] };
  if (!mine && missing.length) return { options: [{ ...about, value: "Not ready", help: person === owner ? "Finish its setup first, at the end of Plugins" : `@${owner} has to finish its setup first` }] };

  const connecting = {
    name: "connect", type: "action", title: mine ? "Change what you give, or the account" : "Connect Gmail and Calendar", label: mine ? "Change" : "Connect",
    help: "You choose what the agents that you ask can do, and accept it in Google. It is kept encrypted, and only used for you", change: { path: "POST /google/account" },
    fields: Object.entries(GIVES).map(([name, { title, usual }]) => ({ name, title, type: "choice", value: mine ? mine.gives.includes(name) : Boolean(usual), choices: [{ value: true, title: "Yes" }, { value: false, title: "No" }] })),
  };
  if (!mine) return { options: [connecting] };
  const more = missing.length ? [] : [connecting];
  return { options: [
    { ...about, title: "Connected", value: mine.email, help: `The agents that you ask can ${mine.gives.map((name) => GIVES[name].can).join(", ")}`, note: mine.refresh ? undefined : "Google ended the access. Connect it again" },
    { name: "place", type: "choice", title: "Where the agents can use it", help: "In a channel, all who are in it read what the agents answer about your mail. The answers of your routines are in #routines", value: mine.place, choices: Object.entries(PLACES).map(([value, title]) => ({ value, title })), change: { path: "PATCH /google/account", field: "place" } },
    ...more,
    { name: "disconnect", type: "action", title: "Disconnect", help: "guri forgets your account, and its access ends in Google too", label: "Disconnect", danger: true, confirm: "The agents will not be able to use your mail or your calendar", change: { path: "DELETE /google/account" } },
  ] };
}

/** PATCH /google/account */
export async function setPlace({ place }, who) {
  if (!Object.hasOwn(PLACES, place)) throw new Fatal(`it can be ${Object.keys(PLACES).join(", ")}`, 400);
  const mine = await read(who, who.person);
  if (!mine) throw new Fatal("you have no account of Google here", 404);
  await save(who, who.person, { ...mine, place });
}

/** DELETE /google/account */
export async function disconnect(_, who) {
  const { person } = who;
  const mine = await read(who, person);
  forgetLogins(who, person);
  await save(who, person, null);
  if (!mine) throw new Fatal("you have no account of Google here", 404);
  const isOver = await revoke(mine);
  return isOver ? { text: "Disconnected. guri has no access to your account of Google anymore." } : { text: `guri forgot your account, but Google did not answer. End the access there too, in your browser: ${ENDED}`, copy: ENDED };
}

/** google/forget, when the person takes the secret away by another way than here */
export async function forget(_, who) {
  forgetLogins(who, who.person);
  const mine = await read(who, who.person);
  if (mine && !await revoke(mine)) throw new Fatal(`guri forgot your account, but Google did not answer. End the access there too: ${ENDED}`);
}
