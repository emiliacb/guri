/** Suggests the tasks that people write to each other. In task-finder.json there is only which messages had one, with its traits, and how much each trait counts. */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { find, heardBy, isSame, isSure, learn, traitsOf } from "./finder.js";

const DAY_MS = 86_400_000;
const MOST = 3; // suggestions that a person sees in a day

const fileOf = (dir) => join(dir, "task-finder.json");
const read = (dir) => existsSync(fileOf(dir)) ? JSON.parse(readFileSync(fileOf(dir), "utf8")) : { offered: [], learned: {} };
const save = (dir, kept) => writeFileSync(fileOf(dir), JSON.stringify(kept));

/** message/task-finder/heard */
export async function heard({ message, channel, text, author }, { call, dir }) {
  const now = Date.now();
  const task = find(text, now);
  if (!task || !isSure(task, read(dir).learned)) return {};
  const messages = await call("GET /messages", { channel });
  const other = heardBy(text, author, messages.filter(({ person }) => person).map((one) => one.author));
  if (!other) return {};

  // Nothing waits from here until it is saved, or two messages at once would suggest the same.
  const { offered, learned } = read(dir);
  const to = task.kind === "asks" ? other : author;
  const isRepeated = messages.some(({ id, at, content }) => offered.some((one) => one.message === id && one.to === to) && isSame(find(content.text, at)?.goal ?? "", task.goal));
  const isMuch = [author, other].some((name) => offered.filter(({ people, at }) => people.includes(name) && at > now - DAY_MS).length >= MOST);
  if (isRepeated || isMuch) return {};
  save(dir, { offered: [...offered, { message, to, people: [author, other], at: now, traits: traitsOf(task) }], learned });
  await call("message/offer", { message, to, goal: task.goal, until: task.until });
  return {};
}

/** message/task-finder/answered */
export function answered({ message, accepted }, { dir }) {
  const { offered, learned } = read(dir);
  const one = offered.find((offer) => offer.message === message);
  if (one) save(dir, { offered, learned: learn(learned, one.traits, accepted) });
  return {};
}

/** task-finder/reset */
export function reset(_, { dir }) {
  rmSync(fileOf(dir), { force: true });
  return {};
}
