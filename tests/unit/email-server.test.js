/** The connections of the plugin email, against the server of tests/email.js. */
import { afterEach, expect, test } from "bun:test";
import "../../src/plugins.js"; // what the plugins import from guri
import { Fatal } from "../../src/guri.js";
import { createCertificate, emailOf, openMail } from "../email.js";

const { openFolder } = await import("../../plugins/email/imap.js");
const { sendEmail } = await import("../../plugins/email/smtp.js");
const KEY = "email_test";
let mail;
afterEach(() => mail.close());

const settingsOf = () => ({ user: "guri@example.com", folder: "guri", ...mail.settings });
const failure = (promise) => promise.then(() => { throw new Error("it did not fail"); }, (error) => error);

test("a folder is read by its numbers, without changing anything", async () => {
  mail = await openMail();
  mail.deliver(emailOf({ text: "old" }));
  const folder = await openFolder({ ...settingsOf(), folder: 'my "guri"' }, KEY);
  expect([folder.validity, folder.next]).toEqual([7, 2]);
  expect(await folder.after(1)).toEqual([]);
  const at = Date.parse("2026-12-04T08:09:10Z");
  mail.deliver(emailOf({ text: "one {5}" }), at);
  mail.deliver(emailOf({ text: "two" }));
  expect(await folder.after(1)).toEqual([2, 3]);

  expect(await folder.since(at)).toEqual([1, 2, 3]);

  mail.bytes = 1;
  expect(await folder.headers(2)).toEqual({ raw: expect.stringMatching(/^Authentication-Results: .*\r\n\r\n$/s), arrived: at });
  mail.bytes = Infinity;
  expect(await folder.whole(2)).toEqual({ raw: mail.emails[1].raw, arrived: at, whole: true });
  expect(await folder.whole(9)).toBeUndefined();
  folder.close();
  expect(mail.commands[1]).toBe('g2 EXAMINE "my \\"guri\\""');
  expect(mail.commands.join("\n")).not.toMatch(/SELECT|STORE|EXPUNGE|BODY\[/);
});

test("an email that is too big is read only until the limit, and more than that is not taken", async () => {
  mail = await openMail();
  mail.deliver(`${emailOf()}${"a".repeat(11_000_000)}`);
  const folder = await openFolder(settingsOf(), KEY);
  const { raw, whole } = await folder.whole(1);
  expect([raw.length, whole]).toEqual([10_000_000, false]);
  mail.fail = (line) => line.includes("FETCH") ? "* 1 FETCH (UID 1 BODY[] {99999999999}\r\n" : undefined;
  expect((await failure(folder.whole(1))).message).toContain("sent more than what it was asked for");
  folder.close();
});

test("a wrong password says how to change it, and neither it nor what was sent is in the error", async () => {
  mail = await openMail();
  const wrong = "wrong_secret";
  const encoded = Buffer.from(`\0guri@example.com\0${wrong}`).toString("base64");
  for (const error of [await failure(openFolder(settingsOf(), wrong)), await failure(sendEmail(settingsOf(), wrong, "ana@people.org", "x\r\n"))]) {
    expect(error.message).toContain("password");
    expect(error.message).toContain("--key");
    for (const secret of [wrong, encoded]) expect(Bun.inspect(error)).not.toContain(secret);
  }
  expect(await failure(openFolder(settingsOf(), wrong))).toBeInstanceOf(Fatal);
  mail.fail = (line) => line.startsWith("g1 ") ? "g1 NO [UNAVAILABLE] later\r\n" : undefined;
  expect(await failure(openFolder(settingsOf(), KEY))).not.toBeInstanceOf(Fatal);
  expect(mail.sent).toEqual([]);
});

test("a certificate that is not of the server, or that nobody knows, ends the connection before the password", async () => {
  mail = await openMail();
  const { ca, ...unknown } = settingsOf();
  expect(ca).toBeString();
  for (const settings of [unknown, { ...unknown, ca: createCertificate().ca }]) {
    await failure(openFolder(settings, KEY));
    await failure(sendEmail(settings, KEY, "ana@people.org", "x\r\n"));
  }
  expect(mail.commands).toEqual([]);
  mail.close();

  mail = await openMail({ certificate: createCertificate("other.example.com") });
  await failure(openFolder(settingsOf(), KEY));
  await failure(sendEmail(settingsOf(), KEY, "ana@people.org", "x\r\n"));
  expect(mail.commands).toEqual([]);
});

test("an email is sent to one person", async () => {
  mail = await openMail();
  await sendEmail(settingsOf(), KEY, "ana@people.org", "Subject: a\r\n\r\nb\r\n");
  expect(mail.sent).toEqual([{ from: "<guri@example.com>", to: ["<ana@people.org>"], raw: "Subject: a\r\n\r\nb" }]);
});

test("an email that may have been sent is not sent again, and one that was not is", async () => {
  mail = await openMail();
  const send = () => failure(sendEmail(settingsOf(), KEY, "ana@people.org", "Subject: a\r\n\r\nb\r\n"));
  mail.fail = (line) => line.startsWith("RCPT") ? "550 nobody there\r\n" : undefined;
  expect((await send()).message).toBe("email: localhost refused the address of the person: 550 nobody there");
  mail.fail = (line) => line === "DATA" ? "close" : undefined;
  expect(await send()).not.toBeInstanceOf(Fatal);
  mail.fail = (line) => line === "." ? "452 full\r\n" : undefined;
  expect(await send()).not.toBeInstanceOf(Fatal);
  mail.fail = (line) => line === "." ? "close" : undefined;
  const error = await send();
  expect(error).toBeInstanceOf(Fatal);
  expect(error.message).toContain("it may have been sent");
});

test("a server that goes away, or that does not answer, is an error", async () => {
  mail = await openMail();
  const folder = await openFolder(settingsOf(), KEY);
  const waiting = failure(folder.after(0));
  mail.cut();
  expect((await waiting).message).toMatch(/closed the connection|ECONNRESET/);
  await failure(folder.after(0));
  mail.fail = () => " ";
  expect((await failure(openFolder({ ...settingsOf(), wait: 200 }, KEY))).message).toBe("localhost does not answer");
});
