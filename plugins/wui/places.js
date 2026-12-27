/** The field to go to a channel or to a private conversation, or to create one, with what fits below. */
import { marked } from "/ui.js";
import { avatar } from "./avatar.js";
import { createCommand } from "./command.js";
import { element } from "./element.js";
import { arrow, icon } from "./icon.js";
import "./sdk.js";

/**
 * @param {object} options
 * @param {any} options.app
 * @param {any} options.navigation
 * @param {(small: { start: string, stays?: boolean }) => Element} options.anchor where it goes when nothing was pressed
 * @param {() => void} options.close
 */
export function createPlaces({ app, navigation, anchor, close }) {
  const problem = Object.assign(element("p", "problem"), { role: "alert" });
  const command = createCommand(navigation, {
    placeholder: "Search…", label: "Search",
    make({ title, place, header, icon: own }) {
      if (header) return element("h2", "", title);
      const mark = place ? icon("plus", { size: 15 }) : !own && title.startsWith("@") ? avatar(app, title) : icon(own ?? "hash", { size: 15 });
      return element("ui-command-item", `option${own === "message" ? " said" : ""}`, mark, element("span", "", place || own ? title : title.replace(/^[@#]/, "")), element("small"));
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
  const content = element("ui-popover-content", "popup places", command.node);
  const input = command.node.querySelector("input");
  const { ariaLabel: label, placeholder } = input;
  const seek = command.node.querySelector(".seek"); // its arrow is only seen while the list is open
  seek.dataset.open = "";
  seek.append(arrow(13));
  const popover = element("ui-popover", "", content);
  let asked; // what createNavigation() asks for, while this is open
  let from;
  let opened; // the place of the field, while the list that it opened is there

  content.setAttribute("initial-focus", "none");
  content.setAttribute("final-focus", "none");
  document.body.append(popover);
  popover.addEventListener("openchange", ({ detail }) => { if (!detail.value && navigation.small() === asked) navigation.leave(); });

  return {
    /** What it opens from, the next time. */
    from(node) { from = node; },
    update() {
      const small = navigation.small();
      const now = small?.place && !small.list ? small : undefined;

      if (now && now !== asked) {
        const place = from?.offsetWidth && !from.closest(".drawer") ? from : anchor(now); // a drawer leaves, and it would close with it
        const { stays, missing, heading } = now;
        const isWide = !stays && place.act === "search";
        content.classList.toggle("wide", isWide);
        content.setAttribute("align", isWide ? "end" : "start");
        content.setAttribute("side", place.matches(".place") && app.state.channel !== null ? "top" : "bottom");
        content.setAttribute("side-offset", String(stays || isWide ? -place.offsetHeight : 4)); // its field goes over what opened it
        content.classList.toggle("stays", Boolean(stays));
        content.classList.toggle("missing", Boolean(missing));
        input.ariaInvalid = missing ? "true" : null;
        input.ariaLabel = missing ? heading : label;
        input.placeholder = stays ? "#" : placeholder;
        asked = now;
        popover.api.open({ anchor: place });
        opened = place.matches(".place") ? place : undefined;
        opened?.setAttribute("aria-expanded", "true");
      } else if (!now && asked) {
        opened?.removeAttribute("aria-expanded");
        asked = opened = undefined;
        from = undefined;
        popover.api.close();
        close();
      }
      if (!asked) return;
      problem.textContent = app.state.notice ?? "";
      problem.hidden = !app.state.notice;
      command.update(asked);
    },
  };
}
