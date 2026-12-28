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
export async function heard({ message: { id, text, author }, people }, { call, dir }) {
  const now = Date.now();
  const task = find(text, now);
  if (!task || !isSure(task, read(dir).learned)) return {};
  const other = heardBy(text, author, people);
  if (!other) return {};
  const before = await call("message/before");

  // Nothing waits from here until it is saved, or two messages at once would suggest the same.
  const { offered, learned } = read(dir);
  const to = task.kind === "asks" ? other : author;
  const isRepeated = before.some(({ offer }) => offer?.to === to && isSame(offer.goal, task.goal));
  const isMuch = [author, other].some((name) => offered.filter((one) => one.people.includes(name) && one.at > now - DAY_MS).length >= MOST);
  if (isRepeated || isMuch) return {};
  save(dir, { offered: [...offered, { message: id, to, people: [author, other], at: now, traits: traitsOf(task) }], learned });
  await call("message/offer", { message: id, to, goal: task.goal, until: task.until && new Date(task.until).toISOString().slice(0, 16) });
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
