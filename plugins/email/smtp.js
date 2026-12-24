/** Sends one email by SMTP, to one person. */
import { Fatal, cut } from "guri";
import { openWire } from "./wire.js";

/**
 * @param {{ smtp: string, smtp_port: number, ca?: string, user: string, address: string }} settings
 * @param {string} key the password
 * @param {string} to
 * @param {string} email as writeEmail() returns it
 * It throws a Fatal if sending it again is useless, or could make two.
 */
export async function sendEmail({ smtp, smtp_port: port, ca, user, address }, key, to, email) {
  const wire = await openWire({ host: smtp, port, ca });

  /** @param {string} what it is doing, for the error, which never has what was sent, or what the server says of a password */
  async function expect(code, what) {
    let line;
    do line = await wire.line(); while (line[3] === "-");
    if (Number(line.slice(0, 3)) === code) return;
    const password = what === "the password"; // with another one it can still be sent
    const text = `email: ${smtp} refused ${what}${password ? ". Open the gateway again with --key to change it" : `: ${cut(line, 200)}`}`;
    throw Object.assign(new (line[0] === "5" && !password ? Fatal : Error)(text), { refused: true });
  }
  const say = (text, code, what) => {
    wire.send(`${text}\r\n`);
    return expect(code, what);
  };

  try {
    await expect(220, "the connection");
    await say("EHLO [127.0.0.1]", 250, "the greeting");
    await say(`AUTH PLAIN ${Buffer.from(`\0${user}\0${key}`).toString("base64")}`, 235, "the password");
    await say(`MAIL FROM:<${address}>`, 250, "the sender");
    await say(`RCPT TO:<${to}>`, 250, "the address of the person");
    await say("DATA", 354, "the email");
    try {
      await say(`${email}.`, 250, "the email");
    } catch (error) { throw error.refused ? error : new Fatal(`email: it may have been sent, so guri does not send it again: ${error.message}`); }
  } finally { wire.close(); }
}
