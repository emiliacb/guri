/**
 * The UI in the browser. It serves the page only on this computer, and passes what each tab says to the gateway through a
 * connection of its own. The page runs in the browser, so it is in page.js: there guri finds every function but the
 * one that opens the UI.
 *
 * Other pages and programs can reach this port, so nothing answers without the exact address, and nobody is logged in by
 * just being in this browser: the page has to send a token, which a cookie would give to any server on 127.0.0.1.
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";

const HOST = "127.0.0.1:4821";
const INDEX = "/plugins/wui/page.html";
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml" };
const HEADERS = {
  "content-security-policy": `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self' ws://${HOST}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
};
const MAX_BYTES = 32 * 1024 * 1024; // of an image, mostly
const MAX_DELAY = 30_000; // after many wrong passwords

/** The code of the page, by path. It throws if some has an error. */
function readFiles(plugins) {
  const paths = new Map([["/ui.js", join(plugins.root, "src", "ui.js")]]);
  for (const name of plugins.names()) {
    const folder = plugins.folderOf(name);
    for (const glob of ["*.{html,css,js}", "icons/*.svg"]) for (const file of new Bun.Glob(glob).scanSync(folder)) paths.set(`/plugins/${name}/${file}`, join(folder, file));
  }

  return new Map([...paths].map(([path, file]) => {
    const code = readFileSync(file, "utf8");
    if (path.endsWith(".js")) new Bun.Transpiler({ loader: "js" }).scan(code);
    return [path, code];
  }));
}

/**
 * @param {object} host what openUi() gives: url, attach, state and plugins
 * @returns {Promise<() => Promise<void>>} closes it
 */
export async function start({ url, attach, state, plugins }) {
  try {
    state.files = readFiles(plugins);
  } catch (error) {
    if (!state.files) throw error;
    console.error(`wui: ${error.message}. The page stays as it was`);
  }
  const { files } = state;
  state.accounts ??= new Map(); // who is logged in, by the token of their page
  state.failures ??= 0; // wrong passwords in a row, from anywhere

  /** @returns {Promise<object>} what the gateway needs to let that page in */
  async function accountOf({ token, name, password }, data) {
    if (token) {
      if (!state.accounts.has(token)) throw new Error("Log in again.");
      return state.accounts.get(token);
    }
    if (state.trying) throw new Error("Somebody else is logging in. Try again.");
    state.trying = true;
    data.trying = true;
    if (state.failures) await Bun.sleep(Math.min(MAX_DELAY, 500 * 2 ** state.failures));
    return { name, password };
  }

  /** The gateway answered to a login: the page gets a token to do it again. */
  function finishLogin(data, { output, error }) {
    const { token = crypto.randomUUID(), account } = data.login;
    data.login = undefined;
    if (data.trying) {
      data.trying = false;
      state.trying = false;
      state.failures = error ? state.failures + 1 : 0;
    }
    if (error) return {};
    data.person = output.person;
    state.accounts.set(token, account);
    return { output: { ...output, token } };
  }

  function saveImage(base64) {
    const path = join(tmpdir(), `guri-${crypto.randomUUID()}`);
    try {
      writeFileSync(path, Buffer.from(base64, "base64"), { mode: 0o600 });
      return attach(path);
    } finally { rmSync(path, { force: true }); }
  }

  function open(socket) {
    const { data } = socket;
    const gateway = new WebSocket(url);
    data.gateway = gateway;
    data.ready = new Promise((done) => { gateway.onopen = done; });
    gateway.onmessage = ({ data: text }) => {
      const message = data.login ? JSON.parse(text) : {};
      if (data.login && message.id === data.login.id) socket.send(JSON.stringify({ ...message, ...finishLogin(data, message) }));
      else socket.send(text);
    };
    gateway.onerror = () => {}; // it closes after an error
    gateway.onclose = () => socket.close();
  }

  async function receive(socket, text) {
    const { data } = socket;
    let id;
    try {
      const message = JSON.parse(text);
      const { path, input = {} } = message;
      id = message.id;
      await data.ready;
      if (path === "image/attach") {
        if (!data.person) return socket.close();
        return socket.send(JSON.stringify({ id, output: saveImage(input.data) }));
      }
      if (path === "session/close") return void state.accounts.delete(input.token);
      if (path === "session/open") {
        if (data.login || data.person) return socket.close();
        const account = await accountOf(input, data);
        data.login = { id, account, token: input.token };
        message.input = account;
      }
      data.gateway.send(JSON.stringify(message));
    } catch (error) {
      socket.send(JSON.stringify({ id, error: error.message }));
    }
  }

  function close({ data }) {
    if (data.trying) state.trying = false;
    data.gateway?.close();
  }

  const server = Bun.serve({
    hostname: "127.0.0.1", // by default it would be open to the network
    port: Number(HOST.split(":")[1]),
    fetch(request, bun) {
      const { pathname } = new URL(request.url);

      if (request.headers.get("host") !== HOST) return new Response(`Open http://${HOST}`, { status: 403 }); // another name that points here
      if (pathname === "/socket") {
        if (request.headers.get("origin") !== `http://${HOST}`) return new Response("Forbidden", { status: 403 });
        return bun.upgrade(request, { data: {} }) ? undefined : new Response("guri", { status: 426 });
      }
      const path = pathname === "/" ? INDEX : pathname;
      if (!files.has(path)) return new Response("Not found", { status: 404 });
      const caching = path.endsWith(".svg") ? { "cache-control": "max-age=3600" } : {}; // the sidebars are drawn again all the time, and the icons would blink
      return new Response(files.get(path), { headers: { ...HEADERS, ...caching, "content-type": TYPES[extname(path)] } });
    },
    websocket: { open, message: receive, close, idleTimeout: 0, maxPayloadLength: MAX_BYTES },
  });

  if (!state.told) console.log(`Open http://${HOST} in your browser. Leave this open.`);
  state.told = true;
  return () => server.stop(true);
}
