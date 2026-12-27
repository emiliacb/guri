/** The field to go to a channel or to a private conversation, or to create one, with what fits below. */
import { avatar } from "./avatar.js";
import { createCommand } from "./command.js";
import { element } from "./element.js";
import { icon } from "./icon.js";
import "./sdk.js";

/**
 * @param {object} options
 * @param {any} options.app
 * @param {any} options.navigation
 * @param {() => Element} options.anchor where it goes when nothing was pressed
 * @param {() => void} options.close
 */
export function createPlaces({ app, navigation, anchor, close }) {
  const problem = Object.assign(element("p", "problem"), { role: "alert" });
  const command = createCommand(navigation, {
    placeholder: "A channel, a person or an agent", label: "Channel, person or agent",
    make({ title, place, icon: own = "hash" }) {
      const mark = place ? icon("plus", { size: 15 }) : title.startsWith("@") ? avatar(app, title.split("/")[0]) : icon(own, { size: 15 });
      return element("ui-command-item", "option", mark, element("span", "", place ? title : title.replace(/^[@#]/, "")), element("small"));
    },
    update(node, { help }) { node.lastElementChild.textContent = help; },
  }, problem);
  const content = element("ui-popover-content", "popup places", command.node);
  const input = command.node.querySelector("input");
  const { ariaLabel: label, placeholder } = input;
  command.node.querySelector(".seek").append(icon("chevron-down", { size: 13 }));
  const popover = element("ui-popover", "", content);
  let asked; // what createNavigation() asks for, while this is open
  let from;

  content.setAttribute("align", "start");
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
        const place = from?.offsetWidth && !from.closest(".drawer") ? from : anchor(); // a drawer leaves, and it would close with it
        const { stays, missing, heading } = now;
        const isOver = !stays && place.matches(".find"); // its field goes where the button is, and what is written does not move
        content.classList.toggle("over", isOver);
        content.setAttribute("side", isOver || place.matches(".place") && app.state.channel !== null ? "top" : "bottom");
        content.setAttribute("side-offset", String(stays || isOver ? -place.offsetHeight : 4)); // when it stays its field goes over the place
        content.classList.toggle("stays", Boolean(stays));
        content.classList.toggle("missing", Boolean(missing));
        input.ariaInvalid = missing ? "true" : null;
        input.ariaLabel = missing ? heading : label;
        input.placeholder = stays ? "#" : placeholder;
        asked = now;
        popover.api.open({ anchor: place });
      } else if (!now && asked) {
        asked = undefined;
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
