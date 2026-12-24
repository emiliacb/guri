/**
 * What a task asks: one question at a time, with its options and always with room for an answer in the words of the person. The answers go together,
 * after the last one. The browser loads this file too.
 */

/**
 * @param {object} options
 * @param {any} options.app
 * @param {(path: string, input: object) => Promise<any>} options.edit asks the gateway for a change, and says what went wrong
 */
export function createQuestion({ app, edit }) {
  const { state } = app;

  /** What was answered until now, which is of the questions with that id: `given` has null for a skipped one, and `marked` the options of the one `at` the screen. */
  function progress({ id }) {
    if (state.answering?.id !== id) state.answering = { id, at: 0, given: [], marked: [], chosen: 0 };
    return state.answering;
  }

  /** @returns {any} what is asked in a channel, if something is and it was not answered. One question without options is only what the agent said */
  function needsOf(channel) {
    const { needs, state: is } = app.places().find(({ id }) => id === channel)?.task ?? {};
    if (is !== "needs" || !needs || progress(needs).sent) return;
    return needs.questions.length > 1 || needs.questions[0]?.options?.length ? needs : undefined;
  }

  async function answer(needs, value) {
    const { channel } = state;
    const mine = progress(needs);
    mine.given[mine.at] = value;
    Object.assign(mine, { at: mine.at + 1, marked: [], chosen: 0 });
    if (mine.at < needs.questions.length) return;
    mine.sent = true;
    if (await edit("POST /channels/:channel/answers", { channel, id: needs.id, answers: mine.given })) return;
    Object.assign(mine, { sent: false, at: needs.questions.length - 1 }); // what went wrong is said, and the other answers stay
  }

  function pick(needs, { title }) {
    const mine = progress(needs);
    if (!needs.questions[mine.at].many) return answer(needs, title);
    mine.marked = mine.marked.includes(title) ? mine.marked.filter((one) => one !== title) : [...mine.marked, title];
  }

  function back() {
    const { at, given } = state.answering;
    Object.assign(state.answering, { at: at - 1, chosen: 0, marked: Array.isArray(given[at - 1]) ? given[at - 1] : [] });
  }

  /** The question on the screen, with all that can be done as `choices`: the options, which have a `number`, and then what is below them. */
  function shown() {
    const needs = needsOf(state.channel);
    if (!needs) return;
    const { at, given, marked, chosen } = progress(needs);
    const { text, why = "", many = false, options = [] } = needs.questions[at];
    const count = needs.questions.length;
    const choices = [
      ...options.map((option, i) => ({ number: i + 1, title: option.title, note: option.note ?? "", picked: many ? marked.includes(option.title) : given[at] === option.title, run: () => pick(needs, option) })),
      ...(many && marked.length ? [{ title: at + 1 < count ? "Next" : "Send", run: () => answer(needs, marked) }] : []),
      ...(at ? [{ title: "Back", run: back }] : []),
      ...(needs.failed ? [] : [{ title: "Skip", run: () => answer(needs, null) }]),
    ];
    return { text, why, many, failed: Boolean(needs.failed), step: count > 1 ? `${at + 1} of ${count}` : "", choices, chosen: Math.min(chosen, choices.length - 1) };
  }

  return {
    shown,
    pick: (index) => shown()?.choices[index]?.run(),
    /** With nothing written. False if the key is not for the question. */
    press(key) {
      const { choices, chosen } = shown() ?? {};
      if (!choices) return false;
      const step = { up: -1, down: 1 }[key];
      const at = key === "enter" ? chosen : choices.findIndex(({ number }) => String(number) === key);
      if (step) state.answering.chosen = (chosen + step + choices.length) % choices.length;
      else choices[at]?.run();
      return Boolean(step) || at >= 0;
    },
    /** What was written answers the question on the screen. False if there is none. */
    submit(text) {
      const needs = needsOf(state.channel);
      if (!needs) return false;
      const { at, marked } = progress(needs);
      answer(needs, needs.questions[at].many ? [...marked, text] : text);
      return true;
    },
  };
}
