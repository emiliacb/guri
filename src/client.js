/** The connection with a gateway, which is all that a UI made from scratch needs. The browser loads this file, so it cannot use anything of Bun. */

const SILENT_MS = 45_000; // a stream that says nothing for this long is dead: the gateway says something every 15 s

const ROWS = ["channel", "agent", "work", "view"]; // the events that are a row

/**
 * Makes whole what comes in GET /events. A row that was sent before has only what changed in it, and in `without` the fields that it does not have anymore.
 * @returns {(event: string, data: any) => any} for only one stream, because it keeps the rows of it
 */
export function createJoin() {
  const known = Object.fromEntries(ROWS.map((name) => [name, new Map()]));
  return (event, data) => {
    const rows = known[event];
    if (!rows) return data;
    if (data.gone) {
      rows.delete(data.id);
      return data;
    }
    const { without = [], ...changed } = data;
    const row = { ...rows.get(data.id), ...changed };
    for (const field of without) delete row[field];
    rows.set(data.id, row);
    return row;
  };
}

/** Whether nobody in the middle can read a password that goes there: by https, or without leaving this computer. */
export const isSafe = (address) => {
  const { protocol, hostname } = new URL(address);
  return protocol === "https:" || /^(localhost|.+\.localhost|127(\.\d+){3}|\[::1\])$/.test(hostname);
};
/** Where the gateway of an address is, as connect() takes it. An address is an origin, or the path of the file of a gateway of this computer. */
export const whereOf = (address) => address.startsWith("/") ? { url: "http://guri", unix: address } : { url: address };
const HERE = "This computer";
/** What a gateway without a name of its own is called. */
export function nameFor(address) {
  const { host, hostname } = new URL(whereOf(address).url);
  return address.startsWith("/") || /^(localhost|127(\.\d+){3}|\[::1\])$/.test(hostname) ? HERE : host;
}
export const NAME_CHARS = 60;
/** What a gateway calls itself, on one line, or nothing. It is text of somebody else, so it cannot have what a terminal obeys or what turns the letters around it. */
export const ownName = (name) => (typeof name === "string" && name.replace(/[\s\x00-\x1f\x7f-\x9f\u{200e}\u{200f}\u{202a}-\u{202e}\u{2066}-\u{2069}]+/gu, " ").trim().slice(0, NAME_CHARS)) || undefined;
/** The workspaces as a person reads them: the ones with the same name have their host too, or their port on this computer. It is not to be saved, because one of them can go. */
export function tellApart(list) {
  const named = Object.groupBy(list, ({ name }) => name);
  return list.map((one) => {
    if (named[one.name].length < 2) return one;
    const { host, port } = new URL(whereOf(one.address).url);
    return { ...one, name: `${one.name} ${nameFor(one.address) === HERE ? port : host}`.trim() };
  });
}
/** Whether there is no network to reach an address with. The gateway of this same computer needs none. */
export const isOffline = (address) => navigator.onLine === false && nameFor(address) !== HERE;
const OFFLINE = "You have no internet connection";
/** What a person reads when something failed there. A screen that waits for it to work marks any error as `away`, and what the gateway did answer is still said. */
export const problemAt = (name, error) => error.offline ? OFFLINE : error.away && !error.answered ? `${name.replace(HERE, "guri on this computer")} does not answer` : error.message;
/** What a screen says while its gateway does not answer. When `app.link` is "lost" it offers app.retry(). @param {string} name the one of the gateway */
export const linkText = ({ link, isOffline }, name) => isOffline() ? OFFLINE : ({ again: "Connecting again…", lost: problemAt(name, { away: true }) })[link] ?? "";
export const UNSAFE = "goes without https, so anybody on the way could read the passwords. Put a server with https in front, like Caddy or tailscale serve";

/**
 * A gateway, as a screen or a script reaches it: the other end of server.js.
 * @param {{ url?: string, unix?: string, failed?: (where: string, error: any) => void }} [where] its address, which is the one of this page if there is none, or its file when it is on this computer, and what a screen does with an error of its own while it hears
 */
