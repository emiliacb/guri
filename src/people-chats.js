/**
 * How a chat between two people is: `agent` is the one in charge of it, and `asker` the other one. A person has no turns, so what they write
 * changes nothing by itself: only the messages with an `end` do, and the last of them says how the chat is.
 */
const AGAIN = "Ask again";
const AWAY = "Archive it";

export const lastMove = ({ rows }) => rows.findLast(({ content }) => content.end);
export const isPutAway = (chat) => Boolean(chat.opening.content.archived) && !(lastMove(chat)?.id > chat.opening.content.archived.id);

/**
 * @param {import("./chats.js").Chat} chat
 * @returns {Pick<import("./chats.js").Progress, "state" | "step" | "since" | "on" | "until" | "result" | "needs">}
 */
export function peoplesState(chat, now = Date.now()) {
  const { agent, asker, opening } = chat;
  const { archived } = opening.content;
  const { id, at, content: { end = {} } } = lastMove(chat) ?? opening;

  if (isPutAway(chat)) return { state: "archived", step: "", since: archived.at, result: archived.as === "done" ? end.done ?? "" : undefined };
  if (end.done !== undefined) return { state: "done", step: "", since: at, result: end.done };
  if (end.started) return { state: "working", step: "Started", since: at };
  if (end.until > now) return { state: "waiting", step: "Waiting until", since: at, until: end.until };
  if (end.failed === undefined && !end.questions) return { state: "todo", step: `Waiting for ${agent}`, since: end.until ?? at, on: agent };

  const questions = end.questions ?? [{ text: end.failed, options: [{ title: AGAIN }, { title: AWAY }] }];
  return { state: "needs", step: "", since: at, on: asker, needs: { id, failed: end.failed !== undefined, text: questions[0].text, questions } };
}
