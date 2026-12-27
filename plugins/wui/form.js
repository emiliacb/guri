/** The dialogs of the settings: what an option asks for before its change, and what a change answers. */
import { isLink, saidApart, withoutSpaces } from "/ui.js";
import { openDialog, plain, questionDialog, wrapped } from "./dialog.js";
import { element, say } from "./element.js";
import { icon } from "./icon.js";

/** A button that copies a text, and says so for a moment. */
function copyButton(text, copy) {
  const node = plain("button small-button copy", icon("copy"), "Copy");
  node.onclick = async () => {
    if (!await copy(text)) return;
    node.replaceChildren(icon("check"), "Copied");
    setTimeout(() => node.replaceChildren(icon("copy"), "Copy"), 2_000);
  };
  return node;
}

/** A link opens in another tab. */
export const linkNode = (href) => Object.assign(element("a", "", href), { href, target: "_blank", rel: "noreferrer" });

const toCopy = (text, copy) => element("div", "command", element("code", "", isLink(text) ? linkNode(text) : text), copyButton(text, copy));

/** Asks before a change. @returns {Promise<boolean>} */
export const sureDialog = ({ title, confirm, folder, label, danger }) => new Promise((done) => {
  const dialog = questionDialog([{ title: label, help: title, about: confirm, folder, danger }, { title: "Cancel" }], (no) => {
    dialog.api.close();
    done(!no);
  });
});

/** What a change answers. A code or a link is not said again, so it stays here until the person closes it. */
export const answerDialog = (title, text, shown, copy) => new Promise((done) => {
  const close = plain("button primary", "Done");
  const leave = () => {
    dialog.api.close();
    done();
  };
  const { dialog } = openDialog("answer", title, leave, element("p", "said-whole", saidApart(text, shown)), toCopy(shown, copy), element("div", "buttons", close));
  close.onclick = leave;
  dialog.api.open();
  close.focus();
});

/** A field, as Field in src/settings.js says it. */
function fieldNode({ name, title, help, type, value, choices, optional, same, kind, time }) {
  const [long, timed] = [kind === "long", time !== undefined]; // a time is chosen in the picker, so it needs no help
  const input = type === "choice" ? element("select", "", ...choices.map((one) => element("option", "", one.title)))
    : long ? Object.assign(element("textarea"), { rows: 4, spellcheck: false, value: value ?? "" })
      : Object.assign(element("input"), { type: timed ? "datetime-local" : type === "secret" ? "password" : "text", autocomplete: type === "secret" ? "new-password" : "off", spellcheck: false, value: type === "secret" ? "" : timed ? value.replace(" ", "T") : value ?? "" });
  if (type === "choice") input.selectedIndex = Math.max(0, choices.findIndex((one) => one.value === value));
  input.required = !optional;
  if (long) {
    input.style.setProperty("--rows", "4");
    input.onkeydown = (event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) input.form.requestSubmit(); };
  }
  const box = type === "choice" ? element("span", "select", input, icon("chevron-down", { size: 13 })) : long ? element("span", "writes", input) : wrapped("ui-input", input);
  const said = () => choices?.[input.selectedIndex]?.help ?? (timed ? "" : help ?? "");
  const small = element("small", "", said());
  const node = element("ui-field", "", element("ui-field-label", "", title), box, ...(said() ? [small] : []));
  input.addEventListener("change", () => say(small, said()));
  const read = () => type === "choice" ? choices[input.selectedIndex].value : timed ? input.value.replace("T", " ") : input.value;
  return { name, same, input, node, read };
}

/**
 * Asks for the fields of an option, and stays open with what was written until `save` has nothing to say against it.
 * @param {{ title: string, help?: string, confirm?: string, command?: string, label: string, danger?: boolean, fields: any[] }} asked
 * @param {{ save: (given: Record<string, any>) => Promise<string | undefined>, copy: (text: string) => Promise<boolean> }} on
 * @returns {Promise<void>} when it is closed
 */
export const formDialog = ({ title, help, confirm, command, label, danger, fields }, { save, copy }) => new Promise((done) => {
  const all = fields.flatMap((field) => field.again ? [field, { ...field, title: `${field.title}, again`, help: "", same: true }] : [field]).map(fieldNode);
  const cancel = plain("button", "Cancel");
  const send = Object.assign(element("button", `button ${danger ? "danger" : "primary"}`, label), { type: "submit" });
  const sending = wrapped("ui-button", send);
  const problem = Object.assign(element("p", "problem"), { role: "alert" });
  const form = element("form", "", ...(help ? [element("p", "", help)] : []),
    ...(command ? [element("p", "", "Run this in a terminal of yours, and paste here what it gives you:"), toCopy(command, copy)] : []),
    ...all.map(({ node }) => node), ...(confirm ? [element("p", "", confirm)] : []), problem, element("div", "buttons", cancel, sending));
  const leave = () => {
    dialog.api.close();
    done();
  };
  const { dialog } = openDialog("form", title, leave, form);

  cancel.onclick = leave;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (sending.hasAttribute("disabled")) return;
    const values = all.map(({ read }) => read());
    const wrong = all.find((one, i) => one.same && values[i] !== values[i - 1]);
    const given = Object.fromEntries(all.filter(({ same }) => !same).map(({ name, read }) => [name, command ? withoutSpaces(read()) : read()]).filter(([, value]) => value !== ""));
    sending.setAttribute("disabled", "");
    problem.textContent = wrong ? "They are not the same" : await save(given) ?? "";
    sending.removeAttribute("disabled");
    if (!problem.textContent) return leave();
    if (all.some(({ read }, i) => read() !== values[i])) return; // somebody writes in it, and would lose it
    (wrong ?? all[0]).input.focus();
    (wrong ?? all[0]).input.select?.();
  };
  dialog.api.open();
  all[0].input.focus();
});
