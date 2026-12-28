/** What a chat asks, over the field where the person writes: one question at a time, with its options. What is written there answers it too. And in its place, in a chat between two people, a line with how it is and what they can say of it. */
import { shownName } from "/ui.js";
import { avatar } from "./avatar.js";
import { button, element, hide } from "./element.js";
import { icon } from "./icon.js";
import { isNew } from "./keep.js";

/**
 * @param {object} options
 * @param {HTMLElement} options.node
 * @param {HTMLElement} options.line the one of the chat between two people
 * @param {any} options.app
 * @param {any} options.navigation
 * @param {() => void} options.redraw
 */
export function createQuestionCard({ node, line, app, navigation, redraw }) {
  function draw({ text, why, many, failed, step, choices }, agent, called) {
    const optionOf = ({ number, title, note, picked }) => Object.assign(button("pick", "option",
      element("span", "number", many ? picked ? icon("check", { size: 12 }) : "" : number),
      element("span", "", element("b", "", title), note ? element("small", "", note) : "")), { ariaPressed: String(picked) });
    const nodes = choices.map((one, at) => Object.assign(one.number ? optionOf(one) : button("pick", ["Next", "Send"].includes(one.title) ? "button primary" : "button", one.title), { at }));
    node.replaceChildren(
      element("header", "", avatar(app, agent), element("span", "", failed ? `${called} could not go on` : `${called} asks`), element("small", "", step)),
      element("h2", "", text),
      ...(why ? [element("p", "", why)] : []),
      element("div", "options", ...nodes.filter((_, at) => choices[at].number)),
      element("div", "after", ...nodes.filter((_, at) => !choices[at].number)),
    );
  }

  node.addEventListener("click", ({ target }) => {
    const pressed = target.closest("button");
    if (!pressed) return;
    navigation.question.pick(pressed.at);
    redraw();
  });

  line.addEventListener("click", ({ target }) => {
    const pressed = target.closest("button");
    if (!pressed) return;
    navigation.telling.pick(pressed.at);
    redraw();
  });
  function drawLine() {
    const { says, choices } = navigation.telling.shown() ?? {};
    hide(line, !choices);
    if (!choices || !isNew(line, "says", [app.state.channel, says, choices.map(({ title, primary }) => [title, primary])])) return;
    line.replaceChildren(element("span", "", says), ...choices.map(({ title, primary }, at) => Object.assign(button("say", `button small-button${primary ? " primary" : ""}`, title), { at })));
  }

  return {
    update() {
      drawLine();
      const shown = navigation.question.shown();
      node.hidden = !shown;
      if (!shown) return;
      const { chosen, ...all } = shown;
      const { agent } = app.places().find(({ id }) => id === app.state.channel).progress;
      const called = shownName(app, agent);
      if (isNew(node, "question", [all, agent, called, app.colorOf(agent)])) draw(shown, agent, called);
      for (const one of node.querySelectorAll("button")) one.classList.toggle("chosen", one.at === chosen);
      if (isNew(node, "chosen", chosen)) node.querySelector(".chosen")?.scrollIntoView({ block: "nearest" });
    },
  };
}
