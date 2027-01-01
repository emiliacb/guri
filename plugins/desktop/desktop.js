/** The window of guri. The program only draws: here is what it shows, with what every screen shares. openUi() loads it again when it changes, and `state` survives, with the window in it. */
import { hostname } from "node:os";
import { createApp, invitationOf, nameFor, problemAt, waysOf, whereOf } from "guri/ui";
import { createChat } from "./chat.js";
import { wear } from "./colors.js";
import { CORNER, col, row, text } from "./elements.js";
import { SEARCH } from "./finder.js";
import { createHere } from "./here.js";
import { ICONS } from "./icons.js";
import { doorTree } from "./login.js";
import { createMicrophone } from "./microphone.js";
import { SPEAKS, buildProgram, startWindow } from "./window.js";
import { ofWorkspace } from "./workspaces.js";

const AGAIN_MS = 30_000; // for a workspace that did not answer
const STEADY_MS = 10_000; // a window that ends before was broken from the start
const FAILS = ["uncaughtException", "unhandledRejection"];

/**
 * @param {object} host what openUi() gives, and what the tests change: the window and what to do when it closes
 */
export async function open({ url, unix, plugins, image, saveDownload, goOut, saved, save, workspaces, programs, code: invite, reopen, state: kept, start = startWindow, build = buildProgram, leave = (code = 0) => process.exit(code) }) {
  if (kept.updating || (kept.window && kept.window.speaks !== SPEAKS && !await update())) return () => {};
  if (!kept.window) kept.since = Date.now();
  const window = kept.window ??= start({ root: plugins?.root });
  const microphone = await createMicrophone({ window, plugins });
  kept.open ??= new Map(); // by address, each workspace that was opened: its `app`, what its door needs, and what was half written in it
  kept.address ??= unix ? workspaces.front()?.address ?? unix : url;
  let guest; // the door of an invitation for one where the person is in, whose session goes on until somebody logs in with it
  const here = () => guest ?? kept.open.get(kept.address);
  let chat;
  let door = {};
  let code; // of an invitation
  let first; // whether there is no owner yet, as the gateway says of that code
  let trying = new AbortController(); // the last login, which another one takes the place of while it waits for the browser

  /**
   * The program that is open is the one of other code, and would draw what it does not know: it only says that it is updating, and another
   * one takes its place with what was half written.
   */
  async function update() {
    const old = kept.window;
    const say = (words) => old.show("over", col({ pin: [0, 0, 0, 0] }, row({ pin: [60, 0, null, 0], center: true }, row({ px: 14, py: 9, radius: CORNER.large, fill: "floating", border: "line", role: "status", label: words }, text(words, { size: 13.5, color: "quiet", wrap: true, maxw: 420 })))));
    say("Updating guri…");
    kept.updating = true; // a change that arrives while it builds does not build again
    try { await build(); } catch (error) { return say(`Could not update guri: ${error.message}`); } finally { delete kept.updating; }
    old.onEnd = () => {};
    old.close();
    leaveWindow();
    return true;
  }

  /** Another one takes its place, with what was half written. */
  function leaveWindow() {
    const front = kept.open?.get(kept.address);
    const written = kept.window.field("draft");
    if (front && written.text) front.draft = written; // the door of an invitation has none, and the one that waits stays
    kept.window = undefined;
  }

  const front = ofWorkspace(window, (channel) => ticketOf(kept.address, channel));
  /** Something of the others changed, and the menu of the person can say it. */
  const changed = () => chat && here()?.app.onChange();
  kept.away ??= new Set(); // the ones that did not answer when they were asked last
  kept.out ??= new Set(); // the ones where the person has to log in
  kept.joining ??= new Map(); // by address, the ones that are getting in
  const find = (address) => workspaces.list().find((one) => one.address === address);
  const nameOf = (address) => find(address)?.name ?? nameFor(address);

  const beside = createHere({ programs, saved, save, onChange: changed, callOf: (address) => (path, input) => kept.open.get(address).app.call(path, input), onEnd(address, said) {
    const { app } = kept.open.get(address) ?? {};
    if (app) app.state.notice = said;
    changed();
  } });
  /** The person has to log in there. */
  const putOut = (address) => {
    kept.out.add(address);
    beside.leave(address);
  };

  /** The workspaces as the menu shows them. */
  const own = {
    list: () => workspaces.list().map((one) => {
      const { app } = kept.open.get(one.address) ?? {};
      return { ...one, isFront: one.address === kept.address, isAway: Boolean(app?.link) || kept.away.has(one.address), isOut: kept.out.has(one.address), ...(app?.news() ?? { isNew: false, named: 0 }) };
    }),
    name: () => nameOf(kept.address),
    here: (name) => whereOf(kept.address).unix ? undefined : beside.option(kept.address, name), // the one of this computer has it already
    go, add: addWorkspace, leave: leaveWorkspace,
    move(address, step) {
      workspaces.move(address, step);
      changed();
    },
  };

  /** What could not be sent, or was still on its way, goes back to the draft of its own workspace. */
  kept.giveBack = (address, text) => {
    const one = kept.open.get(address);
    if (!text || !one) return;
    const [before, set] = address === kept.address && chat ? [window.field("draft").text, (words) => window.write("draft", words)] : [one.draft?.text, (words) => { one.draft = { text: words, before: words.length }; }];
    set([text, before].filter(Boolean).join("\n"));
  };

  function showDoor(how = {}) {
    door = how;
    window.show("over");
    const others = workspaces.list().filter(({ address }) => address !== kept.address);
    const { ways = [] } = here() ?? {};
    const isKept = Boolean(find(kept.address));
    window.show("root", doorTree({ ways, code, first, others, isKept, name: door.opens || door.away || (others.length && isKept) ? nameOf(kept.address) : here()?.app.name, ...door }));
    front.send({ keys: code && !first ? { escape: ["invited"] } : door.away ? { enter: ["retry"] } : {} });
    if (!door.away && !door.opens) window.send({ focus: how.problem === undefined && !window.field("name").text ? "name" : "password" });
  }

  const ready = (app, address) => Object.assign(app, { onName: (name) => workspaces.named(address, name), goOut: (path, input, on) => goOut(app.call, path, input, { ...on, open: (link) => window.send({ open: link }) }).finally(() => window.send({ front: true })) });

  /** The app calls the `quit` of the last time that this was loaded. */
  async function newOne(address, name) {
    const one = { createApp };
    const app = one.app = ready(createApp(whereOf(address), { state: {}, quit: () => kept.open.get(address) === one && kept.quit(address) }), address); // not one that another took the place of
    app.name = name;
    one.ways = await app.call("GET /paths").then(({ paths }) => waysOf(paths), () => []); // without an answer there is only the password
    return one;
  }

  /** Who logs out goes back to the door. To close the window is not to log out. */
  kept.quit = async (address) => {
    await workspaces.session(address).forget();
    kept.open.delete(address);
    putOut(address);
    if (address !== kept.address || guest) return changed();
    leaveChat();
    window.forget("name", "password", "draft");
    await comeBack();
  };

  function leaveChat() {
    chat?.close();
    chat = undefined;
  }

  function enter() {
    window.forget("name", "password");
    const { address } = kept;
    const { app, draft } = here();
    workspaces.put({ name: app.name, address, person: app.state.person });
    if (unix) workspaces.toFront(address); // with --url the next time opens the one of always
    chat = createChat({ app, window: front, image, saveDownload, address: whereOf(address), saved, save, workspaces: own, microphone, giveBack: (text) => kept.giveBack(address, text) });
    if (draft?.text) window.write("draft", draft.text, draft.before);
    delete here().draft;
  }

  /** Its own door asks who the person is there. @returns {Promise<string | void>} what is wrong */
  async function addWorkspace({ text }) {
    try {
      const { name, address, code: given } = await workspaces.find(text);
      if (address === kept.address) return "This is the one that is open";
      workspaces.put({ name, address });
      setTimeout(go, 0, address, given); // after the form that asked for it closes
    } catch ({ message }) { return message; }
  }

  kept.told ??= []; // what each notification opens
  /** The program only gives back a number, and the one of a channel is in every workspace. These are below zero. */
  function ticketOf(address, channel) {
    const at = kept.told.findIndex((one) => one.address === address && one.channel === channel);
    return String(-(at < 0 ? kept.told.push({ address, channel }) : at + 1)); // the same one again, so the last notification of a channel takes the place of the one before
  }

  /** Closes the session of one, and takes it out of the list. */
  async function leaveWorkspace(address) {
    if (!find(address)) return;
    const name = nameOf(address);
    if (address === kept.address) await go(workspaces.list().find((one) => one.address !== address)?.address);
    await kept.joining.get(address);
    if (address === kept.address) return; // there is no other one, or the person came back
    beside.leave(address);
    const { app } = kept.open.get(address) ?? {};
    kept.open.delete(address);
    app?.quit();
    const { closed } = await workspaces.leave(address);
    kept.away.delete(address);
    kept.out.delete(address);
    changed();
    if (await closed || !chat) return;
    here().app.state.notice = `${name} did not answer, so your session there is still open`;
    changed();
  }

  /** A notification of one that is not in front says its name. A click on it opens that one. */
  function tell(address, { channel, title, text }) {
    const { name } = workspaces.list().find((one) => one.address === address) ?? {};
    if (name) window.send({ notify: { id: ticketOf(address, channel), title: `${name}: ${title}`, text } });
  }

  /** Opens the channel of a notification, in the workspace that it was for. */
  async function openTold({ address, channel }) {
    if (!find(address)) return; // the person left it
    await go(address);
    if (address === kept.address) chat?.hear({ act: ["told", channel] }, kept.focused);
  }

  /** One that is not in front only says what is new there, and takes out of its draft what came back and had arrived. */
  const putApart = (address) => Object.assign(kept.open.get(address)?.app ?? {}, { onChange: changed, onNotify: (one) => tell(address, one), onArrived({ text, quoted }) {
    const one = kept.open.get(address);
    if (one?.draft?.text.trim() !== text) return;
    delete one.draft;
    if (quoted) one.app.state.quoting = undefined;
  } });

  /** Gets in with the session that the keychain has. Without one, or if it ended, the person has to log in. */
  async function getIn(address) {
    const session = workspaces.session(address);
    try {
      const { name } = await workspaces.reach(address);
      const one = await newOne(address, name);
      one.draft = kept.open.get(address)?.draft;
      kept.open.set(address, one);
      kept.away.delete(address);
      const token = await session.read();
      if (!token) return putOut(address);
      await one.app.login({ token });
      kept.out.delete(address);
      beside.resume(address);
    } catch (error) {
      if (error.status !== 401) {
        kept.away.add(address);
        throw Object.assign(error, { away: true });
      }
      await session.forget();
      putOut(address);
      throw error;
    }
  }

  /** One at a time in each one, or there would be two connections. */
  function join(address) {
    if (!kept.joining.has(address)) kept.joining.set(address, getIn(address).finally(() => {
      kept.joining.delete(address);
      if (address === kept.address) return;
      putApart(address);
      changed();
    }));
    return kept.joining.get(address);
  }

  /** The ones that are not in front listen too, for what is new there. One that does not answer is asked again, and one without a session waits until it is opened. */
  function listenAll() {
    for (const { address } of workspaces.list()) if (address !== kept.address && !kept.out.has(address) && !kept.open.get(address)?.app.state.token) join(address).catch(() => {});
  }

  /** Puts another workspace in front, at the door of an invitation if it is `given` one. What was half written stays with the one that it was for. */
  async function go(address, given) {
    if (!address || address === kept.address) return;
    trying.abort();
    if (chat) {
      here().draft = window.field("draft");
      here().app.look(false); // or what arrives there would be taken as seen
    }
    leaveChat();
    const { address: before } = kept;
    putApart(before);
    window.forget("name", "password", "draft", "find", SEARCH, "naming", "note");
    kept.address = address;
    await comeBack(given);
  }

  /** With an invitation the door asks for a new password. Without one, it is the door of always. */
  function invited(given, problem) {
    code = given;
    first = false;
    trying.abort();
    window.forget("name", "password");
    window.show("root"); // or the same door would not make them again
    showDoor({ problem });
    window.send({ focus: "name" });
    if (given) here().app.call("POST /invites/read", { code }).then((invite) => {
      if (!invite.first || code !== given) return;
      first = true;
      showDoor(door);
    }, () => {}); // the login says what is wrong with it
  }

  /** Who pastes an invitation as their username has not written it yet. */
  function readInvitation(text) {
    if (/https:\/\/\S+#invite=/i.test(text) && !text.includes(`${kept.address}/`)) return void goTo(text); // its code is not for this gateway
    try {
      const given = invitationOf(text, whereOf(kept.address));
      if (given) invited(given);
    } catch ({ message }) { invited(guest && code, message); }
  }

  /** Who writes the address of another guri, or the link of its invitation, as their username. */
  async function goTo(text) {
    showDoor({ busy: true });
    const problem = await addWorkspace({ text });
    if (problem) showDoor({ problem });
  }

  /** @param {string} [other] the name of another way to log in, or the one to link to who was invited */
  async function login(other) {
    const waits = code ? undefined : other;
    const name = window.field("name").text.trim();
    const password = window.field("password").text;
    if (!waits && /^https?:\/\//i.test(name)) return goTo(name);
    const device = `the app of ${hostname()}`;
    if (!waits && (!name || !password)) return showDoor({ ...door, problem: code ? "Write your username and a new password." : "Write your username and your password. If somebody invited you, paste their link as your username." });
    trying.abort();
    const { signal } = trying = new AbortController();
    showDoor({ busy: !waits, waits, problem: "" });
    const { address } = kept;
    const one = here();
    const { app } = one;
    try {
      const { token } = waits ? await app.goOut(one.ways.find((way) => way.name === waits).path, { device }, { show() {}, signal }) : {};
      if (signal.aborted) return;
      showDoor({ busy: true, waits, problem: "" });
      await app.login(token ? { token } : { name, password, code, device });
      if (one === guest) { // it takes the place of the session that was there
        const before = kept.open.get(address);
        kept.open.set(address, one);
        guest = undefined;
        beside.leave(address);
        before?.app.quit();
      } else if (kept.open.get(address) !== one) return void app.quit(); // the person left the door, and goes on with the session of before
      await workspaces.session(address).keep(app.state.token);
      kept.out.delete(address);
      if (signal.aborted) return;
      enter();
      if (code && other) link(other, password, signal);
      code = undefined;
    } catch (error) {
      if (signal.aborted) return;
      window.send({ select: "password" });
      showDoor({ problem: problemAt(nameOf(address), error) });
    }
  }

  /** Who is already in can link the account later, in the settings. */
  const link = (other, password, signal, { app, ways } = here()) => app.goOut(ways.find(({ name }) => name === other).path, { password }, { show() {}, signal }).catch(({ message }) => {
    app.state.notice = message;
    app.onChange();
  });

  /** What the last time that this was loaded left open, or the session that the keychain has. With an invitation it is the door of it, also for who is in. */
  async function comeBack(given) {
    const { address } = kept;
    let problem;
    guest = code = undefined;
    trying.abort();
    const { signal } = trying = new AbortController(); // who goes away and comes back while it connects would get two chats
    if (!here()?.app.state.token) {
      showDoor({ opens: true });
      try { await join(address); } catch (error) {
        if (signal.aborted) return;
        if (error.away) return showDoor({ away: error });
        problem = "Your session was closed. Log in again.";
      }
    }
    if (signal.aborted) return;
    const one = here();
    if (given) {
      if (one.app.state.token) {
        putApart(address);
        showDoor({ opens: true });
        const other = await newOne(address, one.app.name);
        if (signal.aborted) return;
        guest = other;
      }
      return invited(given);
    }
    if (!one?.app.state.token) {
      const { person } = find(address) ?? {};
      if (person) window.write("name", person);
      return showDoor({ problem });
    }
    if (one.createApp !== createApp) one.app = ready(await one.app.replace(createApp), address);
    one.createApp = createApp;
    if (!signal.aborted) enter();
  }

  /** One that breaks opens again, once: if it does it again, it is what it shows. */
  window.onEnd = (code) => {
    if (!code || kept.fell || Date.now() - kept.since < STEADY_MS) return leave(code);
    kept.fell = new Error("it closed by itself, and it was opened again");
    leaveWindow();
    reopen();
  };
  window.onSay = (said) => {
    if (microphone.hear(said)) return;
    if (said.focused !== undefined) kept.focused = said.focused;
    if (said.act?.[0] === "workspace") void go(said.act[1]);
    else if (said.act?.[0] === "leave workspace") void leaveWorkspace(kept.address);
    else if (said.act?.[0] === "nth workspace") void go(workspaces.list()[said.act[1]]?.address);
    else if (said.act?.[0] === "told" && said.act[1] < 0) void openTold(kept.told[-said.act[1] - 1]);
    else if (chat) chat.hear(said, kept.focused);
    else if (door.away && said.act?.[0] === "retry") void comeBack();
    else if (door.busy || door.opens || door.away) return;
    else if (said.typed === "name") readInvitation(said.text);
    else if (said.act?.[0] === "invited") guest ? void comeBack() : invited();
    else if (said.act?.[0] === "login") void login(said.act[1]);
    else if (said.act?.[0] === "focus") window.send({ focus: said.act[1] });
  };
  const onFail = (error) => chat ? here().app.failed("the window", error) : showDoor({ problem: error?.message ?? String(error) }); // of a click, a timer or a promise
  window.onFail = onFail;
  for (const event of FAILS) process.on(event, onFail);
  window.look = undefined; // code that is loaded again can have other names of colors
  wear(window, saved?.colors);
  window.send({ icons: ICONS });
  for (const address of kept.open.keys()) if (address !== kept.address) putApart(address); // the functions of before are of other code
  for (const [address, { app }] of kept.open) if (app.state.token) beside.resume(address);
  listenAll(); // before the one in front, which can take its time
  await comeBack(invite);
  const again = setInterval(listenAll, AGAIN_MS);
  if (kept.fell instanceof Error) {
    onFail(kept.fell);
    kept.fell = true;
  }

  return () => {
    trying.abort();
    clearInterval(again);
    for (const event of FAILS) process.off(event, onFail);
    beside.stop();
    chat?.close();
    window.onSay = () => {};
  };
}
