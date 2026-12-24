import { withoutSpaces } from "/ui.js";
import { element } from "./element.js";
import { icon } from "./icon.js";
import "./sdk.js";

/**
 * The pop-up that asks for the account that a bot needs, a dialog of UI SDK. The page adds it, opens it with `api.open()` and closes it with
 * `api.close()`, and it takes itself away after that. Another plugin that does this path has to return something with the same.
 * @param {object} asking what createNavigation() says of it
 * @param {{ connect: (secret: string) => Promise<string | undefined>, cancel: () => void, copy: (text: string) => Promise<void> }} on `connect` returns what went wrong
 */
export function accountNode({ bot, title, command, connected }, on) {
  const secret = Object.assign(element("input"), { type: "password", placeholder: "Paste the token", ariaLabel: "Token", autocomplete: "off", required: true });
  const copyButton = Object.assign(element("button", "quiet", icon("copy"), "Copy"), { type: "button" });
  const cancelButton = Object.assign(element("button", "quiet", "Cancel"), { type: "button" });
  const send = element("button", "", "Connect");
  const problem = element("p", "problem");
  const form = element("form", "", element("ui-dialog-title", "", `${connected ? "Change" : "Connect"} your ${title} account`),
    element("ui-dialog-description", "", `@${bot} answers you with your own account. Run this in a terminal of yours:`),
    element("div", "command", element("code", "", command), copyButton), element("p", "", "Then paste here the token that it gives you. guri saves it encrypted and only uses it for you."), secret, problem, element("div", "buttons", cancelButton, send));
  const content = element("ui-dialog-content", "account", form);
  const dialog = element("ui-dialog", "", element("ui-dialog-backdrop", "backdrop"), content);

  content.setAttribute("initial-focus", "input");
  content.setAttribute("final-focus", "none");
  dialog.setAttribute("close-on-outside-press", "false"); // a click outside would lose the token
  problem.role = "alert";
  copyButton.onclick = async () => {
    await on.copy(command);
    copyButton.replaceChildren(icon("check"), "Copied");
    setTimeout(() => { copyButton.replaceChildren(icon("copy"), "Copy"); }, 2_000);
    secret.focus();
  };
  secret.oninput = () => {
    const whole = withoutSpaces(secret.value);
    if (whole !== secret.value) secret.value = whole;
  };
  cancelButton.onclick = on.cancel;
  dialog.addEventListener("openchange", (event) => {
    if (event.detail.reason !== "escape-key") return;
    event.preventDefault(); // the page closes it, when the message is back where it was written
    on.cancel();
  });
  dialog.addEventListener("openchangecomplete", ({ detail }) => { if (!detail.value) dialog.remove(); });
  form.onsubmit = async (event) => {
    event.preventDefault();
    send.disabled = true;
    problem.textContent = await on.connect(secret.value) ?? "";
    send.disabled = false;
    secret.select();
  };
  return dialog;
}
