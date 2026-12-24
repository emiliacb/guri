/** A mail server with a mailbox, IMAP and SMTP, only on this computer. Its certificate is made each time and only the tests trust it. */
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:tls";

/** @param {string} [host] the only one that the certificate is for */
export function createCertificate(host = "localhost") {
  const dir = mkdtempSync(join(tmpdir(), "guri-email-"));
  const [key, cert] = [join(dir, "key.pem"), join(dir, "cert.pem")];
  const { success, stderr } = Bun.spawnSync(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", `/CN=${host}`, "-addext", `subjectAltName=DNS:${host}`, "-keyout", key, "-out", cert]);
  if (!success) throw new Error(stderr.toString());
  return { ca: cert, key: readFileSync(key, "utf8"), cert: readFileSync(cert, "utf8") };
}

const internal = (at) => new Date(at).toUTCString().replace(/^\w+, (\d+) (\w+) (\d+) ([\d:]+) GMT$/, "$1-$2-$3 $4 +0000");

export async function openMail({ user = "guri@example.com", password = "email_test", certificate = createCertificate() } = {}) {
  const emails = []; // { uid, raw, at }
  const sent = []; // { from, to, raw }
  const commands = []; // the ones of IMAP, as they came
  const sockets = new Set();
  /** "bytes" is how many it sends at once, and "fail" gets each line and can return what to answer instead, or "close" to cut. */
  const server = { emails, sent, commands, validity: 7, next: 1, bytes: Infinity, logins: 0, fail: () => undefined, ca: certificate.ca };
  const token = Buffer.from(`\0${user}\0${password}`).toString("base64");

  server.deliver = (raw, at = Date.now()) => emails.push({ uid: server.next++, raw: raw.replace(/\r?\n/g, "\r\n"), at });

  /** @param {(line: string, write: (text: string) => void) => void} attend */
  const listen = async (greeting, begin) => {
    const listener = createServer({ key: certificate.key, cert: certificate.cert }, (socket) => {
      sockets.add(socket);
      let rest = "";
      const write = (text) => {
        for (let at = 0; at < text.length; at += server.bytes) socket.write(Buffer.from(text.slice(at, at + server.bytes), "latin1"));
      };
      const attend = begin(write);
      socket.on("error", () => {});
      socket.on("close", () => sockets.delete(socket));
      socket.on("data", (chunk) => {
        const lines = (rest + chunk.toString("latin1")).split("\r\n");
        rest = lines.pop();
        for (const line of lines) {
          const failed = server.fail(line);
          if (failed === "close") return socket.destroy();
          if (failed) write(failed);
          else attend(line);
        }
      });
      write(greeting);
    });
    listener.on("tlsClientError", () => {});
    await new Promise((done) => listener.listen(0, "127.0.0.1", done));
    return listener;
  };

  const imap = await listen("* OK ready\r\n", (write) => {
    let waiting;
    return (line) => {
      if (waiting) {
        const tag = waiting;
        waiting = undefined;
        if (line === token) server.logins++;
        return write(line === token ? `${tag} OK in\r\n` : `${tag} NO [AUTHENTICATIONFAILED] not ${line}\r\n`); // some say again what they got
      }
      commands.push(line);
      const [tag, ...words] = line.split(" ");
      const text = words.join(" ");
      const done = (answer = "") => write(`${answer}${tag} OK done\r\n`);
      if (text === "AUTHENTICATE PLAIN") {
        waiting = tag;
        return write("+ \r\n");
      }
      if (text.startsWith("EXAMINE ")) return done(`* ${emails.length} EXISTS\r\n* OK [UIDVALIDITY ${server.validity}] valid\r\n* OK [UIDNEXT ${server.next}] next\r\n`);
      if (text === "NOOP") return done();
      const [, from] = text.match(/^UID SEARCH UID (\d+):\*$/) ?? [];
      if (from) return done(`* SEARCH${emails.filter(({ uid }, i) => uid >= Number(from) || i === emails.length - 1).map(({ uid }) => ` ${uid}`).join("")}\r\n`);
      const [, day] = text.match(/^UID SEARCH SINCE (\d+-\w+-\d+)$/) ?? [];
      if (day) return done(`* SEARCH${emails.filter(({ at }) => at >= Date.parse(day.replaceAll("-", " "))).map(({ uid }) => ` ${uid}`).join("")}\r\n`);
      const [, uid, part, max] = text.match(/^UID FETCH (\d+) \(UID INTERNALDATE BODY\.PEEK\[(HEADER)?\]<0\.(\d+)>\)$/) ?? [];
      if (!uid) return write(`${tag} BAD what is that\r\n`);
      const email = emails.find((one) => one.uid === Number(uid));
      if (!email) return done();
      const raw = (part ? email.raw.slice(0, email.raw.indexOf("\r\n\r\n") + 4) : email.raw).slice(0, Number(max));
      done(`* 1 FETCH (UID ${uid} INTERNALDATE "${internal(email.at)}" BODY[${part ?? ""}]<0> {${raw.length}}\r\n${raw})\r\n`);
    };
  });

  const smtp = await listen("220 ready\r\n", (write) => {
    let email;
    return (line) => {
      if (email?.lines && line !== ".") return void email.lines.push(line);
      if (line === ".") {
        sent.push({ from: email.from, to: email.to, raw: email.lines.join("\r\n") });
        email = undefined;
        return write("250 taken\r\n");
      }
      if (line.startsWith("EHLO ")) return write("250-localhost\r\n250 AUTH PLAIN\r\n");
      if (line.startsWith("AUTH PLAIN ")) return write(line.endsWith(` ${token}`) ? "235 in\r\n" : `535 not ${line}\r\n`);
      if (line.startsWith("MAIL FROM:")) email = { from: line.slice(10), to: [] };
      if (line.startsWith("RCPT TO:")) email.to.push(line.slice(8));
      if (line === "DATA") {
        email.lines = [];
        return write("354 go on\r\n");
      }
      write("250 fine\r\n");
    };
  });

  server.settings = { address: user, imap: "localhost", imap_port: imap.address().port, smtp: "localhost", smtp_port: smtp.address().port, ca: certificate.ca, authserv: "mx.example.com" };
  server.cut = () => { for (const socket of sockets) socket.destroy(); };
  server.close = () => {
    server.cut();
    imap.close();
    smtp.close();
  };
  return server;
}

/** An email of ana that passed DMARC, as the server of the mailbox leaves it. */
export function emailOf({ from = "ana@people.org", to = "guri@example.com", id = `<${crypto.randomUUID()}@people.org>`, subject = "hello", text = "hello", date = new Date(), proof = `mx.example.com; dmarc=pass header.from=${from.split("@").at(-1).replace(">", "")}`, headers = [] } = {}) {
  return [
    ...(proof ? [`Authentication-Results: ${proof}`] : []), ...headers,
    `From: ${from}`, `To: ${to}`, `Subject: ${subject}`, `Date: ${date.toUTCString()}`, `Message-ID: ${id}`, "", text, "",
  ].join("\r\n");
}
