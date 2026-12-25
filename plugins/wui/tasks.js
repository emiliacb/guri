/** The tasks that were asked for in a conversation or in a page: one line for each one, with what it needs or does. */
import { lineOf } from "/ui.js";
import { avatar } from "./avatar.js";
import { button, element } from "./element.js";
import { icon } from "./icon.js";
import { isNew } from "./keep.js";
import { plainText } from "./markdown.js";

/** @param {any} place the channel of the task */
function lineNode({ name, task }, app, act) {
  const says = task.state === "working" ? "Working now" : plainText(lineOf(task));
  return button(act, `task-line ${task.state}`, avatar(app, task.agent), element("b", "", name.split("/").at(-1)), element("small", "", says));
}

const drawnOf = ({ id, name, task }, app) => [id, name, task.state, task.agent, app.colorOf(task.agent), lineOf(task)];

/** The ones of a page. Each one is a `stop` of createCenter(). */
export function drawTasks(node, tasks, app) {
  if (isNew(node, "tasks", tasks.map((one) => drawnOf(one, app)))) node.replaceChildren(...tasks.map((one) => Object.assign(lineNode(one, app, "run"), { className: `stop task-line ${one.task.state}`, stop: `task ${one.id}` })));
}

/**
 * The ones that were asked for together, below how many are done.
 * @param {{ tasks: any[], text: string, picked: any, open: boolean }} card `picked` is the id of the message of the one that the keys chose
 */
export function drawTogether(node, { tasks, text, picked, open }, app) {
  const alone = tasks.length === 1;
  if (isNew(node, "tasks", [text, open, tasks.map(({ content }) => drawnOf(content.child, app))])) {
    const count = Object.assign(button("together", "together", text, icon("chevron-right", { size: 13 })), { ariaExpanded: String(open) });
    const lines = tasks.map(({ id, content: { child } }) => Object.assign(lineNode(child, app, "task"), { channel: child.id, message: id }));
    node.replaceChildren(...(alone ? [] : [count]), ...(alone || open ? [element("div", "task-lines", ...lines)] : []));
  }
  for (const line of node.querySelectorAll(".task-line")) line.classList.toggle("chosen", line.message === picked);
}
