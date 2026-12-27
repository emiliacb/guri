/** The window of guri. The program only draws: here is what it shows, with what every screen shares. openUi() loads it again when it changes, and `state` survives, with the window in it. */
import { hostname } from "node:os";
import { createApp, invitationOf, waysOf } from "guri/ui";
import { createChat } from "./chat.js";
import { COLORS } from "./colors.js";
import { ICONS } from "./icons.js";
import { doorTree } from "./login.js";
import { createSession } from "./session.js";
import { startWindow } from "./window.js";

/**
 * @param {object} host what openUi() gives, and what the tests change: the keychain, the window and what to do when it closes
 */
export async function open({ url, unix, plugins, image, goOut, saved, save, state: kept, secrets = Bun.secrets, start = startWindow, leave = () => process.exit(0) }) {
  const window = kept.window ??= start({ root: plugins?.root });
  const session = createSession(secrets, unix ?? url);
  let chat;
  let door = {};
  let ways = [];
  let code; // of an invitation
  let empty; // there is no owner yet
  let trying = new AbortController(); // the last login, which another one takes the place of while it waits for the browser

  function showDoor(how = {}) {
    door = how;
    window.show("over");
    window.show("root", doorTree({ ways, code, empty, ...door }));
    window.send({ keys: code ? { escape: ["invited"] } : {} });
    window.send({ focus: how.problem === undefined ? "name" : "password" });
  }

  const ready = (app) => Object.assign(app, { goOut: (path, input, on) => goOut(app.call, path, input, { ...on, open: (link) => window.send({ open: link }) }).finally(() => window.send({ front: true })) });

  /** The app calls the `quit` of the last time that this was loaded. */
  async function newApp() {
    kept.state = {};
    kept.createApp = createApp;
    kept.app = ready(createApp({ url, unix }, { state: kept.state, quit: () => kept.quit() }));
    ways = await kept.app.call("GET /paths").then(({ paths }) => waysOf(paths), () => []); // without an answer there is only the password
    ({ empty } = await kept.app.call("GET /health").catch(() => ({})));
  }

  /** Who logs out goes back to the door. To close the window is not to log out. */
  kept.quit = async () => {
    chat?.close();
    chat = undefined;
    await session.forget();
    window.forget("name", "password", "draft");
    await newApp();
    showDoor();
  };

  function enter() {
    window.forget("name", "password");
    chat = createChat({ app: kept.app, window, image, address: { url, unix }, saved, save });
  }

  /** With an invitation the door asks for a new password. Without one, it is the door of always. */
  function invited(given, problem) {
    code = given;
    trying.abort();
    window.forget("name", "password");
    window.show("root"); // or the same door would not make them again
    showDoor({ problem });
    window.send({ focus: "name" });
  }

  /** Who pastes an invitation as their username has not written it yet. */
  function readInvitation(text) {
    try {
      const given = invitationOf(text, { url, unix });
      if (given) invited(given);
    } catch ({ message }) { invited(undefined, message); }
  }

  /** @param {string} [other] the name of another way to log in, or the one to link to who was invited */
  async function login(other) {
    const waits = code ? undefined : other;
    const name = window.field("name").text.trim();
    const password = window.field("password").text;
    const device = `the app of ${hostname()}`;
    if (!waits && (!name || !password)) return showDoor({ ...door, problem: code ? "Write your username and a new password." : "Write your username and your password. If somebody invited you, paste their link as your username." });
    trying.abort();
    const { signal } = trying = new AbortController();
    showDoor({ busy: !waits, waits, problem: "" });
    try {
      const { token } = waits ? await kept.app.goOut(ways.find((way) => way.name === waits).path, { device }, { show() {}, signal }) : {};
      if (signal.aborted) return;
      showDoor({ busy: true, waits, problem: "" });
      await kept.app.login(token ? { token } : { name, password, code, device });
      await session.keep(kept.state.token);
      enter();
      if (code && other) link(other, password, signal);
      code = undefined;
    } catch (error) {
      if (signal.aborted) return;
      window.send({ select: "password" });
      showDoor({ problem: error.message });
    }
  }

  /** Who is already in can link the account later, in the settings. */
  const link = (other, password, signal) => kept.app.goOut(ways.find(({ name }) => name === other).path, { password }, { show() {}, signal }).catch(({ message }) => {
    kept.state.notice = message;
    kept.app.onChange();
  });

  /** What the last time that this was loaded left open, or the session that the keychain has. */
  async function comeBack() {
    if (kept.app?.state.token) {
      if (kept.createApp !== createApp) kept.app = ready(await kept.app.replace(createApp));
      kept.createApp = createApp;
      return enter();
    }
    await newApp();
    const token = await session.read();
    if (!token) return showDoor();
    try {
      await kept.app.login({ token });
      enter();
    } catch (error) {
      if (error.status === 401) await session.forget();
      showDoor({ problem: error.status === 401 ? "Your session was closed. Log in again." : error.message });
    }
  }

  window.onEnd = leave;
  window.onSay = (said) => {
    if (said.focused !== undefined) kept.focused = said.focused;
    if (chat) chat.hear(said, kept.focused);
    else if (door.busy) return;
    else if (said.typed === "name") readInvitation(said.text);
    else if (said.act?.[0] === "invited") invited();
    else if (said.act?.[0] === "login") login(said.act[1]);
    else if (said.act?.[0] === "focus") window.send({ focus: said.act[1] });
  };
  window.send({ theme: COLORS, icons: ICONS });
  await comeBack();

  return () => {
    trying.abort();
    chat?.close();
    window.onSay = () => {};
  };
}
