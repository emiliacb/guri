/** The door: the name and the password, another way to log in, or for who was invited, the password that they choose. */
import { element } from "./element.js";
import { askWays } from "./ways.js";
import "./sdk.js";

const SYSTEMS = { MacIntel: "a Mac", Win32: "Windows", iPhone: "an iPhone", iPad: "an iPad" }; // as people call what the browser says

function labeled(label, input) {
  return element("ui-field", "", element("ui-field-label", "", label), element("ui-input", "", Object.assign(input, { required: true })));
}

/**
 * Asks until the gateway says yes.
 * @param {HTMLElement} door
 * @param {any} app
 * @param {{ path: string, finish: () => Promise<any> }} [back] a login with another service that the page comes back from
 */
export async function login(door, app, back) {
  const code = new URLSearchParams(location.hash.slice(1)).get("invite") ?? undefined; // of an invitation, which the server never sees there
  const device = `a browser on ${SYSTEMS[navigator.platform] ?? navigator.platform.split(" ")[0]}`;
  const ways = code ? [] : await askWays(app.call);
  const name = Object.assign(element("input"), { autocomplete: "username", autocapitalize: "off", spellcheck: false });
  const password = Object.assign(element("input"), { type: "password", autocomplete: code ? "new-password" : "current-password" });
  const send = Object.assign(element("button", "button primary", code ? "Choose my password" : "Log in"), { type: "submit" });
  const others = ways.map((way) => Object.assign(element("button", "button", back?.path === way.path ? `Checking your account of ${way.title}…` : `Log in with ${way.title}`), { type: "button", way }));
  const buttons = [send, ...others].map((button) => element("ui-button", "", button));
  const problem = Object.assign(element("p", "problem"), { role: "alert" });
  const form = element("form", "", element("h1", "", code ? "Welcome to guri" : "Log in to guri"),
    element("p", "", code ? "Somebody invited you. Write the username that they gave you and choose a password." : "Your channels and your agents, on this gateway."),
    labeled("Username", name), labeled(code ? "New password" : "Password", password), problem, ...buttons,
    ...(ways.length ? [element("p", "hint", `The first time, log in with your password. Then link your account in Accounts of the settings.`)] : []));

  door.replaceChildren(form);
  name.focus();
  return new Promise((done) => {
    async function attempt(work) {
      if (buttons.some((one) => one.hasAttribute("disabled"))) return;
      for (const one of buttons) one.setAttribute("disabled", "");
      problem.textContent = "";
      try { done(await work()); } catch (error) {
        problem.textContent = error.message;
        password.select();
      }
      for (const one of buttons) one.removeAttribute("disabled");
      for (const one of others) one.textContent = `Log in with ${one.way.title}`;
    }
    form.onsubmit = (event) => {
      event.preventDefault();
      attempt(async () => {
        await app.login({ name: name.value.trim(), password: password.value, code, device });
        history.replaceState(null, "", location.pathname);
      });
    };
    for (const one of others) one.onclick = () => attempt(() => app.goOut(one.way.path, { device }));
    if (back) attempt(async () => app.login({ token: (await back.finish()).token }));
  });
}
