/** The window of guri. The program only draws: here is what it shows, with what every screen shares. openUi() loads it again when it changes, and `state` survives, with the window in it. */
import { hostname } from "node:os";
import { createApp, waysOf } from "guri/ui";
import { createChat } from "./chat.js";
import { COLORS } from "./colors.js";
import { ICONS } from "./icons.js";
import { doorTree } from "./login.js";
import { createSession } from "./session.js";
import { startWindow } from "./window.js";

/**
 * @param {object} host what openUi() gives, and what the tests change: the keychain, the window and what to do when it closes
 */
export async function open({ url, unix, image, goOut, state: kept, secrets = Bun.secrets, start = startWindow, leave = () => process.exit(0) }) {
  const window = kept.window ??= start();
  const session = createSession(secrets, unix ?? url);
  let chat;
  let door = {};
  let ways = [];
  let trying = new AbortController(); // the last login, which another one takes the place of while it waits for the browser

  function showDoor(how = {}) {
    door = how;
    window.show("over");
    window.show("root", doorTree({ ways, ...door }));
    window.send({ keys: {} });
    window.send({ focus: how.problem === undefined ? "name" : "password" });
  }

  const ready = (app) => Object.assign(app, { goOut: (path, input, on) => goOut(app.call, path, input, { ...on, open: (link) => window.send({ open: link }) }).finally(() => window.send({ front: true })) });

  /** The app calls the `quit` of the last time that this was loaded. */
  async function newApp() {
    kept.state = {};
    kept.createApp = createApp;
    kept.app = ready(createApp({ url, unix }, { state: kept.state, quit: () => kept.quit() }));
    ways = await kept.app.call("GET /paths").then(({ paths }) => waysOf(paths), () => []); // without an answer there is only the password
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
    chat = createChat({ app: kept.app, window, image, address: { url, unix } });
  }

  /** @param {string} [waits] the name of another way to log in */
  async function login(waits) {
    const name = window.field("name").text.trim();
    const password = window.field("password").text;
    const device = `the app of ${hostname()}`;
    if (door.busy || (!waits && (!name || !password))) return;
    trying.abort();
    const { signal } = trying = new AbortController();
    showDoor({ busy: !waits, waits, problem: "" });
    try {
      const { token } = waits ? await kept.app.goOut(ways.find((way) => way.name === waits).path, { device }, { show() {}, signal }) : {};
      if (signal.aborted) return;
      showDoor({ busy: true, waits, problem: "" });
      await kept.app.login(token ? { token } : { name, password, device });
      await session.keep(kept.state.token);
      enter();
    } catch (error) {
      if (signal.aborted) return;
      window.send({ select: "password" });
      showDoor({ problem: error.message });
    }
  }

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
