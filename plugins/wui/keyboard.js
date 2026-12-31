/** The keyboard of a phone, which leaves less page. */
const KEYBOARD = 100; // pixels that no keyboard is under: iOS 26 can leave some covered after it closes
const LOW = 280; // a phone on its side with its keyboard has less than this
const touch = matchMedia("(pointer: coarse)");

/** Safari puts the keyboard over the page and moves its top out of the screen, instead of making it shorter. */
export function followKeyboard() {
  const root = document.documentElement;
  const { style } = root;
  let shown; // the field with the keys and the height, or a finger could not scroll away from it
  const fit = () => {
    const { height, scale } = visualViewport;
    const isBigger = scale > 1.01;
    root.toggleAttribute("data-bigger", isBigger);
    if (isBigger) return;
    const covers = touch.matches && innerHeight - height > KEYBOARD;
    const isLow = touch.matches && height < LOW;
    root.toggleAttribute("data-low", isLow);
    style.setProperty("--height", covers ? `${height}px` : "");
    style.setProperty("--low", covers ? "0px" : "");
    if (covers) scrollTo(0, 0);
    const { activeElement: field } = document;
    if ((covers || isLow) && field.matches("input, textarea:not(#field)") && (shown?.field !== field || shown.height !== height)) field.scrollIntoView({ block: "center" });
    shown = { field, height };
  };
  for (const event of ["resize", "scroll"]) visualViewport.addEventListener(event, fit);
}
