/** The message that is answered: over the field until what quotes it is sent, and then over its text. */
import { answeredIn, quotedText } from "/ui.js";
import { button, element, hide } from "./element.js";
import { icon } from "./icon.js";
import { isNew } from "./keep.js";

/** What a message quotes, or nothing. A click goes to it, if it is there. */
export function drawQuoted(node, quote) {
  hide(node, !quote);
  if (!quote || !isNew(node, "quote", quote)) return;
  node.disabled = !quote.channel;
  node.replaceChildren(element("span", "", ...(quote.author ? [element("b", "", answeredIn(quote)), " "] : []), quotedText(quote))); // the span cuts the lines, so what a finger presses can be larger than the button
}

/**
 * @param {HTMLElement} node
 * @param {any} navigation
 * @param {() => void} redraw
 */
export function createQuotingBar(node, navigation, redraw) {
  const close = button("close", "icon-button", icon("x", { size: 14 }));
  const quoted = element("span", "quoted");

  close.ariaLabel = "Do not quote it";
  close.addEventListener("click", () => {
    navigation.quoting.leave();
    redraw();
  });
  node.append(quoted, close);
  return {
    update() {
      const quote = navigation.editing.now() ? undefined : navigation.quoting.now();
      node.hidden = !quote;
      if (quote) drawQuoted(quoted, quote);
    },
  };
}
