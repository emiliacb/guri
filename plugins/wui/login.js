/** The door: the name and the password, or for who was invited, the password that they choose. */
import { element } from "./element.js";
import "./sdk.js";

const SYSTEMS = { MacIntel: "a Mac", Win32: "Windows", iPhone: "an iPhone", iPad: "an iPad" }; // as people call what the browser says

function labeled(label, input) {
  return element("ui-field", "", element("ui-field-label", "", label), element("ui-input", "", Object.assign(input, { required: true })));
}

/** Asks until the gateway says yes. */
export function login(door, open) {
  const code = new URLSearchParams(location.hash.slice(1)).get("invite") ?? undefined; // of an invitation, which the server never sees there
  const name = Object.assign(element("input"), { autocomplete: "username", autocapitalize: "off", spellcheck: false });
  const password = Object.assign(element("input"), { type: "password", autocomplete: code ? "new-password" : "current-password" });
  const send = Object.assign(element("button", "button primary", code ? "Choose my password" : "Log in"), { type: "submit" });
  const sending = element("ui-button", "", send);
  const problem = Object.assign(element("p", "problem"), { role: "alert" });
  const form = element("form", "", element("h1", "", code ? "Welcome to guri" : "Log in to guri"),
    element("p", "", code ? "Somebody invited you. Write the username that they gave you and choose a password." : "Your channels and your agents, on this gateway."),
    labeled("Username", name), labeled(code ? "New password" : "Password", password), problem, sending);

  door.replaceChildren(form);
  name.focus();
  return new Promise((done) => {
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (sending.hasAttribute("disabled")) return;
      sending.setAttribute("disabled", "");
      problem.textContent = "";
      try {
        await open({ name: name.value.trim(), password: password.value, code, device: `a browser on ${SYSTEMS[navigator.platform] ?? navigator.platform.split(" ")[0]}` });
        history.replaceState(null, "", location.pathname);
        done();
      } catch (error) {
        problem.textContent = error.message;
        password.select();
      }
      sending.removeAttribute("disabled");
    };
  });
}
