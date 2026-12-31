/** What copies in the page, also the button of each code. */
import { element } from "./element.js";
import { icon } from "./icon.js";

export async function copy(text) {
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  // Over http from another computer there is no clipboard, and only a selected text can be copied.
  const had = document.activeElement;
  const selection = getSelection();
  const ranges = Array.from({ length: selection.rangeCount }, (_, i) => selection.getRangeAt(i));
  const holder = Object.assign(element("textarea", "unseen-text"), { value: text, readOnly: true });
  (had && had !== document.body ? had.parentElement : document.body).append(holder); // inside of the dialog that has the keys, or they cannot leave it
  holder.focus({ preventScroll: true });
  holder.setSelectionRange(0, text.length);
  const done = document.execCommand("copy");
  holder.remove();
  had?.focus({ preventScroll: true });
  selection.removeAllRanges();
  for (const range of ranges) selection.addRange(range);
  if (!done) throw new Error("the browser did not let it");
}

/** @param {(text: string) => Promise<boolean>} copied copies it, and says whether it could */
export function followCodes(copied) {
  const said = Object.assign(element("div", "unseen-text"), { role: "status" });
  document.body.append(said);
  addEventListener("click", async (event) => {
    const node = event.composedPath()[0].closest?.(".copy-code"); // also in the shadow of what a field shows of another page
    if (!node || !await copied(node.code)) return;
    node.replaceChildren(icon("check"));
    said.textContent = "Copied";
    clearTimeout(node.timer);
    node.timer = setTimeout(() => {
      node.replaceChildren(icon("copy"));
      said.textContent = "";
    }, 2_000);
  });
}
