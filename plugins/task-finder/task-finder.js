/** Suggests the tasks that people write to each other. It keeps nothing: what was suggested is in the messages. */
import { find, heardBy, isSame, isSure } from "./finder.js";

/** message/task-finder/heard */
export async function heard({ message: { id, text, author }, people }, { call }) {
  const task = find(text, Date.now());
  const other = task && isSure(task) && heardBy(text, author, people);
  if (!other) return {};
  const to = task.kind === "asks" ? other : author;
  const before = await call("message/before");
  const isRepeated = before.some(({ offer }) => offer?.to === to && isSame(offer.goal, task.goal));
  if (isRepeated) return {};
  await call("message/offer", { message: id, to, goal: task.goal, until: task.until && new Date(task.until).toISOString().slice(0, 16) });
  return {};
}
