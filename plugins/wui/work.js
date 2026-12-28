/**
 * How the work of the agents is seen: a line in the conversation, and a region that tells its end. It only
 * says what the gateway says today: the first agent that works in each channel, with the tool that it uses. The steps of a turn, several
 * agents in one channel and whether it failed go here too when the gateway sends them.
 */
import { createWork, shownName, shownPlace, workTexts } from "/ui.js";
import { button, element, named } from "./element.js";
import { icon } from "./icon.js";

const PAUSE_MS = 500; // after a turn ends, so a second click on Stop is not for what comes next

export const workMark = () => Object.assign(element("span", "pulse"), { role: "img", ariaLabel: "An agent works here" });

/** What createWork() knows, with a region that says the end of each work to who does not see it. */
export function followWork(app, redraw) {
  const region = Object.assign(element("div", "unseen-text"), { role: "status" });
  let ended = 0;

  document.body.append(region);

  /** What happened when an agent stops working in a channel. Only the messages of the one on the screen are known. */
  function outcome(bot, { id, name }) {
    const last = id === app.state.channel ? app.messages(id).findLast(({ author }) => author === bot) : undefined;
    if (last?.content.system) return last.content.text;
    return `${shownName(app, bot)} ${last ? "answered" : "finished"} in ${shownPlace(app, name)}`;
  }

  const work = createWork(app, redraw, (bot, place) => {
    ended = Date.now();
    region.textContent = outcome(bot, place);
  });
  return { ...work, justEnded: () => Date.now() - ended < PAUSE_MS };
}

/** What goes in the message of an agent that did not answer yet: one line, which changes in its place. */
export function workNode(stop) {
  const text = element("span", "doing");
  const time = element("span", "lasted");
  const end = button("stop", "button small-button", icon("stop", { size: 13 }), "Stop");
  const node = element("div", "work", workMark(), text, time, named(end, "Stop what it is doing"));

  end.addEventListener("click", stop);
  return {
    node,
    update(work, now) {
      const [doing, long] = workTexts(work, now);
      if (text.textContent !== doing) text.textContent = doing;
      if (time.textContent !== long) time.textContent = long;
    },
  };
}
