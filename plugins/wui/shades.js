/** The chooser of a color: one surface with all of them, and the one that is chosen, on the little animal of its person if it is of one. */
import { HUES, VEIL, placeOf, shadeAt, snapped, stepIn } from "/ui.js";
import { paintAnimal } from "./avatar.js";
import { button, element } from "./element.js";
import "./sdk.js";

export function createShades() {
  const handle = element("i");
  const surface = Object.assign(element("div", "shades", handle), { role: "slider", tabIndex: 0, ariaLabel: "Color. The arrows change it" });
  const animal = Object.assign(element("span", "avatar big"), { ariaHidden: "true" });
  const save = button("save", "button small-button primary", "Save");
  const content = element("ui-popover-content", "popup shader", surface, element("div", "buttons", animal, save));
  const popover = element("ui-popover", "", content);
  let place, who, sees, chosen, done;

  for (const [name, value] of Object.entries({ align: "end", side: "bottom", "initial-focus": ".shades", "final-focus": "none", "aria-label": "Choose a color" })) content.setAttribute(name, value);
  surface.style.background = `linear-gradient(rgb(255 255 255 / ${VEIL}), rgb(255 255 255 / 0) 50%, rgb(0 0 0 / 0) 50%, rgb(0 0 0 / ${VEIL})), linear-gradient(90deg, ${HUES.join(", ")})`;
  document.body.append(popover);

  function show(next) {
    place = next;
    const color = shadeAt(place);
    surface.style.setProperty("--across", place[0]);
    surface.style.setProperty("--down", place[1]);
    handle.style.background = color;
    surface.ariaValueText = color;
    if (who) paintAnimal(animal, who, color);
    sees?.(color);
  }

  function follow({ clientX, clientY }) {
    const { left, top, width, height } = surface.getBoundingClientRect();
    show(snapped([(clientX - left) / width, (clientY - top) / height]));
  }

  function end() {
    chosen = shadeAt(place);
    popover.api.close();
  }

  surface.addEventListener("pointerdown", (event) => {
    surface.setPointerCapture(event.pointerId);
    follow(event);
  });
  surface.addEventListener("pointermove", (event) => { if (surface.hasPointerCapture(event.pointerId)) follow(event); });
  surface.addEventListener("keydown", (event) => {
    if (event.key === "Enter") end();
    else if (event.key.startsWith("Arrow")) show(stepIn(place, event.key.slice(5).toLowerCase()));
    else return;
    event.preventDefault();
  });
  save.addEventListener("click", end);
  addEventListener("hashchange", () => popover.api.close());
  popover.addEventListener("openchange", ({ detail }) => { if (!detail.value) done(chosen); });

  /** @param {{ who?: string, color: string, from: HTMLElement, sees?: (color: string) => void }} given `sees` gets each color that the person goes through @returns {Promise<string | undefined>} nothing if the person left it as it was */
  return ({ who: whose, color, from, sees: seen }) => new Promise((resolve) => {
    [who, sees, chosen, done] = [whose, undefined, undefined, resolve];
    animal.hidden = !whose;
    show(placeOf(color));
    sees = seen; // the first place is only the closest one to what there is
    popover.api.open({ anchor: from });
  });
}
