/** Suggests the tasks that people write to each other. It keeps nothing: what was suggested is in the messages, and how many in this day only in memory. */
import { find, heardBy, isSame, isSure } from "./finder.js";

const DAY_MS = 86_400_000;
const MOST = 3; // suggestions that a person sees in a day

let offered = []; // who saw each one, and when

/** message/task-finder/heard */
export async function heard({ message: { id, text, author }, people }, { call }) {
  const now = Date.now();
  const task = find(text, now);
  const other = task && isSure(task) && heardBy(text, author, people);
  if (!other) return {};
  const to = task.kind === "asks" ? other : author;
  const before = await call("message/before");

  // Nothing waits from here until it is counted, or several messages at once would be more than MOST.
  offered = offered.filter(({ at }) => at > now - DAY_MS);
  const isRepeated = before.some(({ offer }) => offer?.to === to && isSame(offer.goal, task.goal));
  const isMuch = [author, other].some((name) => offered.filter((one) => one.people.includes(name)).length >= MOST);
  if (isRepeated || isMuch) return {};
  offered.push({ people: [author, other], at: now });
  await call("message/offer", { message: id, to, goal: task.goal, until: task.until && new Date(task.until).toISOString().slice(0, 16) });
  return {};
}
