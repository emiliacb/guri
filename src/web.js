/**
 * A server on a port, for the browsers: it gives the page of the UI that says it is for one, and what is not a file of the page goes
 * to whatever answers the API. The gateway opens one, and the UI can open another one apart, which passes the API on to a gateway.
 *
 * Other pages and programs can reach a port, so nothing answers without the exact address, and nobody is logged in by just being
 * in a browser: a page has to send its token, which a cookie would give to any server on the same address. The page is code of
 * whoever has the folder of the plugins, and what people write is never part of it.
 *
 * /safe is the way out when that code is wrong: it leaves a cookie, and with it a browser gets the files of the page that comes with guri,
 * and none of the folder of the plugins. It changes no path, or anybody could go around a plugin that is stricter: programs.js says which ones
 * are always of the core, and the way out needs no other. No plugin can take its place, because it is answered here.
 */
import { extname, join } from "node:path";
import { UNSAFE, isSafe } from "./client.js";
import { Fatal } from "./db.js";
import { SHARED } from "./plugins.js";

export const PORT = 4821;
const MAX_BODY = 16 * 1024 * 1024; // of a request: an image, mostly
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const HEADERS = {
  // blob: is for the images of the messages, which a page asks for with its token. A video of a link is read from where it is
  "content-security-policy": "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob:; media-src http: https:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
};

/** An answer that is not a file: always JSON, and an error is { error } with its status. */
export const json = (body, status = 200) => Response.json(body, { status });

/** Without a gateway there is nowhere to keep it. */
function broke(error) {
  console.error(error);
  return json({ error: "Something broke here, and not because of you" }, 500);
}

/**
 * @param {object} where the `unix` file, or the `hostname` and the `port`
 * @param {(request: Request, address: string) => Promise<Response>} answer `address` is where the request comes from
 * @param {() => string[]} [proxies] the addresses of the servers that pass requests on, which say for whom in X-Forwarded-For. Anybody
 *   else could write there many addresses, to take the turns of the others to log in. On a file it is this user who asks.
 *   GURI_PROXIED says that only a proxy that nobody can name reaches the port: with 1 it says for whom in the last address of
 *   X-Forwarded-For, and with any other value that is the name of its header that does
 * @param {(error: any) => Response} [failed] the answer when something that is not of the API breaks
 */
export function listen(where, answer, proxies = () => [], failed = broke) {
  return Bun.serve({
    ...where,
    error: failed,
    maxRequestBodySize: 2 * MAX_BODY,
    async fetch(request, server) {
      if (Number(request.headers.get("content-length")) > MAX_BODY) return json({ error: "that is too large" }, 413);
      const peer = server.requestIP(request)?.address.replace(/^::ffff:/, "");
      const forwarded = request.headers.get("x-forwarded-for")?.split(",").at(-1).trim();
      const proxied = process.env.GURI_PROXIED;
      const named = !peer || proxies().includes(peer) ? forwarded : proxied && (proxied === "1" ? forwarded : request.headers.get(proxied)?.trim());
      const response = await answer(request, named || (peer ?? "this computer"));
      if (response.headers.get("content-type")?.startsWith("text/event-stream")) server.timeout(request, 0); // Bun closes a connection that is silent for 10 s
      return response;
    },
  });
}

/** The host and the port of an address like 127.0.0.1:4821. */
function partsOf(address) {
  const at = address.lastIndexOf(":");
  return at < 0 ? ["127.0.0.1", address] : [address.slice(0, at), address.slice(at + 1)];
}
export function listenAt(address, answer, proxies, failed) {
  const [hostname, port] = partsOf(address);
  return listen({ hostname: hostname.replace(/^\[|\]$/g, ""), port: Number(port) }, answer, proxies, failed);
}

/** The files that a page can ask for, by their path in the address: what the screens share, and the code and the icons of the plugins. */
export function filesOf(plugins, { plugin, browser }) {
  const files = new Map(SHARED.map((name) => [`/${name}`, join(plugins.root, "src", name)]));
  for (const name of plugins.names()) {
    try {
      for (const folder of plugins.foldersOf(name).reverse()) for (const glob of ["*.{html,css,js,png,webmanifest}", "icons/*.svg"]) for (const file of new Bun.Glob(glob).scanSync(folder)) files.set(`/plugins/${name}/${file}`, join(folder, file));
    } catch {} // it was moved meanwhile, and the page is still there
  }
  return files.set("/", files.get(`/plugins/${plugin}/${browser}`));
}

/** The policy of the page, which can also ask the saved workspaces of the person for their names. Their origins come in a cookie, which anybody can write: only what is a plain origin goes on, or it could add something else to the policy. */
function policyFor(request) {
  const name = `guri-workspaces-${new URL(request.url).port}=`; // the ports of a computer share their cookies
  const saved = request.headers.get("cookie")?.split("; ").find((one) => one.startsWith(name))?.slice(name.length).split("|") ?? [];
  const origins = saved.filter((one) => /^https?:\/\/[a-z\d-]+(\.[a-z\d-]+)*(:\d+)?$/.test(one) && URL.parse(one)?.origin === one && isSafe(one));
  return HEADERS["content-security-policy"].replace("connect-src 'self'", ["connect-src 'self'", ...origins].join(" "));
}

