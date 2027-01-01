/** What stops the person until they answer: a question before an action, and the account that an agent needs. */
import { withoutSpaces } from "/ui.js";
import { createCommand } from "./command.js";
import { capital, element } from "./element.js";
import { icon } from "./icon.js";
import { signs } from "./shortcuts.js";
import "./sdk.js";

const touch = matchMedia("(pointer: coarse)");

/** A dialog of UI SDK that is on the page only while it is open. `leave` attends Escape. */
export function openDialog(className, title, leave, ...children) {
  const content = element("ui-dialog-content", `dialog ${className}`, element("ui-dialog-title", "", title), ...children);
  const dialog = element("ui-dialog", "", element("ui-dialog-backdrop", "backdrop"), content);

  content.setAttribute("initial-focus", "none"); // each one gives the keys to its own field, which is not always the first thing that takes them
  content.setAttribute("final-focus", "none");
  dialog.setAttribute("close-on-outside-press", "false");
  dialog.addEventListener("openchange", (event) => {
    const { value, reason } = event.detail;
    if (value) return touch.matches && addEventListener("hashchange", leave); // a phone goes back also with it open. On a computer a notification changes the address, and would lose what is half written
    if (reason === "imperative") return removeEventListener("hashchange", leave);
    event.preventDefault(); // it closes when createNavigation() says that nothing is asked for
    queueMicrotask(leave); // it cannot be closed while it says this
  });
  dialog.addEventListener("openchangecomplete", ({ detail }) => { if (!detail.value) dialog.remove(); });
  document.body.append(dialog);
  return { dialog, content };
}

export const plain = (className, ...children) => Object.assign(element("button", className, ...children), { type: "button" });
export const wrapped = (tag, ...children) => element(tag, "", ...children);

/** A line that starts with a bullet is one of a list. */
const linesOf = (about) => about.split("\n").filter(Boolean).map((line) => element("p", line.startsWith("• ") ? "listed" : "", line.replace(/^• /, "")));

/** @param {{ help?: string, title: string, about?: string, folder?: string, danger?: boolean }[]} items the action, with what it asks, and the way out. The keys start in what takes nothing away */
export function questionDialog([action, cancel], answer) {
  const buttons = [plain("button", cancel.title), plain(`button ${action.danger ? "danger" : "primary"}`, capital(action.title))];
  const { dialog, content } = openDialog("question", action.help, () => answer(1), ...linesOf(action.about ?? ""), ...(action.folder ? [element("p", "folder", action.folder)] : []), element("div", "buttons", ...buttons));

  content.setAttribute("role", "alertdialog");
  buttons.forEach((button, i) => { button.onclick = () => answer(1 - i); });
  content.addEventListener("keydown", (event) => {
    if (!event.key.startsWith("Arrow")) return;
    event.preventDefault();
    buttons[document.activeElement === buttons[0] ? 1 : 0].focus();
  });
  dialog.api.open();
  buttons[action.danger ? 0 : 1].focus({ preventScroll: true }); // or a long question would start at its end
  return dialog;
}

/**
 * Asks for the account that a bot needs, or for what says by itself its `heading` and the rest, as secrets.js explains.
 * @param {object} asking what createNavigation() says of it
 * @param {{ connect: (secret: string) => Promise<string | undefined>, cancel: () => void, copy: (text: string) => Promise<void> }} on `connect` returns what went wrong
 */
function accountDialog({ heading, about, label, send: goes, problem: wrong, called, title, command, connected }, on) {
  const secret = Object.assign(element("input"), { type: "password", autocomplete: heading ? "current-password" : "off", required: true });
  const copyButton = plain("button small-button", icon("copy"), "Copy");
  const cancelButton = plain("button", "Cancel");
  const send = element("button", "button primary", goes ?? "Connect");
  const sending = wrapped("ui-button", send);
  const problem = Object.assign(element("p", "problem", wrong ?? ""), { role: "alert" });
  const asks = (text) => element("ui-field", "", element("ui-field-label", "", text), wrapped("ui-input", secret));
  const fields = heading ? [element("p", "", about), asks(label[0].toUpperCase() + label.slice(1))] : [
    element("p", "", `${called} answers you with your own account. Run this in a terminal of yours:`),
    element("div", "command", element("code", "", command), copyButton),
    asks("The token that it gives you"),
    element("p", "", "guri saves it encrypted and only uses it for you."),
  ];
  const form = element("form", "", ...fields, problem, element("div", "buttons", cancelButton, sending));
  const { dialog } = openDialog("account", heading ?? `${connected ? "Change" : "Connect"} your ${title} account`, on.cancel, form);

  send.type = "submit";
  copyButton.onclick = async () => {
    await on.copy(command);
    copyButton.replaceChildren(icon("check"), "Copied");
    setTimeout(() => { copyButton.replaceChildren(icon("copy"), "Copy"); }, 2_000);
    secret.focus();
  };
  if (!heading) secret.addEventListener("input", () => {
    const whole = withoutSpaces(secret.value);
    if (whole !== secret.value) secret.value = whole;
  });
  cancelButton.onclick = on.cancel;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (sending.hasAttribute("disabled")) return;
    sending.setAttribute("disabled", "");
    problem.textContent = await on.connect(secret.value) ?? "";
    sending.removeAttribute("disabled");
    secret.select();
  };
  dialog.api.open();
  secret.focus();
  return dialog;
}

/** A list to find something and do it, like all the keys. */
function listDialog(navigation) {
  const { heading, hint, isKeys } = navigation.small();
  const itemNode = ({ title, help }) => isKeys ? element("ui-command-item", "option", element("span", "", capital(help)), element("kbd", "", signs(title)))
    : element("ui-command-item", "option two", element("span", "", title), ...(help ? [element("small", "", help)] : []));
  const command = createCommand(navigation, { placeholder: hint, label: heading, make: (item) => item.header ? element("h2", "", item.title) : itemNode(item) });
  const { dialog } = openDialog("keys", heading, navigation.leave, command.node);
  dialog.setAttribute("close-on-outside-press", String(touch.matches)); // a phone has no Escape
  dialog.api.open();
  return Object.assign(dialog, { update: () => command.update(navigation.small()) });
}

/**
 * The dialogs that createNavigation() asks for, one at a time.
 * @param {any} navigation
 * @param {{ copy: (text: string) => Promise<void>, close: () => void }} on
 */
export function createDialogs(navigation, on) {
  let open; // the dialog, and what it is for

  return {
    update() {
      const asking = navigation.asking();
      const { items, about } = navigation.drawer();
      const question = !asking && !navigation.small()?.place && items.length > 0 && !items[0].word;
      const wanted = asking ? asking.heading ?? "account" : navigation.small()?.list && !navigation.small().over ? "list" : question ? "question" : undefined;
      if (wanted === open?.what) return open?.dialog.update?.();
      open?.dialog.api.close();
      if (open && !wanted && !navigation.small()) on.close();
      open = wanted && { what: wanted, dialog: wanted === "list" ? listDialog(navigation) : asking ? accountDialog(asking, { connect: navigation.connect, cancel: navigation.cancel, copy: on.copy }) : questionDialog([{ ...items[0], help: about }, items[1]], navigation.pick) };
      open?.dialog.update?.();
    },
  };
}
