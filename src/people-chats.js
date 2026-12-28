/**
 * How a chat between two people is: `agent` is the one in charge of it, and `asker` the other one. A person has no turns, so what they write
 * changes nothing by itself: only the messages with an `end` do, and the last of them says how the chat is.
 */
import { Fatal } from "./db.js";

const AGAIN = "Ask again";
export const AWAY = "Archive it";
/** What only who is in charge says. */
const OWN = ["started", "failed", "asks", "waits"];

export const lastMove = ({ rows }) => rows.findLast(({ content }) => content.end);
export const isPutAway = (chat) => Boolean(chat.opening.content.archived) && !(lastMove(chat)?.id > chat.opening.content.archived.id);

/**
 * @param {import("./chats.js").Chat} chat
 * @param {(name: string) => string} [called] the name that is shown of somebody
 * @returns {Pick<import("./chats.js").Progress, "state" | "step" | "since" | "on" | "until" | "result" | "needs">}
 */
export function peoplesState(chat, called = (name) => name, now = Date.now()) {
  const { agent, asker, opening } = chat;
  const { archived } = opening.content;
  const { id, at, content: { end = {} } } = lastMove(chat) ?? opening;

  if (isPutAway(chat)) return { state: "archived", step: "", since: archived.at, result: archived.as === "done" ? end.done ?? "" : undefined };
  if (end.done !== undefined) return { state: "done", step: "", since: at, result: end.done };
  if (end.started) return { state: "working", step: "Started", since: at };
  if (end.until > now) return { state: "waiting", step: "Waiting until", since: at, until: end.until };
  if (end.failed === undefined && !end.questions) return { state: "todo", step: `Waiting for ${called(agent)}`, since: end.until ?? at, on: agent };

  const questions = end.questions ?? [{ text: end.failed, options: [{ title: AGAIN }, { title: AWAY }] }];
  return { state: "needs", step: "", since: at, on: asker, needs: { id, failed: end.failed !== undefined, text: questions[0].text, questions } };
}

/**
 * What the message of a person says when they move a chat.
 * @param {import("./chats.js").Chat} chat
 * @param {string} called the name that is shown of the person
 * @param {{ is: string, text?: string, until?: number }} move `is` can be started, done, failed, asks, waits or reopened
 * @returns {{ text: string, system?: boolean, end: import("./chats.js").End }}
 */
export function moveOf(chat, person, called, { is, text = "", until }) {
  const said = text.trim();
  const notice = (does, end) => ({ text: `${called} ${does}.`, system: true, end });
  const spoken = (end) => {
    if (!said) throw new Fatal("text is missing", 400);
    return { text: said, end };
  };
  const moves = {
    started: () => notice("started", { started: true }),
    done: () => said ? spoken({ done: said }) : notice("says that it is done", { done: "" }),
    failed: () => spoken({ failed: said }),
    asks: () => spoken({ questions: [{ text: said, options: [] }] }),
    waits: () => notice(`goes on with it at ${new Date(until).toLocaleString("sv")}, in the clock of the gateway`, { until }),
    reopened: () => notice("opened it again", { reopened: true }),
  };
  if (!Object.hasOwn(moves, is)) throw new Fatal(`is can be ${Object.keys(moves).join(", ")}`, 400);
  if (OWN.includes(is) && person !== chat.agent) throw new Fatal(`only ${chat.agent} can say that`, 403);
  const isOver = ["done", "archived"].includes(peoplesState(chat).state);
  if (isOver !== (is === "reopened")) throw new Fatal(isOver ? "it is over. Open it again first" : "it is open already", 409);
  return moves[is]();
}
