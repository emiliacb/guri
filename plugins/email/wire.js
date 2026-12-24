/** A connection with a mail server, always with TLS and with its certificate checked: no setting changes that. */
import { readFileSync } from "node:fs";
import { connect } from "node:tls";

const WAIT_MS = 60_000;
const MAX_LINE = 1_000_000;

/**
 * @param {{ host: string, port: number, ca?: string, wait?: number }} server "ca" is a file with the authority that signs its certificate, instead of the ones that the system knows
 */
export async function openWire({ host, port, ca, wait = WAIT_MS }) {
  const socket = connect({ host, port, servername: host, rejectUnauthorized: true, minVersion: "TLSv1.2", ...(ca && { ca: readFileSync(ca, "utf8") }) });
  let rest = Buffer.alloc(0);
  let failed;
  let wake = () => {};
  let chunks = [];
  const fail = (error) => {
    failed ??= error;
    socket.destroy();
    wake();
  };
  socket.on("error", (error) => fail(new Error(`${host}: ${error.message}`)));
  socket.on("close", () => fail(new Error(`${host} closed the connection`)));
  socket.on("data", (chunk) => {
    chunks.push(chunk);
    wake();
  });

  /** Waits for something to be there, and not forever: a connection can die without saying it. */
  async function until(ready) {
    const timer = setTimeout(() => fail(new Error(`${host} does not answer`)), wait);
    try {
      while (!ready()) {
        if (failed) throw failed;
        await new Promise((done) => { wake = done; });
      }
    } finally { clearTimeout(timer); }
  }

  async function more() {
    await until(() => chunks.length);
    rest = Buffer.concat([rest, ...chunks]);
    chunks = [];
  }

  let ready = false;
  socket.once("secureConnect", () => {
    if (!socket.authorized) return fail(new Error(`the certificate of ${host} is not valid`));
    ready = true;
    wake();
  });
  await until(() => ready);

  return {
    /** @returns {Promise<string>} the next line, with one character for each byte */
    async line() {
      let end;
      while ((end = rest.indexOf("\r\n")) < 0) {
        if (rest.length > MAX_LINE) throw new Error(`${host} sent a line that does not end`);
        await more();
      }
      const line = rest.toString("latin1", 0, end);
      rest = rest.subarray(end + 2);
      return line;
    },
    /** @returns {Promise<string>} */
    async take(length) {
      const size = () => rest.length + chunks.reduce((sum, chunk) => sum + chunk.length, 0);
      while (size() < length) {
        const before = size();
        await until(() => size() > before);
      }
      if (rest.length < length) await more();
      const taken = rest.toString("latin1", 0, length);
      rest = rest.subarray(length);
      return taken;
    },
    send: (text) => void socket.write(text),
    close: () => fail(new Error("closed")),
  };
}
