/** The window of guri. The program only draws: here is what it shows, with what every screen shares. openUi() loads it again when it changes, and `state` survives, with the window in it. */
import { hostname } from "node:os";
import { createApp } from "guri/ui";
import { createChat } from "./chat.js";
import { COLORS } from "./colors.js";
import { ICONS } from "./icons.js";
import { doorTree } from "./login.js";
import { createSession } from "./session.js";
import { startWindow } from "./window.js";

/**
 * @param {object} host what openUi() gives, and what the tests change: the keychain, the window and what to do when it closes
 */
export async function open({ url, unix, image, state: kept, secrets = Bun.secrets, start = startWindow, leave = () => process.exit(0) }) {
  const window = kept.window ??= start();
  const session = createSession(secrets, unix ?? url);
  let chat;
  let door = {};

  function showDoor(how = {}) {
    door = how;
    window.show("over");
    window.show("root", doorTree(door));
    window.send({ keys: {} });
    window.send({ focus: how.problem === undefined ? "name" : "password" });
  }

  /** The app calls the `quit` of the last time that this was loaded. */
  function newApp() {
    kept.state = {};
    kept.createApp = createApp;
    kept.app = createApp({ url, unix }, { state: kept.state, quit: () => kept.quit() });
  }

  /** Who logs out goes back to the door. To close the window is not to log out. */
  kept.quit = async () => {
    chat?.close();
    chat = undefined;
    await session.forget();
    window.forget("name", "password", "draft");
    newApp();
    showDoor();
  };

  function enter() {
    window.forget("name", "password");
    chat = createChat({ app: kept.app, window, image, address: { url, unix } });
  }

  async function login() {
    const name = window.field("name").text.trim();
    const password = window.field("password").text;
    if (door.busy || !name || !password) return;
    showDoor({ busy: true, problem: "" });
    try {
      await kept.app.login({ name, password, device: `the app of ${hostname()}` });
      await session.keep(kept.state.token);
      enter();
    } catch (error) {
      window.write("password", "");
      showDoor({ problem: error.message });
    }
  }

  /** What the last time that this was loaded left open, or the session that the keychain has. */
  async function comeBack() {
    if (kept.app?.state.token) {
      if (kept.createApp !== createApp) kept.app = await kept.app.replace(createApp);
      kept.createApp = createApp;
      return enter();
    }
    newApp();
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
    else if (said.act?.[0] === "login") login();
    else if (said.act?.[0] === "focus") window.send({ focus: said.act[1] });
  };
  window.send({ theme: COLORS, icons: ICONS });
  await comeBack();

  return () => {
    chat?.close();
    window.onSay = () => {};
  };
}
