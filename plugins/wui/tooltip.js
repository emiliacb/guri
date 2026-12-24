/** The hints of the buttons of the page, with one tooltip of UI SDK for all of them: it goes from one button to the next without waiting again. */
import { element } from "./element.js";
import "./sdk.js";

const TOOLTIP = "hint";

/** The button with a hint, which is also its name if it only shows an icon or a key. */
export function withHint(button, text) {
  if ([...button.textContent].length < 2) button.setAttribute("aria-label", text);
  const trigger = Object.assign(element("ui-tooltip-trigger", "", button), { payload: text });
  trigger.setAttribute("for", TOOLTIP);
  return trigger;
}

export function addTooltip() {
  const content = element("ui-tooltip-content", "tooltip");
  const tooltip = Object.assign(element("ui-tooltip", "", content), { id: TOOLTIP });

  content.setAttribute("side", "bottom");
  content.setAttribute("side-offset", "6");
  tooltip.addEventListener("payloadchange", ({ detail }) => { content.textContent = detail.value ?? ""; });
  document.body.append(tooltip);
}
