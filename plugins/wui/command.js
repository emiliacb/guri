/** A field with what fits below, for what createNavigation() asks for: the place to go to, and the keys. */
import { operatorText } from "/ui.js";
import { button, element } from "./element.js";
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
  const pieces = element("span", "pieces"); // the operators of a search that are complete
  const command = element("ui-command", "", element("div", "seek", icon("search", { size: 15 }), pieces, element("ui-command-input", "", input)), ...between, list);
  let asked; // what the list is for
  let typed;
  let given; // the one that was chosen here, and not by who uses it
  let turned; // how many times the field was written from here

  command.setAttribute("filter", "false");
  command.setAttribute("auto-highlight", "false");
  command.addEventListener("querychange", ({ detail }) => navigation.type(detail.value));
  command.addEventListener("action", ({ detail }) => navigation.pick(navigation.drawer().items.findIndex((item) => keyOf(item) === detail.value)));
  pieces.addEventListener("mousedown", (event) => event.preventDefault()); // the field keeps the keys
  pieces.addEventListener("click", ({ target }) => {
    const pressed = target.closest("button");
    if (pressed) navigation.drop(pressed.at);
    input.focus({ preventScroll: true });
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Backspace" && !input.value && asked?.pieces.length) {
      event.preventDefault();
      return navigation.drop();
    }
    if (event.key === "Tab" && !event.shiftKey && navigation.complete()) return event.preventDefault(); // otherwise it goes on as always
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
    clear() {
      asked = undefined;
      pieces.replaceChildren();
      command.query = "";
    },
    /** @param {{ start: string, text: string }} now what is asked for @param {boolean} [takes] whether its field takes the keys, which opens the keyboard of a phone */
    update(now, takes = true) {
      const { items, chosen } = navigation.drawer();
      keep(list, items, { key: keyOf, update, make: (item) => Object.assign(make(item), { value: keyOf(item) }) });
      list.classList.toggle("with-operators", items.some(({ writes }) => writes));
      const isWritten = now !== asked || turned !== now.turn;
      if (isWritten) {
        pieces.replaceChildren(...(now.pieces ?? []).map((piece, at) => Object.assign(button("drop", "piece", element("span", "", operatorText(piece)), icon("x", { size: 12 })), { at, ariaLabel: `Remove ${operatorText(piece)}` })));
        command.query = now.start;
        if (takes) input.focus({ preventScroll: true });
        input.setSelectionRange(now.turn || /[@#/]$/.test(now.start) ? now.start.length : 0, now.start.length);
        turned = now.turn;
      } else if (typed === now.text && ![undefined, given].includes(list.querySelector("[aria-selected=true]")?.value)) return; // what a search found comes later
      [asked, typed] = [now, now.text];
      given = items[chosen] ? keyOf(items[chosen]) : null;
      if (command.value !== given) command.value = given;
    },
  };
}
