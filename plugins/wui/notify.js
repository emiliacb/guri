/** The notifications of the browser. The person allows them once in each browser, and only a click of theirs can ask for it. */

/**
 * Whether this browser shows them, and what the person can do if it does not:
 * "on"; "ask", which askToNotify() solves from a click; "blocked", which only the settings of the page in the browser change;
 * "insecure", because the page has to be on this computer or over HTTPS; or "none", because it has none.
 */
export function notifyState() {
  if (!isSecureContext) return "insecure";
  if (!("Notification" in window)) return "none";
  return { granted: "on", default: "ask", denied: "blocked" }[Notification.permission];
}

/** Only from a click. @returns {Promise<string>} the state after it */
export async function askToNotify() {
  if (notifyState() === "ask") await Notification.requestPermission();
  return notifyState();
}

/**
 * Shows the ones of an app, one for each channel, and takes away the ones that were read here or anywhere else.
 * @param {any} app
 * @param {(channel: number) => void} open goes to a channel
 * @returns {() => void} what to call when something changed
 */
export function showNotifications(app, open) {
  const shown = new Map(); // by channel

  app.onNotify = ({ channel, title, text }) => {
    if (notifyState() !== "on") return;
    let one;
    try {
      one = new Notification(title, { body: text, tag: `guri-${channel}`, renotify: true }); // with the same tag two tabs show one
    } catch { return; } // a browser of a phone only shows them from a service worker
    shown.set(channel, one);
    one.onclick = () => {
      window.focus();
      one.close();
      open(channel);
    };
    one.onclose = () => { if (shown.get(channel) === one) shown.delete(channel); };
  };
  return () => { for (const [channel, one] of shown) if (!app.unseen(channel)) one.close(); };
}
