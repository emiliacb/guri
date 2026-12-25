/**
 * The way out to the browser, to log in with another service, and back. The gateway can be on another computer, so the browser comes back to this
 * one: to a port that is only open meanwhile. When the browser is not here either, like over ssh, the person pastes the address where it ended.
 */
import { execFile } from "node:child_process";

const MINUTES = 10;

/** What the browser brings, from the address where it ended. It is the one of the gateway, and not the one of this terminal, if the browser reaches neither. */
function answerIn(text) {
  try {
    const { search, searchParams } = new URL(text.trim());
    return searchParams.get("login") ?? search.slice(1);
  } catch { return text.trim(); }
}

function openBrowser(url) {
  if (process.env.SSH_CONNECTION) return; // it would open on the other computer, or over this terminal
  execFile(process.platform === "darwin" ? "open" : "xdg-open", [url], () => {}); // without one, the person has the address
}

/**
 * @param {(path: string, input: object) => Promise<any>} call
 * @param {string} path the one of the way, like POST /logins/name
 * @param {object} input
 * @param {{ show: (where: { url: string, give: (address: string) => void }) => void, signal?: AbortSignal, open?: (url: string) => void }} on `show` gets the address, in case that no browser opens, and what takes the one that is pasted. `open` opens the browser in another way
 * @returns {Promise<any>} what the way answers once the person has come back
 */
export async function goOut(call, path, input, { show, signal, open = openBrowser }) {
  const back = Promise.withResolvers();
  back.promise.catch(() => {}); // it can fail before anybody waits for it
  const server = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    fetch(request) {
      const login = new URL(request.url).searchParams.get("login");
      if (!login) return new Response("", { status: 404 });
      back.resolve(login);
      return new Response("Done. Close this tab and go back to guri.", { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
    },
  });
  const timer = setTimeout(() => back.reject(new Error(`nobody came back from the browser in ${MINUTES} minutes`)), MINUTES * 60_000);
  const cancel = () => back.reject(new Error("it was cancelled"));

  signal?.addEventListener("abort", cancel);
  try {
    const { url, ticket } = await call(path, { ...input, port: server.port });
    if (!/^https?:\/\//.test(url)) throw new Error("the gateway did not give an address for a browser");
    if (!signal?.aborted) open(url);
    show({ url, give: (address) => back.resolve(answerIn(address)) });
    return await call(path, { ticket, answer: await back.promise });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
    server.stop();
  }
}