export function connect({ unix, url = unix ? "http://guri" : "", failed = console.error } = {}) {
  let stream; // what stops the one that is open
  let ahead = 0; // milliseconds that the clock of this screen goes before the one of the gateway
  const isCut = () => isOffline(unix ?? (url || location.origin));

  /** Without `timeout`, because Bun cuts at five minutes and a program that a plugin asks for can take more. */
  async function request(method, path, body, more = {}) {
    try {
      return await fetch(url + path, { unix, method, body, timeout: false, ...more, headers: { ...(gateway.token && { authorization: `Bearer ${gateway.token}` }), ...more.headers } });
    } catch (error) {
      // On another computer nothing here says why: a name that does not exist, or a certificate that is not trusted.
      const why = url && !unix ? `could not reach the gateway at ${url}: ${error.message}` : "the gateway is not running. Open it in another terminal: guri gateway";
      throw Object.assign(new Error(method === "POST" && path === "/messages" ? "the gateway did not answer. Check if your last message arrived" : why), { away: true, offline: isCut() });
    }
  }
  /** Throws what the gateway says that went wrong, with its `status`. */
  async function checked(response) {
    if (response.ok) return response;
    const { status } = response;
    const { error, ...more } = await response.json().catch(() => ({}));
    throw Object.assign(new Error(error ?? `the gateway answered ${status}`), { ...more, status, answered: Boolean(error), away: !error && status >= 500 }); // without the words of guri it is a proxy whose gateway is not there
  }

  const gateway = {
    /** @type {string | undefined} the one of the session, which POST /sessions gives and goes in every request after it. Never in an address */
    token: undefined,
    /**
     * @param {string} route like "PATCH /channels/:channel". What it names with a colon is taken from the input
     * @param {Record<string, any>} [input] the rest goes in the address of a GET, and in the body of the others
     */
    async call(route, input) {
      const output = await (await gateway.ask(route, input)).json();
      if (route === "POST /sessions") gateway.token = output.token;
      return output;
    },
    /** The file that a route answers. It has no type, so a browser never opens it as a page. @returns {Promise<{ name: string, blob: Blob }>} */
    async download(route, input) {
      const response = await gateway.ask(route, input);
      const [, name] = response.headers.get("content-disposition")?.match(/filename\*=UTF-8''([^;]+)/) ?? [];
      return { name: name ? decodeURIComponent(name) : "file", blob: new Blob([await response.arrayBuffer()]) };
    },
    /** What a route answers, as it comes. It throws what went wrong. */
    async ask(route, input = {}) {
      const [method, pattern] = route.split(" ");
      const rest = { ...input };
      const path = pattern.replace(/:(\w+)/g, (_, name) => {
        const value = rest[name];
        delete rest[name];
        return value === undefined ? ":" : encodeURIComponent(value); // a value is encoded, so it is never one
      });
      const query = new URLSearchParams(Object.entries(rest).filter(([, value]) => value !== undefined)).toString();
      return checked(await request(method, method === "GET" && query ? `${path}?${query}` : path, method === "GET" ? undefined : JSON.stringify(rest)));
    },
    /**
     * Opens GET /events. It throws if the gateway does not give it.
     * @param {(event: string, data: any, id?: number) => void} onEvent
     * @param {number | string} [after] the id of the last message that arrived, for what was missed since. With a colon and its `at`, `hello` says in `other` if the data is another one
     * @returns {Promise<{ cut: Promise<void> }>} once it is open, with what ends when it is cut
     */
    async listen(onEvent, after) {
      const stop = new AbortController();
      const given = await request("GET", "/events", undefined, { signal: stop.signal, headers: after === undefined ? {} : { "last-event-id": String(after) } });
      if (given.status === 401) gateway.token = undefined; // with one that is closed the gateway does not answer, not even to the next login
      const response = await checked(given);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let pending = "";
      const join = createJoin();
      let silent;

      stream = stop;
      const read = async () => {
        for (;;) {
          clearTimeout(silent);
          silent = setTimeout(() => stop.abort(), SILENT_MS);
          const { value, done } = await reader.read().catch(() => ({ done: true })); // it was cut
          if (done) break;
          const parts = (pending + decoder.decode(value, { stream: true })).split("\n\n");
          pending = parts.pop();
          for (const part of parts) {
            try {
              const { event, data, id } = Object.fromEntries(part.split("\n").filter((line) => !line.startsWith(":")).map((line) => [line.slice(0, line.indexOf(":")), line.slice(line.indexOf(":") + 2)]));
              if (!event) continue;
              const row = join(event, JSON.parse(data));
              if (event === "hello") ahead = Date.now() - row.now;
              onEvent(event, row, id && Number(id));
            } catch (error) { failed("an event of the gateway", error); }
          }
        }
        clearTimeout(silent);
      };
      return { cut: read() };
    },
    /** The time in the gateway, to compare with the ones that it gives. */
    now: () => Date.now() - ahead,
    isOffline: isCut,
    close: () => stream?.abort(),
  };
  return gateway;
}
