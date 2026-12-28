/** The window of guri. The program only draws: here is what it shows, with what every screen shares. openUi() loads it again when it changes, and `state` survives, with the window in it. */
import { hostname } from "node:os";
import { createApp, invitationOf, waysOf } from "guri/ui";
import { createChat } from "./chat.js";
import { COLORS } from "./colors.js";
import { CORNER, col, row, text } from "./elements.js";
import { ICONS } from "./icons.js";
import { doorTree } from "./login.js";
import { SPEAKS, buildProgram, startWindow } from "./window.js";
import { ofWorkspace } from "./workspaces.js";

const AGAIN_MS = 30_000; // for a workspace that did not answer

/**
 * @param {object} host what openUi() gives, and what the tests change: the window and what to do when it closes
 */
export async function open({ url, unix, plugins, image, saveDownload, goOut, saved, save, workspaces, state: kept, start = startWindow, build = buildProgram, leave = () => process.exit(0) }) {
  if (kept.updating || (kept.window && kept.window.speaks !== SPEAKS && !await update())) return () => {};
  const window = kept.window ??= start({ root: plugins?.root });
  kept.open ??= new Map(); // by address, each workspace that was opened: its `app`, and what was half written in it
  kept.address ??= unix ? workspaces.front()?.address ?? unix : url;
  const here = () => kept.open.get(kept.address);
  const whereOf = (address) => address.startsWith("/") ? { url: "http://guri", unix: address } : { url: address };
  let chat;
  let door = {};
  let ways = [];
  let code; // of an invitation
  let empty; // there is no owner yet
  let trying = new AbortController(); // the last login, which another one takes the place of while it waits for the browser

  /**
   * The program that is open is the one of other code, and would draw what it does not know: it only says that it is updating, and another
   * one takes its place with what was half written.
   */
  async function update() {
    const old = kept.window;
    const say = (words) => old.show("over", col({ pin: [0, 0, 0, 0] }, row({ pin: [60, 0, null, 0], center: true }, row({ px: 14, py: 9, radius: CORNER.large, fill: "raised", border: "line", role: "status", label: words }, text(words, { size: 13.5, color: "quiet", wrap: true, maxw: 420 })))));
    say("Updating guri…");
    kept.updating = true; // a change that arrives while it builds does not build again
    try { await build(); } catch (error) { return say(`Could not update guri: ${error.message}`); } finally { delete kept.updating; }
    if (here()) here().draft = old.field("draft");
    old.onEnd = () => {};
    old.close();
    kept.window = undefined;
    return true;
  }

  const front = ofWorkspace(window, (channel) => ticketOf(kept.address, channel));
  /** Something of the others changed, and the menu of the person can say it. */
  const changed = () => chat && here().app.onChange();
  kept.away ??= new Set(); // the ones that did not answer when they were asked last

  /** The workspaces as the menu shows them. */
  const own = {
    list: () => workspaces.list().map((one) => {
      const { app } = kept.open.get(one.address) ?? {};
      return { ...one, isFront: one.address === kept.address, isAway: Boolean(app?.link) || kept.away.has(one.address), ...(app?.news() ?? { isNew: false, named: 0 }) };
    }),
    go, add: addWorkspace, leave: leaveWorkspace,
    move(step) {
      workspaces.move(kept.address, step);
      changed();
    },
  };

  function showDoor(how = {}) {
    door = how;
    window.show("over");
    const [mine, others] = [true, false].map((isHere) => workspaces.list().filter(({ address }) => (address === kept.address) === isHere));
    window.show("root", doorTree({ ways, code, empty, others, ...(others.length && { name: mine[0]?.name }), ...door }));
    front.send({ keys: code ? { escape: ["invited"] } : {} });
    window.send({ focus: how.problem === undefined ? "name" : "password" });
  }

  const ready = (app) => Object.assign(app, { goOut: (path, input, on) => goOut(app.call, path, input, { ...on, open: (link) => window.send({ open: link }) }).finally(() => window.send({ front: true })) });

  /** The app calls the `quit` of the last time that this was loaded. */
  async function newApp(address) {
    const one = { createApp };
    const app = one.app = ready(createApp(whereOf(address), { state: {}, quit: () => kept.open.get(address) === one && kept.quit(address) })); // not one that another took the place of
    kept.open.set(address, one);
    const [found, health] = await Promise.all([
      app.call("GET /paths").then(({ paths }) => waysOf(paths), () => []), // without an answer there is only the password
      app.call("GET /health").catch(() => ({})),
    ]);
    if (kept.address === address) [ways, empty] = [found, health.empty];
  }

  /** Who logs out goes back to the door. To close the window is not to log out. */
  kept.quit = async (address) => {
    await workspaces.session(address).forget();
    if (address !== kept.address) return void kept.open.delete(address);
    leaveChat();
    window.forget("name", "password", "draft");
    await newApp(address);
    if (address === kept.address) showDoor();
  };

  function leaveChat() {
    chat?.close();
    chat = undefined;
  }

  function enter() {
    window.forget("name", "password");
    const { address } = kept;
    const { app, draft } = here();
    const known = workspaces.list().find((one) => one.address === address);
    workspaces.put({ name: known?.name ?? (address.startsWith("/") ? "This computer" : new URL(address).host), address, person: app.state.person });
    if (unix) workspaces.toFront(address); // with --url the next time opens the one of always
    app.call("GET /health").then(({ name }) => {
      if (!name || workspaces.list().find((one) => one.address === address)?.name === name) return;
      workspaces.put({ name, address });
      changed();
    }, () => {});
    chat = createChat({ app, window: front, image, saveDownload, address: whereOf(address), saved, save, workspaces: own });
    if (draft?.text) window.write("draft", draft.text, draft.before);
    delete here().draft;
  }

  /** @returns {Promise<string | void>} what is wrong */
  async function addWorkspace({ text, person, password }) {
    try {
      const found = await workspaces.find(text);
      if (found.address === kept.address) return "This is the one that is open";
      await workspaces.add(found, { person: person.trim(), password, device: `the app of ${hostname()}` });
      const before = kept.open.get(found.address);
      kept.open.delete(found.address);
      before?.app.quit();
      setTimeout(go, 0, found.address); // after the form that asked for it closes
    } catch ({ message }) { return message; }
  }

  kept.told ??= []; // what each notification opens
  /** The program only gives back a number, and the one of a channel is in every workspace. These are below zero. */
  function ticketOf(address, channel) {
    const at = kept.told.findIndex((one) => one.address === address && one.channel === channel);
    return String(-(at < 0 ? kept.told.push({ address, channel }) : at + 1)); // the same one again, so the last notification of a channel takes the place of the one before
  }

  /** Closes the session of the one in front, and takes it out of the list. */
  async function leaveWorkspace() {
    const { address } = kept;
    const { name } = workspaces.list().find((one) => one.address === address);
    await go(workspaces.list().find((one) => one.address !== address).address);
    const { app } = kept.open.get(address);
    kept.open.delete(address);
    app.quit();
    const closed = await workspaces.leave(address);
    kept.away.delete(address);
    if (!closed) here().app.state.notice = `${name} did not answer, so your session there is still open`;
    here().app.onChange();
  }

  /** A notification of one that is not in front says its name. A click on it opens that one. */
  function tell(address, { channel, title, text }) {
    const { name } = workspaces.list().find((one) => one.address === address) ?? {};
    if (name) window.send({ notify: { id: ticketOf(address, channel), title: `${name}: ${title}`, text } });
  }

  /** Opens the channel of a notification, in the workspace that it was for. */
  async function openTold({ address, channel }) {
    await go(address);
    chat?.hear({ act: ["told", channel] }, kept.focused);
  }

  /** The ones that are not in front listen too, for what is new there. One that does not answer is asked again, and one where the session ended waits until it is opened. */
  async function listenTo(address) {
    const isBusy = () => address === kept.address || kept.open.get(address)?.joining || kept.open.get(address)?.app.state.token;
    if (isBusy()) return;
    const token = await workspaces.session(address).read();
    if (!token || isBusy()) return;
    const made = newApp(address);
    const one = kept.open.get(address);
    putApart(address);
    one.joining = made.then(() => joined(address, one.app.login({ token }))).catch(() => {});
    await one.joining;
    delete one.joining;
    changed();
  }

  /** Keeps whether that one answered. */
  const joined = (address, trying) => trying.then(() => { kept.away.delete(address); }, (error) => {
    if (error.away) kept.away.add(address);
    throw error;
  });

  /** One that is not in front only says what is new there. */
  const putApart = (address) => Object.assign(kept.open.get(address).app, { onChange: changed, onNotify: (one) => tell(address, one) });
  const listenAll = () => { for (const { address } of workspaces.list()) listenTo(address); };

  /** Puts another workspace in front. What was half written stays with the one that it was for. */
  async function go(address) {
    if (!address || address === kept.address) return;
    trying.abort();
    if (chat) {
      here().draft = window.field("draft");
      here().app.look(false); // or what arrives there would be taken as seen
    }
    leaveChat();
    const { address: before } = kept;
    putApart(before);
    window.forget("name", "password", "draft", "find", "naming", "note");
    code = undefined;
    kept.address = address;
    await comeBack();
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
      const given = invitationOf(text, whereOf(kept.address));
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
    const { address } = kept;
    const { app } = here();
    try {
      const { token } = waits ? await app.goOut(ways.find((way) => way.name === waits).path, { device }, { show() {}, signal }) : {};
      if (signal.aborted) return;
      showDoor({ busy: true, waits, problem: "" });
      await app.login(token ? { token } : { name, password, code, device });
      await workspaces.session(address).keep(app.state.token);
      if (signal.aborted) return;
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
  const link = (other, password, signal, { app } = here()) => app.goOut(ways.find(({ name }) => name === other).path, { password }, { show() {}, signal }).catch(({ message }) => {
    app.state.notice = message;
    app.onChange();
  });

  /** What the last time that this was loaded left open, or the session that the keychain has. */
  async function comeBack() {
    const { address } = kept;
    const isHere = () => kept.address === address;
    const session = workspaces.session(address);
    await here()?.joining; // or there would be two of it
    if (!isHere()) return;
    if (here()?.app.state.token) {
      const one = here();
      if (one.createApp !== createApp) one.app = ready(await one.app.replace(createApp));
      one.createApp = createApp;
      return isHere() ? enter() : undefined;
    }
    await newApp(address);
    const token = await session.read();
    if (!isHere()) return;
    if (!token) return showDoor();
    try {
      await joined(address, here().app.login({ token }));
      if (isHere()) enter();
    } catch (error) {
      if (error.status === 401) await session.forget();
      if (isHere()) showDoor({ problem: error.status === 401 ? "Your session was closed. Log in again." : error.message });
    }
  }

  window.onEnd = leave;
  window.onSay = (said) => {
    if (said.focused !== undefined) kept.focused = said.focused;
    if (said.act?.[0] === "workspace") go(said.act[1]);
    else if (said.act?.[0] === "leave workspace") leaveWorkspace();
    else if (said.act?.[0] === "nth workspace") go(workspaces.list()[said.act[1]]?.address);
    else if (said.act?.[0] === "told" && said.act[1] < 0) openTold(kept.told[-said.act[1] - 1]);
    else if (chat) chat.hear(said, kept.focused);
    else if (door.busy) return;
    else if (said.typed === "name") readInvitation(said.text);
    else if (said.act?.[0] === "invited") invited();
    else if (said.act?.[0] === "login") login(said.act[1]);
    else if (said.act?.[0] === "focus") window.send({ focus: said.act[1] });
  };
  window.send({ theme: COLORS, icons: ICONS });
  await comeBack();
  for (const address of kept.open.keys()) if (address !== kept.address) putApart(address); // the functions of before are of other code
  listenAll();
  const again = setInterval(listenAll, AGAIN_MS);

  return () => {
    trying.abort();
    clearInterval(again);
    chat?.close();
    window.onSay = () => {};
  };
}
