/** Where a long text is written again, in the place where it is read. */
import { plain, wrapped } from "./dialog.js";
import { element } from "./element.js";

const ROWS = 14;

/**
 * @param {object} options
 * @param {string} options.text what it has now
 * @param {string} [options.written] what was half written
 * @param {(text: string) => void} [options.write] says each change
 * @param {string} options.label
 * @param {(text: string) => Promise<string | undefined>} options.save returns what is wrong
 * @param {() => void} options.close
 * @returns {HTMLFormElement & { start: () => void }}
 */
export function textForm({ text, written = text, label, write, save, close }) {
  const area = Object.assign(element("textarea"), { value: written, ariaLabel: label });
  area.style.minHeight = `calc(${Math.min(ROWS, written.split("\n").length + 2)}lh + 20px)`; // it grows with what is written
  area.style.maxHeight = `calc(${ROWS}lh + 20px)`;
  const problem = Object.assign(element("p", "problem"), { role: "alert" });
  const cancel = plain("button small-button", "Cancel");
  const send = Object.assign(element("button", "button small-button primary", "Save"), { type: "submit" });
  const sending = wrapped("ui-button", send);
  const form = element("form", "writes", area, problem, element("div", "buttons", cancel, sending));

  cancel.onclick = close;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (sending.hasAttribute("disabled")) return;
    sending.setAttribute("disabled", "");
    problem.textContent = area.value === text ? "" : await save(area.value) ?? "";
    sending.removeAttribute("disabled");
    if (problem.textContent) area.focus();
    else close();
  };
  area.addEventListener("input", () => write?.(area.value));
  area.addEventListener("keydown", (event) => {
    const { key, metaKey, ctrlKey, isComposing } = event;
    if (isComposing || !(key === "Escape" || (key === "Enter" && (metaKey || ctrlKey)))) return;
    event.preventDefault();
    event.stopPropagation();
    if (key === "Escape") close();
    else form.requestSubmit();
  });
  /** Gives it the keys, at the end of the text. */
  return Object.assign(form, { start() {
    area.focus();
    area.setSelectionRange(written.length, written.length);
  } });
}
