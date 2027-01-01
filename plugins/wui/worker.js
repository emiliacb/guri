/** The service worker: what the browser shows when the page is opened and guri cannot be reached, and the notifications. It keeps no copy of the app, nor anything of a person. */
import { isOffline, nameFor, problemAt } from "/client.js";
import { paletteOf } from "/palette.js";
import { inTurn } from "./notice.js";

const POLICY = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const { light, dark } = paletteOf(); // the usual colors: a worker cannot read the ones that the person chose
const both = (name) => `light-dark(${light[name]}, ${dark[name]})`;

/** Looks as the door of page.css, and loads the same address again when there is a gateway. */
const page = () => new Response(`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>guri</title>
<style>
  :root { color-scheme: light dark; background: ${both("s2")}; color: ${both("text")}; font: 14px/1.5 ui-sans-serif, system-ui, sans-serif; }
  body { display: grid; place-items: center; box-sizing: border-box; height: calc(100dvh - 16px); margin: 8px; padding: 20px; border-radius: 12px; background: ${both("s4")}; }
  main { display: grid; gap: 14px; width: min(100%, 320px); }
  h1 { margin: 0; font-size: 22px; font-weight: 600; letter-spacing: -0.02em; line-height: 1.3; overflow-wrap: anywhere; }
  p { margin: -8px 0 6px; color: ${both("quiet")}; }
  button { height: 40px; border: 0; border-radius: 8px; background: ${both("accent")}; color: ${both("on")}; font: inherit; font-weight: 500; }
</style>
<main>
  <h1>${problemAt(nameFor(location.origin), { away: true, offline: isOffline(location.origin) })}</h1>
  <p>It opens by itself when it is back.</p>
  <button>Retry</button>
</main>
<script>
  const again = () => location.reload();
  document.querySelector("button").onclick = again;
  for (const event of ["online", "offline"]) addEventListener(event, again);
  setInterval(() => fetch("/health").then(({ ok }) => ok && again(), () => {}), 3_000);
</script>`, { status: 503, headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": POLICY } });

oninstall = () => skipWaiting();
onfetch = (event) => {
  // Only the page of guri: the ones that a plugin gives say themselves what went wrong, also with a 502.
  if (event.request.mode !== "navigate" || new URL(event.request.url).pathname !== "/") return;
  event.respondWith(fetch(event.request).then((response) => response.status >= 500 ? page() : response, page));
};

/** It always shows it, or Safari would take the permission away. */
onpush = (event) => {
  const { title, ...notice } = event.data.json();
  event.waitUntil(inTurn(() => registration.showNotification(title, notice)));
};
/** Of the ones of the page too. It goes there in a page that is open, or in a new one. */
onnotificationclick = (event) => {
  const { address } = event.notification.data;
  event.notification.close();
  event.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then((all) => {
    const open = all.find(({ url }) => new URL(url).pathname === "/");
    if (!open) return clients.openWindow(address ? `/#/${address}` : "/");
    open.postMessage({ address });
    return open.focus();
  }));
};
