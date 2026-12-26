/** Where a long text is written again, in the place where it is read. */
import { plain, wrapped } from "./dialog.js";
import { element } from "./element.js";

/**
 * @param {object} options
 * @param {string} options.text what it has now
 * @param {string} [options.written] what was half written
 * @param {(text: string) => void} [options.write] says each change
 * @param {string} options.label
 * @param {(text: string) => Promise<string | undefined>} options.save returns what is wrong
 * @param {() => void} options.close
 * @param {(text: string, at: number) => { items: { word: string, title: string }[], typed?: string }} [options.fits] what completes the text where the cursor is
 * @returns {HTMLFormElement & { start: () => void }}
 */
export function textForm({ text, written = text, label, write, save, close, fits = () => ({ items: [] }) }) {
  const area = Object.assign(element("textarea"), { value: written, ariaLabel: label });
  area.style.setProperty("--rows", written.split("\n").length + 2);
  const problem = Object.assign(element("p", "problem"), { role: "alert" });
  const list = Object.assign(element("div", "fits"), { role: "listbox", ariaLabel: "Pages that fit" });
  let chosen = 0;
  const cancel = plain("button small-button", "Cancel");
  const send = Object.assign(element("button", "button small-button primary", "Save"), { type: "submit" });
  const sending = wrapped("ui-button", send);
  const form = element("form", "writes", area, problem, element("div", "buttons", list, cancel, sending));

  const found = () => fits(area.value, area.selectionStart);

  function showFits({ items } = found()) {
    if (chosen >= items.length) chosen = 0;
    list.replaceChildren(...items.map(({ title }, i) => Object.assign(plain("button small-button", title), { role: "option", ariaSelected: String(i === chosen), onclick: () => complete(i) })));
    list.children[chosen]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  function complete(i) {
    const { items, typed } = found();
    area.focus();
    area.setSelectionRange(area.selectionStart - typed.length, area.selectionStart);
    document.execCommand("insertText", false, items[i].word); // the only way that undo knows about
  }

  /** @returns {boolean} whether the key was for what fits */
  function choose(key) {
    const { length } = list.children;
    if (!length) return false;
    if (key === "Enter" || key === "Tab") complete(chosen);
    else if (key === "Escape") showFits({ items: [] });
    else if (key === "ArrowUp" || key === "ArrowDown") {
      chosen = (chosen + (key === "ArrowUp" ? length - 1 : 1)) % length;
      showFits();
    } else return false;
    return true;
  }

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
  area.addEventListener("input", () => {
    write?.(area.value);
    chosen = 0;
    showFits();
  });
  area.addEventListener("selectionchange", () => showFits());
  area.addEventListener("keydown", (event) => {
    const { key, metaKey, ctrlKey, shiftKey, isComposing } = event;
    const isFit = !isComposing && !metaKey && !ctrlKey && !shiftKey && choose(key);
    if (isComposing || !(isFit || key === "Escape" || (key === "Enter" && (metaKey || ctrlKey)))) return;
    event.preventDefault();
    event.stopPropagation();
    if (isFit) return;
    if (key === "Escape") close();
    else form.requestSubmit();
  });
  /** Gives it the keys, at the end of the text. */
  return Object.assign(form, { start() {
    area.focus();
    area.setSelectionRange(written.length, written.length);
  } });
}
