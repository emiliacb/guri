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
  const popover = element("ui-popover", "", content);
  let asked; // what createNavigation() asks for, while this is open
  let from;
  let over; // the place that it is open at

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
        const { missing, heading, hint } = now;
        content.setAttribute("side", place.classList.contains("place") ? "top" : "bottom");
        content.setAttribute("side-offset", missing ? -place.offsetHeight : 4); // its field goes over the place
        content.classList.toggle("missing", Boolean(missing));
        input.ariaInvalid = missing ? "true" : null;
        input.ariaLabel = missing ? heading : label;
        input.placeholder = missing ? hint : placeholder;
        over = place;
        asked = now;
        popover.api.open({ anchor: place });
      } else if (!now && asked) {
        asked = undefined;
        from = undefined;
        popover.api.close();
        close();
      }
      if (!asked) return;
      if (over.classList.contains("place")) content.style.setProperty("--space", `${over.getBoundingClientRect().top + (asked.missing ? over.offsetHeight - 8 : 12)}px`); // or it would go below, over what is written
      problem.textContent = app.state.notice ?? "";
      problem.hidden = !app.state.notice;
      command.update(asked);
    },
  };
}
