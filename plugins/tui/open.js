/** Which workspaces are open in the terminal, each one with its session, and which one is in front. */
import { createApp, nameFor, problemAt, tellApart, whereOf } from "guri/ui";
import { alertOf } from "./alert.js";
import { chat, login } from "./login.js";
import { clean } from "./text.js";

const isScreen = () => process.stdin.isTTY && process.stdout.isTTY;

/**
 * @param {object} host what openUi() gives: where the gateway is, in url and unix, and image, saveDownload, goOut, openTerminal, workspaces, state, saved and save
 * @param {Function} openScreen draws one of them
 * @returns {Promise<() => void>} closes the screen
 */
export async function openWorkspaces({ url, unix, image, saveDownload, goOut, openTerminal, workspaces, code, state, saved, save }, openScreen) {
  const ready = (app, address) => Object.assign(app, { onName: (name) => workspaces.named(address, name), goOut: (path, input, on) => goOut(app.call, path, input, on) });
  state.open ??= new Map(); // by address, each workspace where the person is in: its `app`
  state.address ??= unix ? workspaces.front()?.address ?? unix : url;
  const joining = new Map(); // by address, the ones that are getting in without being in front
  const find = (address) => workspaces.list().find((one) => one.address === address);
  const nameOf = (address) => find(address)?.name ?? nameFor(address);
  let screen;
  let missed; // the one that did not answer when the person went there
  let canGoBack = false; // whether there was a screen already
  let closed = false;

  /** A session ended. With the one in front the terminal closes, and the others stay for the next time. */
  state.ended = async (address) => {
    if (isScreen()) await workspaces.session(address).forget();
    if (address === state.address) process.exit(0);
    state.open.delete(address);
    screen?.redraw();
  };

  function newApp(address) {
    const one = { createApp };
    one.app = ready(createApp(whereOf(address), { state: {}, quit: () => [undefined, one].includes(state.open.get(address)) && state.ended(address) }), address); // not one that was left
    return one;
  }

  /** Gets in with the session of the last time. @returns {Promise<any>} nothing if there is none, or if it ended */
  async function comeBack(address) {
    const session = workspaces.session(address);
    const token = await session.read();
    if (!token) return;
    const one = newApp(address);
    try { await one.app.login({ token }); } catch (error) {
      if (error.status !== 401) throw Object.assign(error, { away: true });
      return void await session.forget();
    }
    return one;
  }

  /** What could not be sent goes back to the draft of its own workspace. */
  state.giveBack = (address, text) => {
    const { state: kept } = state.open.get(address)?.app ?? {};
    if (address === state.address && screen) screen.write(text);
    else if (kept) kept.draft = [text, kept.draft].filter(Boolean).join("\n");
  };

  /** What the ones that are not in front do: their dots, and what they tell with their name. */
  function putApart(address, { app }) {
    app.look(false); // or what arrives there would be taken as seen
    const { state: kept } = app;
    Object.assign(app, { onChange: () => screen?.redraw(), onStartOver() {}, onArrived({ text, quoted }) {
      if (kept.draft?.trim() === text) Object.assign(kept, { draft: "", ...(quoted && { quoting: undefined }) }); // it came back, and it had arrived
    }, onNotify: ({ title, ...one }) => process.stdout.write(alertOf({ ...one, title: `${nameOf(address)}: ${title}` })) });
  }

  /** One that does not answer waits until it is opened. */
  function listenTo(address) {
    if (address === state.address || state.open.has(address) || joining.has(address)) return;
    joining.set(address, workspaces.reach(address).then(() => comeBack(address)).then((one) => {
      if (!one) return;
      state.open.set(address, one);
      putApart(address, one);
      screen?.redraw();
    }, () => {}).finally(() => joining.delete(address)));
  }

  /**
   * Asks who the person is there, unless they are in already.
   * @param {{ name?: string, code?: string }} [found] what workspaces.find() said of a new one
   * @returns {Promise<any>} nothing if there is no terminal to draw on
   */
  async function enter(address, found) {
    await joining.get(address);
    const known = state.open.get(address);
    if (known && !found?.code) {
      if (known.createApp !== createApp) known.app = ready(await known.app.replace(createApp), address); // ui.js changed
      known.createApp = createApp;
      return known.app;
    }
    await workspaces.reach(address);
    const { person } = found ?? find(address) ?? {};
    const others = workspaces.list().filter((one) => one.address !== address);
    const { name } = tellApart([...others, { address, name: found?.name ?? nameOf(address) }]).at(-1);
    const one = (!found?.code && isScreen() && await comeBack(address)) || newApp(address);
    const { app } = one;
    if (!app.state.person) {
      const terminal = openTerminal();
      if (found || workspaces.list().length > 1) console.log(`Log in to ${clean(name)}`); // so nobody writes the password of another one
      try {
        await login(terminal, app, whereOf(address), { code: found?.code, person, canGoBack });
        if (!isScreen()) return void await chat(app, terminal.ask);
      } finally { terminal.close(); }
      await workspaces.session(address).keep(app.state.token);
    }
    workspaces.put({ name: app.name, address, person: app.state.person });
    state.open.set(address, one);
    known?.app.quit(); // an invitation takes the place of the session that was there
    return app;
  }

  async function show() {
    const { address } = state;
    const { app } = state.open.get(address);
    if (unix) workspaces.toFront(address); // with --url the next time opens the one of always
    const newsOf = (other) => state.open.get(other)?.app?.news() ?? {};
    screen = openScreen(app, async (path) => (await app.call("POST /images", { data: image(path) })).text, { saved, save, image, saveDownload, workspaces: { list: workspaces.list, front: address, newsOf, missed: () => missed, giveBack: (text) => state.giveBack(address, text), go, add, leave, move } });
    app.onName = (name) => {
      workspaces.named(address, name);
      screen?.redraw(); // its onChange draws the row with the list of before
    };
    canGoBack = true;
    if (closed) screen.stop();
  }

  /** Leaves the screen for what `next` asks in the terminal, and then opens it in the workspace that it says. If it fails, the one that was there comes back. */
  async function away(next, to) {
    const before = state.address;
    screen.stop();
    screen = undefined;
    const one = state.open.get(before);
    putApart(before, one);
    try { state.address = await next() ?? before; } catch (error) {
      one.app.state.notice = to ? problemAt(nameOf(to), error) : error.message;
      missed = to && error.away ? { notice: one.app.state.notice, address: to } : undefined;
    }
    await show();
  }

  /** Puts another workspace in front. */
  const go = (address, found) => address === state.address ? undefined : away(async () => await enter(address, found) && address, address);

  const add = () => away(async () => {
    const terminal = openTerminal();
    let found;
    try {
      const text = await terminal.ask("The address of a guri, or the link of an invitation. Empty goes back: ");
      if (!text.trim()) return undefined;
      found = await workspaces.find(text);
    } finally { terminal.close(); }
    if (found.address === state.address) throw new Error("This is the one that is open");
    return await enter(found.address, found) && found.address;
  });

  function move(address, step) {
    workspaces.move(address, step);
    screen.redraw();
  }

  /** Closes the session of a workspace here, and takes it out of the row. */
  async function leave(address) {
    if (!find(address)) return; // the window can have left it
    const name = nameOf(address);
    if (address === state.address) await go(workspaces.list().find((one) => one.address !== address)?.address ?? address);
    if (address === state.address) return; // nobody logged in to the other one
    await joining.get(address);
    const one = state.open.get(address);
    state.open.set(address, {}); // so its end is not the one of a session that somebody closed
    one?.app.quit();
    const { closed: isOut } = await workspaces.leave(address);
    state.open.delete(address);
    screen?.redraw();
    if (!await isOut) state.open.get(state.address).app.state.notice = `${name} did not answer, so your session there is still open`;
    screen?.redraw();
  }

  /** The one that was in front the last time can be away, and then there is still the one of this computer. */
  async function enterFirst() {
    for (;;) {
      const { address } = state;
      try { return await enter(address, code && { code }); } catch (error) {
        if (!error.away || address === unix || (!unix && !isScreen())) throw error;
        const name = nameOf(address);
        if (!unix) {
          const terminal = openTerminal();
          try { await terminal.ask(`${clean(problemAt(name, error))}. Enter retries: `); } finally { terminal.close(); }
          continue;
        }
        state.address = unix;
        const app = await enter(unix);
        if (app) app.state.notice = problemAt(name, error);
        missed = { notice: problemAt(name, error), address };
        return app;
      }
    }
  }

  for (const [address, one] of state.open) if (address !== state.address) putApart(address, one); // the functions of before are of other code
  if (isScreen()) for (const { address } of workspaces.list()) listenTo(address); // before the one in front, which can take its time
  if (!await enterFirst()) return () => {};
  await show();
  return () => {
    closed = true;
    screen?.stop();
  };
}
