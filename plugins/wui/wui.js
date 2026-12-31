/**
 * The UI in the browser: the page is page.js, with what every screen shares. The gateway already gives it, and `guri wui` gives it
 * from a server apart, for a gateway that is on another computer or that the browsers should not reach. That one keeps nothing,
 * not even who is logged in: it passes what the page asks for to the gateway as it is, so the page only talks to who gave it.
 */
export { key, tell } from "./push.js";

const PORT = 4821; // the one of the gateway, to open the same address when it is not on this computer
const PASSED = ["authorization", "content-type", "last-event-id"]; // of what the page sends, what the gateway reads
const ANSWERED = ["content-type", "content-disposition", "content-security-policy", "referrer-policy", "x-content-type-options", "cache-control"]; // of what the gateway answers: without them a file that an agent made could open as a page of guri, or stay in the browser
const PORTS = 10; // to try, when the one of the gateway is taken on this computer

/**
 * @param {object} host what openUi() gives: where the gateway is, in url and unix, and settings, page, plugins, serveWeb and state
 * @returns {Promise<() => void>} closes it
 */
export async function open({ url, unix, settings, page, plugins, serveWeb, state }) {
  const some = (headers, names) => Object.fromEntries(names.map((name) => [name, headers.get(name)]).filter(([, value]) => value));

  /** The gateway believes the address only from a server that its config.json names in `proxies`, or on its file. */
  async function pass(request, address) {
    const { pathname, search } = new URL(request.url);
    try {
      const body = request.method === "GET" ? undefined : await request.arrayBuffer();
      const response = await fetch(url + pathname + search, { unix, method: request.method, headers: { ...some(request.headers, PASSED), "x-forwarded-for": address }, body, signal: request.signal });
      const reader = response.body.getReader();
      // A stream that the gateway cuts ends here too, and the page asks for it again.
      const passed = new ReadableStream({ pull: (stream) => reader.read().then(({ value, done }) => done ? stream.close() : stream.enqueue(value), () => stream.close()), cancel: () => reader.cancel() });
      return new Response(passed, { status: response.status, headers: some(response.headers, ANSWERED) });
    } catch {
      return new Response("the gateway is not running", { status: 502 }); // not as the errors of guri, which say that it answered
    }
  }

  const wanted = process.env.GURI_LISTEN ?? settings.listen;
  for (let port = PORT; ; port++) {
    try {
      const web = serveWeb({ listen: wanted ?? `127.0.0.1:${port}`, url: process.env.GURI_URL ?? settings.url, plugins, page, safe: plugins.builtIn(), api: pass, proxies: () => settings.proxies ?? [] });
      if (state.url !== web.url) console.log(`Open ${web.url} in your browser. Leave this open.`);
      state.url = web.url;
      return web.stop;
    } catch (error) {
      if (wanted || error.code !== "EADDRINUSE" || port === PORT + PORTS) throw error;
    }
  }
}
