/** The small field that takes the place of a name, to write another one there. It never touches the one of the messages. */
import { element } from "./element.js";

/**
 * @param {{ start: string, hint: string }} asked what createNavigation() says of it
 * @param {any} on what to do with it: small, type, finish and leave, and `blur` when a click outside does not leave it
 */
export function smallField(asked, on) {
  const input = Object.assign(element("input", "small"), { asked, value: asked.start, placeholder: asked.hint, autocomplete: "off", autocapitalize: "none", spellcheck: false });
  input.setAttribute("autocorrect", "off");
  input.setAttribute("aria-label", asked.hint);
  input.addEventListener("keydown", (event) => {
    const { key, isComposing } = event;
    if (isComposing || !["Enter", "Escape", "ArrowUp", "ArrowDown", "Tab"].includes(key)) return;
    event.preventDefault();
    if (key === "Enter") on.finish(input.value);
    else if (key === "Escape") on.leave();
    else if (key !== "Tab") on.type(input.value, key === "ArrowUp" ? -1 : 1);
  });
  input.addEventListener("input", () => on.type(input.value));
  // When the whole window loses the keys the field is still the active one, and it waits.
  input.addEventListener("blur", () => { if (document.activeElement !== input && on.small() === asked) (on.blur ?? on.leave)(input.value); });
  return input;
}

/**
 * A name that only this page asks for. What asks for it has `save`, which says whether it was done.
 * @param {() => void} redraw
 */
export function createNaming(redraw) {
  let asked;
  const naming = {
    small: () => asked,
    type() {},
    ask(what) {
      asked = what;
      redraw();
    },
    leave: () => naming.ask(undefined),
    async finish(name) {
      const mine = asked;
      if (!name.trim() || mine.sent) return;
      mine.sent = true;
      const done = name.trim() === mine.start || await mine.save(name.trim());
      mine.sent = false;
      if (done && asked === mine) asked = undefined;
      redraw();
    },
  };
  return naming;
}

/** Gives it the keys, with its text selected unless there is more to write after it. */
export function attend(input) {
  input.focus({ preventScroll: true });
  input.setSelectionRange(input.value.endsWith("/") ? input.value.length : 0, input.value.length);
}
