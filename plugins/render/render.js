/**
 * A free web service of Render for each person, where the commands of their agents run, and never their whole turns: it has a tenth of a processor and 512 MB.
 * It is a container, so what keeps an agent from another is a user and nono for each one, in service/. Where that does not work nothing runs.
 */
import { Fatal, WORKSPACE, computerKey, computerOf } from "guri";
import { clear, forget, memoryOf, remember, runThere, serviceOf } from "./service.js";

/** By the folder of the data, why the agents cannot be kept apart there. It is tried again when the gateway opens. */
const refused = new Map();
/** What is said of the computer of each agent, by the folder of the data and its key. @type {Map<string, { who: any, state: string, at: number, text?: string }>} */
const computers = new Map();

const idOf = (key) => new Bun.CryptoHasher("sha256").update(key).digest("hex").slice(0, 24);
const nameOf = (who) => `${who.dir} ${computerKey(who)}`;
const refresh = (who) => who.call("agent/machines/refresh").catch(() => {}); // it runs also if the screens cannot be told

async function tell(who, state, text) {
  const name = nameOf(who);
  const before = computers.get(name);
  if (before?.state === state && before.text === text) return;
  computers.set(name, { who, state, at: Date.now(), text });
  await refresh(who);
}

/** Keeps if the agents can be kept apart, and the settings that are open say it. */
async function learn(who, apart) {
  if (memoryOf(who.dir).apart === apart) return;
  remember(who.dir, { apart });
  await who.call("view/refresh", { path: "GET /settings" }).catch(() => {});
}

/** host/render/run. `Program` in src/gateway.js says what it takes and returns. Without `under` it is a program of guri itself. */
export async function run({ command, env, input, seconds, maxChars, home, under }, who) {
  if (home) throw new Fatal(`${command[0]} does not fit in the free computer of Render. Choose another place for this agent`);
  const why = refused.get(who.dir);
  if (why) throw new Fatal(`nothing ran in Render: ${why}`);
  try {
    const program = { id: idOf(computerKey(who)), command: ["/bin/bash", "-c", `${WORKSPACE}; exec "$@"`, "bash", ...command], env, input, seconds, maxChars, own: !under };
    const ran = await runThere(who, program, (state) => tell(who, state));
    if (ran.refused) {
      const text = `the agents could not be kept apart there: ${ran.refused}`;
      if (ran.passing) throw new Error(`nothing ran in Render: ${text}`);
      refused.set(who.dir, text);
      await learn(who, ran.refused);
      throw new Fatal(`nothing ran in Render: ${text}`);
    }
    await learn(who, "");
    await tell(who, "on");
    return ran;
  } catch (error) {
    // The computer did not fail if somebody stopped it, or if it was there.
    if (!who.signal?.aborted && !error.cut) await tell(who, "failed", error.message);
    else if (computers.delete(nameOf(who))) await refresh(who);
    throw error;
  }
}

/** host/render/missing */
export const missing = (_, { dir }) => refused.get(dir);

/** host/render/list. What sleeps has no files, so there is nothing to say of it. */
export const list = (_, { dir }) => [...computers.values()].flatMap(({ who, state, at, text }) => {
  const { until } = serviceOf(who);
  return who.dir !== dir || (state === "on" && until < Date.now()) ? [] : [{ ...computerOf(computerKey(who)), state, at, text, until: state === "on" ? until : undefined }];
});

/** host/render/status */
export const status = () => ({ places: [{ facts: ["a free service for each person, with 512 MB", "it sleeps after 15 min without commands, and loses its files", "all of them share 750 hours a month"], to: "plugins/render" }] });

/** Forgets services and deletes them. Also with the plugin off, when there is no key and all stay. @returns {Promise<string | undefined>} which ones stayed */
async function takeAway(isGone, who) {
  for (const [name, one] of computers) if (one.who.dir === who.dir && isGone(one.who.holder)) computers.delete(name);
  const services = forget(who.dir, isGone);
  if (!services.length) return;
  const { stayed } = await who.call("render/clear", { services }).catch(() => ({ stayed: services.map(({ name }) => name) }));
  return stayed.length ? `these services stay in Render, delete them in its dashboard: ${stayed.join(", ")}` : undefined;
}

/** person/removed */
export async function personRemoved({ holder }, who) {
  await who.call("person/removed", { holder });
  const stayed = await takeAway((whose) => whose === holder || whose.startsWith(`${holder}/`), who);
  if (stayed) console.error(stayed);
}

/** render/reset */
export async function reset(_, who) {
  const stayed = await takeAway(() => true, who);
  if (stayed) throw new Error(stayed);
}

/** host/render/place */
export const place = () => ({
  text: "Your commands run in a small Linux container in Render, Debian on x86_64, in $HOME/workspace: leave your files there. Your home is only for you, this channel and the person who asks. It is slow, with a tenth of a processor and 512 MB for all the agents of that person, so do nothing heavy. You have no sudo: install what you need in your home. Node, Python, git and compilers are there, and the internet. When nothing runs for 15 minutes it sleeps and all your files are lost, so what matters has to go somewhere else before you end, like a git remote or your answer. The next command wakes it up, which takes a minute or more. The other agents of that person see the arguments of your programs with ps: give a secret in the environment or in a file, never as an argument.",
  commands: "in $HOME/workspace, in a small computer in Render that loses its files when it sleeps",
});

export { clear };
export { saveSettings, settings } from "./settings.js";