/** What changes when a file of the page does. */
function codeOf(plugins, page) {
  return `"${Bun.hash([...filesOf(plugins, page)].map(([path, file]) => `${path} ${Bun.file(file).lastModified} ${Bun.file(file).size}`).join("\n"))}"`;
}

/**
 * @param {object} options
 * @param {string} options.listen the address and the port, like 127.0.0.1:4821
 * @param {string | string[]} [options.url] the public addresses, like https://guri.example.com, when a proxy or another name leads here. Without https only this computer can be one
 * @param {import("./plugins.js").Plugins} options.plugins
 * @param {{ plugin: string, browser: string }} [options.page] the path of the UI for the browser. Without it there is no page, only the API
 * @param {ReturnType<import("./plugins.js").Plugins["builtIn"]>} [options.safe] what /safe opens. Without it there is no /safe
 * @param {(request: Request, address: string) => Promise<Response>} options.api answers what is not a file
 * @param {() => string[]} [options.proxies] as listen() takes them
 * @param {(error: any) => Response} [options.failed] the same
 * @returns {{ url: string, origins: string[], stop: Function }} with the address to open, and all the ones where it answers
 */
export function serveWeb({ listen: address, url = [], plugins, page, safe, api, proxies, failed }) {
  const [hostname, port] = partsOf(address);
  const local = /^(0\.0\.0\.0|\[::\])$/.test(hostname) ? "127.0.0.1" : hostname; // open to every address of the computer
  const [own, given] = [`http://${local}:${port}`, [url].flat().map((one) => new URL(one).origin)];
  const clear = (given.length ? given : [own]).find((one) => !isSafe(one));
  if (clear) throw new Fatal(`${clear} ${UNSAFE}, and its address in "url"`);
  const origins = [own, ...given].filter(isSafe);
  const hosts = origins.map((origin) => new URL(origin).host);
  const cookie = `guri-safe-${port}=1`; // the ports of a computer share their cookies

  /** Turns the safe mode of a browser on, or off with /safe?off. */
  function turnSafe(search) {
    const isOff = search === "?off";
    return new Response(null, { status: 302, headers: { location: isOff ? "/" : "/#/settings/plugins", "set-cookie": `${cookie}; path=/; samesite=lax; httponly${isOff ? "; max-age=0" : ""}` } });
  }

  /** The page, with the script that says where /safe is. Without a plugin of the folder of the data the page is the same one there. */
  const withRescue = async (file, isSafe) => `${await Bun.file(file).text()}${isSafe || plugins.names().some(plugins.isOwn) ? `<script src="/rescue.js"${isSafe ? " data-safe" : ""}></script>` : ""}`;

  async function answer(request, from) {
    const { pathname, search } = new URL(request.url);
    const { method } = request;
    const origin = request.headers.get("origin");
    const isName = pathname === "/name" && method === "GET";
    // Another name that points here, or a page of another site, could use what this browser is allowed to reach. A hosting service asks for the health with a name of its own.
    const known = (pathname === "/health" || hosts.includes(request.headers.get("host"))) && (!origin || isName || origins.includes(origin));
    const isSafe = Boolean(safe) && (request.headers.get("cookie")?.split("; ").includes(cookie) ?? false);
    const shown = isSafe ? safe : page && { plugins, page };
    const file = known && shown && method === "GET" && (pathname === "/" || extname(pathname) in TYPES) && filesOf(shown.plugins, shown.page).get(pathname);
    // Only who opens the address turns it on: a page or an image that asks for it does not.
    const isTurning = known && safe && method === "GET" && pathname === "/safe" && (request.headers.get("sec-fetch-dest") ?? "document") === "document";
    const caching = pathname.endsWith(".svg") ? { "cache-control": "max-age=3600" } : {}; // the sidebars are drawn again all the time, and the icons would blink
    const code = pathname === "/" && file ? { etag: codeOf(shown.plugins, shown.page), "content-security-policy": policyFor(request) } : {}; // the page asks for it to know if it has to be loaded again
    const isIncluded = Boolean(file) && shown.plugins.isIncludedFile(file);
    const isWorker = request.headers.get("service-worker") === "script"; // which the browser says when it takes one
    const response = !known ? json({ error: `open ${origins.at(-1)}` }, 403)
      : isWorker && !isIncluded ? json({ error: "only a worker that comes with guri can be here" }, 403)
      : isTurning ? turnSafe(search)
        : file ? new Response(pathname === "/" && safe ? await withRescue(file, isSafe) : Bun.file(file), { headers: { ...caching, ...code, "content-type": TYPES[extname(file)] } })
          : pathname === "/" && safe ? json({ error: "The page of guri is off. Open /safe at this address to turn it on" }, 404) : await api(request, from);
    if (known && isName) response.headers.set("access-control-allow-origin", "*"); // any page can read the name, and nothing else
    // A worker answers for the server, also /safe. One that comes with guri is in the folder of its plugin and attends the page at /, and no other one can, nor from the route of a plugin.
    response.headers.delete("service-worker-allowed");
    if (isIncluded) response.headers.set("service-worker-allowed", "/");
    for (const [name, value] of Object.entries(HEADERS)) if (!response.headers.has(name)) response.headers.set(name, value);
    return response;
  }
  const server = listenAt(address, answer, proxies, failed);
  return { url: origins.at(-1), origins, stop: () => server.stop(true) };
}
