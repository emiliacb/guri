/** What asks for a secret: the login, and the account that a bot needs or the password that changes. */
import { withoutSpaces } from "/ui.js";
import { element } from "./element.js";
import { icon } from "./icon.js";

/** Asks until the gateway says yes. */
export function login(door, open) {
  const code = new URLSearchParams(location.hash.slice(1)).get("invite") ?? undefined; // of an invitation, which the server never sees there
  const name = Object.assign(element("input"), { placeholder: "Username", autocomplete: "username", autocapitalize: "off", required: true });
  const password = Object.assign(element("input"), { placeholder: code ? "Choose a password" : "Password", type: "password", autocomplete: code ? "new-password" : "current-password", required: true });
  const button = element("button", "", code ? "Choose my password" : "Log in");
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
        await open({ name: name.value.trim(), password: password.value, code, device: `a browser on ${navigator.platform}` });
        history.replaceState(null, "", location.pathname);
        done();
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
export function accountNode({ bot, title, command, connected, given }, on) {
  const secrets = (given ? [["The one that you have", "current-password"], ["The new one", "new-password"], ["The new one again", "new-password"]] : [["Paste the token", "off"]])
    .map(([placeholder, autocomplete]) => Object.assign(element("input"), { type: "password", placeholder, autocomplete, required: true }));
  const [secret] = secrets;
  const copyButton = Object.assign(element("button", "quiet", icon("copy"), "Copy"), { type: "button" });
  const cancelButton = Object.assign(element("button", "quiet", "Cancel"), { type: "button" });
  const send = element("button", "", given ? "Change" : "Connect");
  const problem = element("p", "problem");
  const heading = element("h2", "", given ? "Change your password" : `${connected ? "Change" : "Connect"} your ${title} account`);
  const about = given ? [element("p", "", "Your other sessions are closed.")] : [element("p", "", `@${bot} answers you with your own account. Run this in a terminal of yours:`),
    element("div", "command", element("code", "", command), copyButton), element("p", "", "Then paste here the token that it gives you. guri saves it encrypted and only uses it for you.")];
  const form = element("form", "", heading, ...about, ...secrets, problem, element("div", "buttons", cancelButton, send));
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
  if (!given) secret.oninput = () => {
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
    problem.textContent = await on.connect(given ? secrets.map(({ value }) => value) : secret.value) ?? "";
    send.disabled = false;
    secret.select();
  };
  return dialog;
}
