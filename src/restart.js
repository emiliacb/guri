/**
 * Opens the gateway again, in another process. The computer, its container and the process that watches stay. What was going on goes on
 * after, as guri.js says.
 */
import { Fatal } from "./db.js";
import { action, change } from "./setting.js";

const ANSWER_MS = 500; // for the answer to leave before the gateway closes
const STEPS_MS = 10_000; // for the steps on their way to end. One that does not is done again when the gateway opens

/** @param {import("./guri.js").Guri} guri */
export function reopen(guri) {
  void Promise.allSettled([Promise.race([guri.stop(), Bun.sleep(STEPS_MS)]), Bun.sleep(ANSWER_MS)]).then(() => guri.restart());
}

/** The option of the settings. */
export const restartOption = () => action("restart", "Restart guri", "Opens the gateway again, for what only changes then. The computer and its container stay on", {
  label: "Restart",
  confirm: `Answers in progress are not lost. Each agent has ${STEPS_MS / 1000} seconds to end the step that it is on, and goes on by itself when guri is back. A longer step is done again, and an agent whose command was cut is told so. What you write meanwhile waits in the field.`,
  change: change("POST /restart"),
});

/** The keys that were only typed in the terminal, because there is no keychain: they are not kept anywhere, so the next gateway would not have them. */
async function typedOnly(guri) {
  const typed = [...guri.paths.values()].flatMap(({ key }) => key && guri.keys[key.name] && !process.env[key.env] ? [key] : []);
  const kept = await Promise.all(typed.map(({ name }) => Bun.secrets.get({ service: "guri", name }).catch(() => null)));
  return typed.filter((_, i) => !kept[i]);
}

/** Throws if another gateway could not open now, before anything changes. Only the owner reads why. */
export async function needOpens(guri, person) {
  const closing = () => { if (guri.stopped) throw new Fatal("the gateway is closing", 409); };
  const refuse = (why) => { throw new Fatal(`nothing changed, because ${person === guri.owner() ? why : "guri would not open again. Tell its owner"}`, 409); };
  closing();
  if (guri.unkept) refuse("guri would not open again: its messages are encrypted, and this computer has no keychain for their key. Get it in Settings, Encryption, and put it in GURI_KEY, in the environment of the server");
  const [lost] = await typedOnly(guri);
  if (lost) refuse(`the ${lost.title} was only typed in the terminal and would be lost. Open the gateway again there${lost.env ? `, with it in ${lost.env}` : ""}`);
  const wrong = await guri.check();
  if (wrong) refuse(`guri would not open again: ${wrong}`);
  closing(); // somebody else can have asked meanwhile
}

async function restart(guri, person) {
  await needOpens(guri, person);
  reopen(guri);
  return { text: "guri opens again in a moment" };
}

/** @param {import("./guri.js").Guri} guri */
export const restartPaths = (guri) => ({
  "POST /restart": { by: "owner", help: "open the gateway again, if a check with a copy of the data says that it can. It answers before it closes, and GET /health answers when it is back", run: (_, { person }) => restart(guri, person) },
});
