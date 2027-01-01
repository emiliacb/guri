/** A field with the places, the messages and all that fits below it, for what createNavigation() asks for: Search, and what is chosen over the message. */
import { marked } from "/ui.js";
import { avatar, pictured } from "./avatar.js";
import { createCommand } from "./command.js";
import { element } from "./element.js";
import { icon } from "./icon.js";

/** What says which one it is now, and in the others keeps its room. */
function tick(checked) {
  const mark = icon("check", { size: 15 });
  mark.style.visibility = checked ? "" : "hidden";
  return mark;
}

/** @param {any} app @param {any} navigation */
export function createFinder(app, navigation) {
  const problem = Object.assign(element("p", "problem"), { role: "alert" });
  const about = element("p", "explains");
  const command = createCommand(navigation, {
    placeholder: "Search…", label: "Search",
    make({ title, place, header, checked, picture, icon: own }) {
      if (header) return element("h2", "", title);
      const mark = checked !== undefined ? tick(checked) : place ? icon("plus", { size: 15 }) : !own && title.startsWith("@") ? avatar(app, title) : pictured(app, picture, icon(own ?? "hash", { size: 15 }));
      return element("ui-command-item", `option${own === "message" ? " said" : ""}`, mark, element("span", "", place || own ? title : title.replace(/^#/, "")), element("small"));
    },
    update(node, { title, help, header, marks, id, writes }) {
      node.classList.toggle("operator", Boolean(writes));
      node.classList.toggle("operators", id === "filters");
      if (writes) node.title = help;
      if (header) return;
      const put = (where, text) => where.replaceChildren(...marked(text, marks).map(([part, isMarked]) => isMarked ? element("mark", "", part) : part));
      if (marks) put(node.children[1], title);
      put(node.lastElementChild, help);
    },
  }, problem);
  const { node } = command;
  node.append(about);
  const list = node.querySelector(".options"); // when it gets its size, or another one, the chosen one is still seen
  new ResizeObserver(() => list.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" })).observe(list);

  return {
    node, input: node.querySelector("input"), seek: node.querySelector(".seek"), clear: command.clear,
    /** @param {boolean} [takes] as createCommand() says */
    update(asked, takes) {
      about.textContent = asked.about ?? "";
      about.hidden = !asked.about;
      problem.textContent = app.state.notice ?? "";
      problem.hidden = !app.state.notice;
      command.update(asked, takes);
    },
  };
}
