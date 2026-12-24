/** The small field that takes the place of a name, to write another one there. It never touches the one of the messages. */
import { element } from "./element.js";

const KEYS = { Enter: "enter", Escape: "escape", ArrowUp: "up", ArrowDown: "down", Tab: "tab" };

/**
 * @param {{ start: string, hint: string }} asked what createNavigation() says of it
 * @param {any} on what to do with it: small, finish and leave
 */
export function smallField(asked, on) {
  const input = Object.assign(element("input", "small"), { asked, value: asked.start, placeholder: asked.hint, autocomplete: "off", spellcheck: false });
  input.setAttribute("aria-label", asked.hint);
  input.addEventListener("keydown", (event) => {
    const key = KEYS[event.key];
    if (event.isComposing || !key) return;
    event.preventDefault();
    if (key === "enter") on.finish(input.value);
    else if (key === "escape") on.leave();
  });
  // When the whole window loses the keys the field is still the active one, and it waits.
  input.addEventListener("blur", () => { if (document.activeElement !== input && on.small() === asked) on.leave(); });
  return input;
}
