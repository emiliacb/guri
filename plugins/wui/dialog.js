/** What stops the person until they answer: a question before an action, and the account that an agent needs or the password that changes. */
import { withoutSpaces } from "/ui.js";
import { element } from "./element.js";
import { icon } from "./icon.js";
import "./sdk.js";

/** A dialog of UI SDK that is on the page only while it is open. `leave` attends Escape. */
export function openDialog(className, title, leave, ...children) {
  const content = element("ui-dialog-content", `dialog ${className}`, element("ui-dialog-title", "", title), ...children);
  const dialog = element("ui-dialog", "", element("ui-dialog-backdrop", "backdrop"), content);

  content.setAttribute("final-focus", "none");
  dialog.setAttribute("close-on-outside-press", "false");
  dialog.addEventListener("openchange", (event) => {
    if (event.detail.value || event.detail.reason === "imperative") return;
    event.preventDefault(); // it closes when createNavigation() says that nothing is asked for
    queueMicrotask(leave); // it cannot be closed while it says this
  });
  dialog.addEventListener("openchangecomplete", ({ detail }) => { if (!detail.value) dialog.remove(); });
  document.body.append(dialog);
  return { dialog, content };
}

export const plain = (className, ...children) => Object.assign(element("button", className, ...children), { type: "button" });
export const wrapped = (tag, ...children) => element(tag, "", ...children);

/** @param {{ help?: string, title: string, about?: string, danger?: boolean }[]} items the action, with what it asks, and the way out. The keys start in what takes nothing away */
export function questionDialog([action, cancel], answer) {
  const buttons = [plain("button", cancel.title), plain(`button ${action.danger ? "danger" : "primary"}`, action.title)];
  const { dialog, content } = openDialog("question", action.help, () => answer(1), ...(action.about ? [element("p", "", action.about)] : []), element("div", "buttons", ...buttons));

  content.setAttribute("role", "alertdialog");
  buttons.forEach((button, i) => { button.onclick = () => answer(1 - i); });
  content.addEventListener("keydown", (event) => {
    if (!event.key.startsWith("Arrow")) return;
    event.preventDefault();
    buttons[document.activeElement === buttons[0] ? 1 : 0].focus();
  });
  dialog.api.open();
  buttons[action.danger ? 0 : 1].focus();
  return dialog;
}

const PASSWORDS = [["Your password", "current-password"], ["The new one", "new-password"], ["The new one again", "new-password"]];

function secretField(label, autocomplete) {
  const input = Object.assign(element("input"), { type: "password", autocomplete, required: true });
  return { input, node: element("ui-field", "", element("ui-field-label", "", label), wrapped("ui-input", input)) };
}

/**
 * Asks for the account that a bot needs, or for a new password.
 * @param {object} asking what createNavigation() says of it
 * @param {{ connect: (secret: string | string[]) => Promise<string | undefined>, cancel: () => void, copy: (text: string) => Promise<void> }} on `connect` returns what went wrong
 */
export function accountDialog({ bot, title, command, connected, given }, on) {
  const secrets = given ? PASSWORDS.map(([label, autocomplete]) => secretField(label, autocomplete)) : [secretField("The token that it gives you", "off")];
  const [{ input: secret }] = secrets;
  const copyButton = plain("button small-button", icon("copy"), "Copy");
  const cancelButton = plain("button", "Cancel");
  const send = element("button", "button primary", given ? "Change" : "Connect");
  const sending = wrapped("ui-button", send);
  const problem = Object.assign(element("p", "problem"), { role: "alert" });
  const about = given ? [element("p", "", "Your other sessions are closed.")] : [
    element("p", "", `${bot} answers you with your own account. Run this in a terminal of yours:`),
    element("div", "command", element("code", "", command), copyButton),
  ];
  const later = given ? [] : [element("p", "", "guri saves it encrypted and only uses it for you.")];
  const form = element("form", "", ...about, ...secrets.map(({ node }) => node), ...later, problem, element("div", "buttons", cancelButton, sending));
  const { dialog } = openDialog("account", given ? "Change your password" : `${connected ? "Change" : "Connect"} your ${title} account`, on.cancel, form);

  send.type = "submit";
  copyButton.onclick = async () => {
    await on.copy(command);
    copyButton.replaceChildren(icon("check"), "Copied");
    setTimeout(() => { copyButton.replaceChildren(icon("copy"), "Copy"); }, 2_000);
    secret.focus();
  };
  if (!given) secret.addEventListener("input", () => {
    const whole = withoutSpaces(secret.value);
    if (whole !== secret.value) secret.value = whole;
  });
  cancelButton.onclick = on.cancel;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (sending.hasAttribute("disabled")) return;
    sending.setAttribute("disabled", "");
    problem.textContent = await on.connect(given ? secrets.map(({ input }) => input.value) : secret.value) ?? "";
    sending.removeAttribute("disabled");
    secret.select();
  };
  dialog.api.open();
  secret.focus();
  return dialog;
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
      const { items } = navigation.drawer();
      const question = !asking && !navigation.small()?.place && items.length > 0 && !items[0].word;
      const wanted = asking ? "account" : question ? "question" : undefined;
      if (wanted === open?.what) return;
      open?.dialog.api.close();
      if (open && !wanted) on.close();
      open = wanted && { what: wanted, dialog: asking ? accountDialog(asking, { connect: navigation.connect, cancel: navigation.cancel, copy: on.copy }) : questionDialog(items, navigation.pick) };
    },
  };
}
