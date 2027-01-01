/**
 * The notifications of the browser, with the page open and, where the person turned it on, also closed: then the gateway sends them, and
 * worker.js shows them. All of them are of the worker, so the ones of both take the place of each other and a click does the same.
 */
import { inTurn, noticeOf } from "./notice.js";
import { phone } from "./phone.js";

const PUSH = "/sessions/current/push";
const UI = "wui";
const CLEAR_MS = 300; // the page changes with each word that a bot writes
const LEAVE_MS = 2_000; // the most that a log out waits for the browser

/**
 * Whether this browser shows them, and what the person can do if it does not:
 * "on"; "ask", which only a press of theirs solves; "blocked", which only the settings of the page in the browser change; "install", because
 * an iPhone only has them in the app of its Home Screen; "insecure", because the page has to be on this computer or over HTTPS; or "none", because it has none.
 */
export function notifyState() {
  if (!isSecureContext) return "insecure";
  if (!("Notification" in window) || !navigator.serviceWorker) return navigator.standalone === false ? "install" : "none";
  return { granted: "on", default: "ask", denied: "blocked" }[Notification.permission];
}

export function startWorker() {
  const { serviceWorker } = navigator;
  serviceWorker?.register("/plugins/wui/worker.js", { type: "module", scope: "/" }).catch(() => {}); // a browser that cannot run it says itself that there is no connection
  serviceWorker?.addEventListener("message", ({ data }) => { if (data.address) location.hash = `/${data.address}`; }); // a click on a notification
  serviceWorker?.startMessages();
}

const trayNow = () => navigator.serviceWorker?.getRegistration();
async function shownNow() {
  const tray = await trayNow();
  return tray ? inTurn(() => tray.getNotifications()) : [];
}

/** Takes away all that are shown: they are of who was here. */
export const closeNotices = async () => { for (const one of await shownNow()) one.close(); };

/** The person leaves: this browser is not told anymore, whichever of their sessions said that it could. */
export const endNotices = () => Promise.race([
  Promise.allSettled([closeNotices(), trayNow()?.then((tray) => tray?.pushManager?.getSubscription()).then((to) => to?.unsubscribe())]),
  new Promise((done) => { setTimeout(done, LEAVE_MS); }),
]);

/** @param {any} app */
export function createNotices(app) {
  let timer;
  let isOn = false; // whether the gateway tells this browser while it is closed

  function tell(text) {
    app.state.notice = text;
    app.onChange();
  }

  /** Without `to` it ends. */
  const say = async (to, more) => { ({ on: isOn } = await app.call(`PUT ${PUSH}`, { ui: UI, to, ...more })); };
  const manager = async () => (await navigator.serviceWorker.ready).pushManager;

  /** The browser gives the same one again, or refuses if it was made with another key. */
  async function subscribe(pushes, key) {
    const make = () => pushes.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    return make().catch(async (error) => {
      const old = await pushes.getSubscription();
      if (!old) throw error;
      await old.unsubscribe();
      return make();
    });
  }

  async function turn() {
    if (isOn) {
      await say();
      return (await (await manager()).getSubscription())?.unsubscribe();
    }
    if (await Notification.requestPermission() !== "granted") return; // first, or Safari does not take it as a press
    const { key } = await app.call(`GET ${PUSH}`, { ui: UI });
    const to = await subscribe(await manager(), key).catch(() => { throw new Error("This browser only notifies you while guri is open"); });
    await say(to, { press: true }).catch(async (error) => {
      await to.unsubscribe();
      throw error;
    });
  }

  /** What this browser has goes on if it is of who is in now, and ends if somebody else just logged in: an old tab ends nothing. It is said before another one is made, or nobody would know the new one. */
  async function goOn(login) {
    if (notifyState() !== "on") return;
    const pushes = await manager();
    const had = await pushes.getSubscription();
    if (had) {
      await say(had, { login });
      if (!isOn) return login && had.unsubscribe();
    }
    const { key, on } = await app.call(`GET ${PUSH}`, { ui: UI });
    if (!on) return;
    const to = await subscribe(pushes, key);
    if (to.endpoint !== had?.endpoint) await say(to);
  }

  async function show({ channel, message, title, text }) {
    if (notifyState() !== "on") return;
    const tray = await navigator.serviceWorker.ready;
    await inTurn(() => tray.showNotification(title, noticeOf({ name: app.placeName(channel), channel, message, text: phone.matches ? undefined : text }))); // a phone shows it locked
    const to = await tray.pushManager.getSubscription();
    if (to) await say(to, { message });
  }

  /** The ones that were read, here or anywhere else. A page that comes back does not know yet of the last ones, and those stay. */
  async function clear() {
    timer = undefined;
    if (notifyState() !== "on") return;
    for (const one of await shownNow()) if (one.data.message <= app.last() && !app.unseen(one.data.channel)) one.close();
  }

  const quietly = (run) => (given) => { run(given).catch(() => {}); };
  app.onNotify = quietly(show); // if it was not shown, or the gateway does not know it, it tells this browser itself
  return {
    clear() { timer ??= setTimeout(quietly(clear), CLEAR_MS); },
    goOn: quietly(goOn),
    /** The group of the menu with its option, or none where the person cannot do anything. */
    options() {
      const state = notifyState();
      const title = "Notify me when guri is closed";
      if (state === "install") return [[{ title, image: "bell", run: () => tell("Add guri to the Home Screen first: Share, Add to Home Screen. Then turn this on there") }]];
      return ["on", "ask"].includes(state) ? [[{ title, checked: isOn, run: () => { turn().catch(({ message }) => tell(message)); } }]] : [];
    },
  };
}
