/**
 * What a chat asks: one question at a time, with its options and always with room for an answer in the words of the person. The answers go together,
 * after the last one. The browser loads this file too.
 */

import { moves } from "./keys.js";
import { isAgent } from "./who.js";

/**
 * @param {object} options
 * @param {any} options.app
 * @param {{ text: () => string, set: (text: string) => void }} options.field
 * @param {(path: string, input: object) => Promise<any>} options.edit asks the gateway for a change, and says what went wrong
 */
export function createQuestion({ app, field, edit }) {
  const { state } = app;
  const isOfPerson = (agent) => Boolean(agent) && !isAgent(app, agent);

  /** What was answered until now, which is of the questions with that id: `given` has null for a skipped one, and `marked` the options of the one `at` the screen. */
  function progress({ id }) {
    state.answering ??= {};
    return state.answering[id] ??= { at: 0, given: [], marked: [], chosen: 0 };
  }

  /** @returns {any} what is asked in a channel, if something is and it was not answered. One question without options is only what the agent said, but a person does ask it */
  function needsOf(channel) {
    const { needs, state: is, agent } = app.places().find(({ id }) => id === channel)?.progress ?? {};
    if (is !== "needs" || !needs || agent === app.me()?.name || progress(needs).sent) return;
    return isOfPerson(agent) || needs.questions.length > 1 || needs.questions[0]?.options?.length ? needs : undefined;
  }

  /** False if the gateway did not take the answers. */
  async function answer(needs, value, channel) {
    const mine = progress(needs);
    mine.given[mine.at] = value;
    Object.assign(mine, { at: mine.at + 1, marked: [], chosen: 0 });
    if (mine.at < needs.questions.length) return true;
    mine.sent = true;
    if (await edit("POST /channels/:channel/answers", { channel, id: needs.id, answers: mine.given, host: state.hosts[channel] })) return true;
    Object.assign(mine, { sent: false, at: needs.questions.length - 1 }); // what went wrong is said, and the other answers stay
  }

  function pick(needs, { title }, channel) {
    const mine = progress(needs);
    if (!needs.questions[mine.at].many) return answer(needs, title, channel);
    mine.marked = mine.marked.includes(title) ? mine.marked.filter((one) => one !== title) : [...mine.marked, title];
  }

  function back(needs) {
    const { at, given } = progress(needs);
    Object.assign(progress(needs), { at: at - 1, chosen: 0, marked: Array.isArray(given[at - 1]) ? given[at - 1] : [] });
  }

  /** The question of a channel, or of the one on the screen, with all that can be done as `choices`: the options, which have a `number`, and then what is below them. */
  function shown(channel = state.channel) {
    const needs = needsOf(channel);
    if (!needs) return;
    const { at, given, marked, chosen } = progress(needs);
    const { text, why = "", many = false, options = [] } = needs.questions[at];
    const count = needs.questions.length;
    const choices = [
      ...options.map((option, i) => ({ number: i + 1, title: option.title, note: option.note ?? "", picked: many ? marked.includes(option.title) : given[at] === option.title, run: () => pick(needs, option, channel) })),
      ...(many && marked.length ? [{ title: at + 1 < count ? "Next" : "Send", run: () => answer(needs, marked, channel) }] : []),
      ...(at ? [{ title: "Back", run: () => back(needs) }] : []),
      ...(needs.failed || (count === 1 && !options.length) ? [] : [{ title: "Skip", run: () => answer(needs, null, channel) }]),
    ];
    return { text, why, many, failed: Boolean(needs.failed), step: count > 1 ? `${at + 1} of ${count}` : "", choices, chosen: Math.max(0, Math.min(chosen, choices.length - 1)) };
  }

  return {
    shown,
    pick: (index) => shown()?.choices[index]?.run(),
    /** With nothing written. False if the key is not for the question. */
    press(key) {
      const { choices, chosen } = shown() ?? {};
      if (!choices?.length) return false;
      if (moves(Object.assign(progress(needsOf(state.channel)), { chosen }), key, choices.length)) return true;
      const choice = key === "enter" ? choices[chosen] : choices.find(({ number }) => String(number) === key);
      choice?.run();
      return Boolean(choice);
    },
    /** What was written answers the question on the screen. False if there is none. */
    submit(text) {
      const needs = needsOf(state.channel);
      if (!needs) return false;
      const { channel } = state;
      const { at, marked } = progress(needs);
      void answer(needs, needs.questions[at].many ? [...marked, text] : text, channel).then((taken) => { if (!taken && state.channel === channel && !field.text()) field.set(text); });
      return true;
    },
  };
}
