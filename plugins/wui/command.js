/** A field with what fits below, for what createNavigation() asks for: the place to go to, and the keys. */
import { element } from "./element.js";
import { icon } from "./icon.js";
import { keep } from "./keep.js";
import "./sdk.js";

const keyOf = ({ id, title }) => id === undefined ? title : String(id);

/**
 * @param {any} navigation
 * @param {{ placeholder: string, label: string, make: (item: any) => Element, update?: (node: any, item: any) => void }} how
 * @param {...Element} between what goes between the field and the list
 */
export function createCommand(navigation, { placeholder, label, make, update }, ...between) {
  const input = Object.assign(element("input", "small"), { placeholder, autocomplete: "off", spellcheck: false, ariaLabel: label });
  input.setAttribute("autocorrect", "off");
  const list = element("ui-command-list", "options");
  const command = element("ui-command", "", element("div", "seek", icon("search", { size: 15 }), element("ui-command-input", "", input)), ...between, list);
  let asked; // what the list is for
  let typed;
  let given; // the one that was chosen here, and not by who uses it

  command.setAttribute("filter", "false");
  command.setAttribute("auto-highlight", "false");
  command.addEventListener("querychange", ({ detail }) => navigation.type(detail.value));
  command.addEventListener("action", ({ detail }) => navigation.pick(navigation.drawer().items.findIndex((item) => keyOf(item) === detail.value)));
  input.addEventListener("keydown", (event) => {
    const isEarly = event.key === "Enter" && !event.isComposing && input.value !== typed; // the list on the screen is still the one of before
    if (event.key !== "Escape" && !isEarly) return;
    event.stopPropagation(); // the first one closes it, even with something written
    event.preventDefault();
    if (!isEarly) return navigation.leave();
    navigation.type(input.value);
    navigation.pick(navigation.drawer().chosen);
  }, { capture: true });

  return {
    node: command,
    /** @param {{ start: string, text: string }} now what is asked for */
    update(now) {
      const { items, chosen } = navigation.drawer();
      keep(list, items, { key: keyOf, update, make: (item) => Object.assign(make(item), { value: keyOf(item) }) });
      if (now !== asked) {
        command.query = now.start;
        input.focus({ preventScroll: true });
        input.setSelectionRange(/[@#/]$/.test(now.start) ? now.start.length : 0, now.start.length);
      } else if (typed === now.text && ![undefined, given].includes(list.querySelector("[aria-selected=true]")?.value)) return; // what a search found comes later
      [asked, typed] = [now, now.text];
      given = items[chosen] ? keyOf(items[chosen]) : null;
      if (command.value !== given) command.value = given;
    },
  };
}
