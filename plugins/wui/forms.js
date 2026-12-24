/** What asks for a secret: the login, and the account that a bot needs. */
import { withoutSpaces } from "/ui.js";
import { element } from "./element.js";
import { icon } from "./icon.js";

/** Asks until the gateway says yes. */
export function login(door, open) {
  const name = Object.assign(element("input"), { placeholder: "Username", autocomplete: "username", autocapitalize: "off", required: true });
  const password = Object.assign(element("input"), { placeholder: "Password", type: "password", autocomplete: "current-password", required: true });
  const button = element("button", "", "Log in");
  const problem = element("p");
  const form = element("form", "", element("h1", "", "guri"), name, password, button, problem);

  problem.role = "alert";
  door.replaceChildren(form);
  name.focus();
  return new Promise((done) => {
    form.onsubmit = async (event) => {
      event.preventDefault();
      button.disabled = true;
      problem.textContent = "";
      try {
        done(await open({ name: name.value.trim(), password: password.value, device: `a browser on ${navigator.platform}` }));
      } catch (error) {
        problem.textContent = error.message;
        password.select();
      }
      button.disabled = false;
    };
  });
}

/**
 * The pop-up that asks for the account that a bot needs.
 * @param {object} asking what createNavigation() says of it
 * @param {{ connect: (secret: string) => Promise<string | undefined>, cancel: () => void, copy: (text: string) => Promise<void> }} on `connect` returns what went wrong
 */
export function accountNode({ bot, title, command, connected }, on) {
  const secret = Object.assign(element("input"), { type: "password", placeholder: "Paste the token", autocomplete: "off", required: true });
  const copyButton = Object.assign(element("button", "quiet", icon("copy"), "Copy"), { type: "button" });
  const cancelButton = Object.assign(element("button", "quiet", "Cancel"), { type: "button" });
  const send = element("button", "", "Connect");
  const problem = element("p", "problem");
  const heading = element("h2", "", `${connected ? "Change" : "Connect"} your ${title} account`);
  const form = element("form", "", heading, element("p", "", `@${bot} answers you with your own account. Run this in a terminal of yours:`),
    element("div", "command", element("code", "", command), copyButton), element("p", "", "Then paste here the token that it gives you. guri saves it encrypted and only uses it for you."), secret, problem, element("div", "buttons", cancelButton, send));
  const dialog = element("dialog", "account", form);

  heading.id = "account-title";
  dialog.setAttribute("aria-labelledby", heading.id);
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
  dialog.oncancel = (event) => {
    event.preventDefault();
    on.cancel();
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    send.disabled = true;
    problem.textContent = await on.connect(secret.value) ?? "";
    send.disabled = false;
    secret.select();
  };
  return dialog;
}
