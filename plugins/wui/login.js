/** The door: the name and the password, another way to log in, or for who was invited, the password that they choose. */
import { problemAt } from "/ui.js";
import { element } from "./element.js";
import { askWays } from "./ways.js";
import "./sdk.js";

const SYSTEMS = { MacIntel: "a Mac", Win32: "Windows", iPhone: "an iPhone", iPad: "an iPad" }; // as people call what the browser says

function labeled(label, input) {
  return element("ui-field", "", element("ui-field-label", "", label), element("ui-input", "", Object.assign(input, { required: true })));
}

const AGAIN_MS = 3_000; // as worker.js

/** Says that the gateway does not answer, until it is time to try again or the person asks for it. */
function away(door, text) {
  if (!door.querySelector(".retry")) {
    const retry = Object.assign(element("button", "button primary retry", "Retry"), { type: "button" });
    door.replaceChildren(element("div", "", element("h1"), element("p", "", "It opens by itself when it is back."), element("ui-button", "", retry)));
    retry.focus();
  }
  door.querySelector("h1").textContent = text;
  return new Promise((done) => {
    door.querySelector(".retry").onclick = done;
    setTimeout(done, AGAIN_MS);
  });
}

/** Gets in with the session that this tab kept, which only a 401 ends: a proxy can answer another thing while its gateway starts. @param {() => string} nameOf the gateway @returns {Promise<boolean>} whether it goes on */
export async function enter(door, app, token, nameOf) {
  for (;;) {
    try {
      await app.login({ token });
      return true;
    } catch (error) {
      if (error.status === 401) return false;
      await away(door, problemAt(nameOf(), Object.assign(error, { away: true })));
    }
  }
}

/**
 * Asks until the gateway says yes.
 * @param {HTMLElement} door
 * @param {any} app
 * @param {{ back?: { path: string, finish: () => Promise<any> }, person?: string, nameOf: () => string }} from `back` is a login with another service that the page comes back from, `person` who was here before, and `nameOf` gives the name of the gateway
 * @returns {Promise<(() => Promise<any>) | undefined>} what is left to do once the person is in
 */
export async function login(door, app, { back, person = "", nameOf }) {
  const code = new URLSearchParams(location.hash.slice(1)).get("invite") ?? undefined; // of an invitation, which the server never sees there
  const device = `a browser on ${SYSTEMS[navigator.platform] ?? navigator.platform.split(" ")[0]}`;
  const ways = await askWays(app.call);
  const { first } = code ? await app.call("POST /invites/read", { code }).catch(() => ({})) : {};
  const labelOf = ({ title }) => code ? `Choose it and link ${title}` : `Log in with ${title}`;
  const name = Object.assign(element("input"), { value: code ? "" : person, autocomplete: "username", autocapitalize: "off", spellcheck: false });
  name.setAttribute("autocorrect", "off");
  const password = Object.assign(element("input"), { type: "password", autocomplete: code ? "new-password" : "current-password" });
  const send = Object.assign(element("button", "button primary", code ? "Choose my password" : "Log in"), { type: "submit" });
  const others = ways.map((way) => Object.assign(element("button", "button", back?.path === way.path ? `Checking your account of ${way.title}…` : labelOf(way)), { type: code ? "submit" : "button", way }));
  const buttons = [send, ...others].map((button) => element("ui-button", "", button));
  const hint = code ? `You can also log in with your account of ${ways.map(({ title }) => title).join(" or ")}. If you link it now, you choose it after your password, which works as always.`
    : "The first time, log in with your password. Then link your account in Accounts of the settings.";
  const problem = Object.assign(element("p", "problem"), { role: "alert" });
  const form = element("form", "", element("h1", "", `${code ? "Welcome" : "Log in"} to ${app.name ?? "guri"}`),
    element("p", "", code ? first ? "You are the first one here. Choose a username and a password." : "Somebody invited you. Write the username that they gave you and choose a password." : "Your channels and your agents, on this gateway."),
    labeled("Username", name), labeled(code ? "New password" : "Password", password), problem, ...buttons,
    ...(ways.length ? [element("p", "hint", hint)] : []));

  door.replaceChildren(form);
  (name.value ? password : name).focus();
  return new Promise((done) => {
    async function attempt(work) {
      if (buttons.some((one) => one.hasAttribute("disabled"))) return;
      for (const one of buttons) one.setAttribute("disabled", "");
      problem.textContent = "";
      try { done(await work()); } catch (error) {
        problem.textContent = problemAt(nameOf(), error);
        password.select();
      }
      for (const one of buttons) one.removeAttribute("disabled");
      for (const one of others) one.textContent = labelOf(one.way);
    }
    form.onsubmit = (event) => {
      event.preventDefault();
      const { way } = event.submitter ?? {};
      void attempt(async () => {
        await app.login({ name: name.value.trim(), password: password.value, code, device });
        if (code) history.replaceState(null, "", location.pathname);
        return way && (() => app.goOut(way.path, { password: password.value }));
      });
    };
    if (!code) for (const one of others) one.onclick = () => attempt(() => app.goOut(one.way.path, { device }));
    if (back) void attempt(async () => { await app.login({ token: (await back.finish()).token }); });
  });
}
