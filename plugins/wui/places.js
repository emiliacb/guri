/** The field to go to a channel or to a private conversation, or to create one, with what fits below. */
import { marked } from "/ui.js";
import { avatar } from "./avatar.js";
import { createCommand } from "./command.js";
import { element } from "./element.js";
import { icon } from "./icon.js";
import "./sdk.js";

/**
 * @param {object} options
 * @param {any} options.app
 * @param {any} options.navigation
 * @param {(small: { start: string, over?: boolean }) => Element} options.anchor where it goes when nothing was pressed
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
  const popover = element("ui-popover", "", content);
  let asked; // what createNavigation() asks for, while this is open
  let from;
  let named; // what it is opened from

  /** Where the name is, which the CSS of what opens over it counts from. The keyboard of a phone moves it. */
  function locate() {
    const { left, top, bottom } = named.getBoundingClientRect();
    for (const [side, at] of Object.entries({ left, top, bottom })) popover.style.setProperty(`--name-${side}`, `${at}px`);
  }

  content.setAttribute("initial-focus", "none");
  content.setAttribute("final-focus", "none");
  document.body.append(popover);
  const list = command.node.querySelector(".options"); // when it gets its size, or another one, the chosen one is still seen
  new ResizeObserver(() => list.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" })).observe(list);
  for (const moves of [window, window.visualViewport]) moves.addEventListener("resize", () => { if (asked) locate(); });
  popover.addEventListener("openchange", ({ detail }) => { if (!detail.value && navigation.small() === asked) navigation.leave(); });

  return {
    /** What it opens from, the next time. */
    from(node) { from = node; },
    update() {
      const small = navigation.small();
      const now = small?.place && !small.list ? small : undefined;

      if (now && now !== asked) {
        const place = from?.offsetWidth && !from.closest(".drawer") ? from : anchor(now); // a drawer leaves, and it would close with it
        const { stays, over, missing, heading } = now;
        const isWide = !over && place.act === "search";
        content.classList.toggle("wide", isWide);
        content.setAttribute("align", isWide ? "end" : "start");
        content.setAttribute("side", place.matches(".place") && app.state.channel !== null ? "top" : "bottom");
        content.setAttribute("side-offset", String(isWide ? -place.offsetHeight : 4)); // its field goes over what opened it
        content.classList.toggle("over", over);
        input.parentElement.parentElement.style.paddingInline = over ? getComputedStyle(place).paddingLeft : ""; // the name is written where it was
        content.classList.toggle("missing", Boolean(missing));
        input.ariaInvalid = missing ? "true" : null;
        input.ariaLabel = missing ? heading : label;
        input.placeholder = over ? "#" : placeholder;
        asked = now;
        named = place;
        locate();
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
