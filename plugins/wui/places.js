/** The field to go to a channel or to a private conversation, or to create one, with what fits below. */
import { avatar } from "./avatar.js";
import { element } from "./element.js";
import { icon } from "./icon.js";
import { keep } from "./keep.js";
import "./sdk.js";

const keyOf = ({ id, title }) => id === undefined ? title : String(id);

/**
 * @param {object} options
 * @param {any} options.app
 * @param {any} options.navigation
 * @param {() => Element} options.anchor where it goes when nothing was pressed
 * @param {() => void} options.close
 */
export function createPlaces({ app, navigation, anchor, close }) {
  const input = Object.assign(element("input", "small"), { placeholder: "A channel, a person or an agent", autocomplete: "off", spellcheck: false, ariaLabel: "Channel, person or agent" });
  const problem = Object.assign(element("p", "problem"), { role: "alert" });
  const list = element("ui-command-list", "options");
  const field = element("ui-command-input", "", input);
  const command = element("ui-command", "", element("div", "seek", icon("search", { size: 15 }), field), problem, list);
  const content = element("ui-popover-content", "popup places", command);
  const popover = element("ui-popover", "", content);
  let asked; // what createNavigation() asks for, while this is open
  let typed; // what the list is for
  let from;

  command.setAttribute("filter", "false");
  command.setAttribute("auto-highlight", "false");
  content.setAttribute("align", "start");
  content.setAttribute("initial-focus", "none");
  content.setAttribute("final-focus", "none");
  document.body.append(popover);

  command.addEventListener("querychange", ({ detail }) => navigation.type(detail.value));
  command.addEventListener("action", ({ detail }) => navigation.pick(navigation.drawer().items.findIndex((item) => keyOf(item) === detail.value)));
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.stopPropagation(); // the first one closes it, even with something written
    event.preventDefault();
    navigation.leave();
  }, { capture: true });
  popover.addEventListener("openchange", ({ detail }) => { if (!detail.value && navigation.small() === asked) navigation.leave(); });

  return {
    /** What it opens from, the next time. */
    from(node) { from = node; },
    update() {
      const small = navigation.small();
      const now = small?.place ? small : undefined;

      if (now && now !== asked) {
        const place = from?.offsetWidth ? from : anchor();
        content.setAttribute("side", place.classList.contains("place") ? "top" : "bottom");
        command.query = now.start;
        typed = undefined;
        asked = now;
        popover.api.open({ anchor: place });
        input.focus({ preventScroll: true });
        input.setSelectionRange(/[@#/]$/.test(now.start) ? now.start.length : 0, now.start.length);
      } else if (!now && asked) {
        asked = undefined;
        from = undefined;
        popover.api.close();
        close();
      }
      if (!asked) return;
      const { items, chosen } = navigation.drawer();
      problem.textContent = app.state.notice ?? "";
      problem.hidden = !app.state.notice;
      keep(list, items, {
        key: keyOf,
        make(item) {
          const { title, place } = item;
          const mark = place ? icon("plus", { size: 15 }) : title.startsWith("@") ? avatar(app, title.split("/")[0]) : icon("hash", { size: 15 });
          const node = element("ui-command-item", "option", mark, element("span", "", place ? title : title.slice(1)), element("small"));
          node.setAttribute("value", keyOf(item));
          return node;
        },
        update(node, { help }) { node.lastElementChild.textContent = help; },
      });
      if (typed === asked.text) return;
      typed = asked.text;
      command.value = items[chosen] ? keyOf(items[chosen]) : null;
    },
  };
}
