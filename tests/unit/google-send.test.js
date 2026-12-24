/** The mails that the agents write for a person, against a false Gmail. */
import { afterAll, expect, test } from "bun:test";
import { connect, mailOf, use, useGoogle } from "../gmail.js";
import { client, createGateway } from "../setup.js";

const guri = createGateway();
const fake = useGoogle(guri);
const emilia = await client(guri).login("emilia");
const [DRAFT, SEND] = ["POST /google/drafts", "POST /google/mail"];
afterAll(() => {
  fake.close();
  guri.close();
});
const HELLO = { to: "bo@example.com", subject: "Lunch", text: "On Friday?" };
/** @returns {{ heads: string[], text: string }} */
function parse({ mail }) {
  const [heads, body] = mail.split("\r\n\r\n");
  return { heads: heads.replace(/\r\n /g, " ").split("\r\n"), text: Buffer.from(body, "base64").toString() };
}

test("without the permission of the person nothing is written or sent", async () => {
  await connect(emilia);
  expect(await use(guri, DRAFT, HELLO)).toContain("emilia did not let the agents do this: write drafts");
  expect(await use(guri, SEND, HELLO)).toContain("emilia did not let the agents do this: send mail as me");
  await connect(emilia, { draft: true });
  expect(await use(guri, DRAFT, HELLO)).toBe("The draft r1 is in the Gmail of emilia. Nobody got it.");
  for (const input of [HELLO, { draft: "r1" }]) expect(await use(guri, SEND, input)).toContain("did not let the agents do this"); // Google would take it
  expect(await use(guri, DRAFT, { ...HELLO, answers: "a1" })).toContain("did not let the agents do this: read my mail");
  expect([fake.sent.length, fake.drafts.length]).toEqual([0, 1]);
});

test("a mail is sent as the person, in any language", async () => {
  await connect(emilia, { read: true, draft: true, send: true });
  const subject = "¿Mañana? 🥑 a long subject that goes on and on until it does not fit";
  expect(await use(guri, SEND, { to: "bo@example.com, ana@example.com", cc: ["eve@example.com"], subject, text: "Sí\nadiós" })).toContain("Sent from emilia@example.com to bo@example.com, ana@example.com, eve@example.com");
  const { heads, text } = parse(fake.sent.at(-1));
  expect(heads).toContain("From: emilia@example.com");
  expect(heads).toContain("To: bo@example.com, ana@example.com");
  expect(heads).toContain("Cc: eve@example.com");
  expect(text).toBe("Sí\r\nadiós");
  const words = heads.find((one) => one.startsWith("Subject: ")).slice(9).split(" ");
  expect(words.every((word) => word.length <= 75)).toBe(true);
  expect(words.map((word) => Buffer.from(word.slice(10, -2), "base64").toString()).join("")).toBe(subject);
});

test("a subject of only drawings fits in its lines", async () => {
  await use(guri, SEND, { ...HELLO, subject: "🥑".repeat(40) });
  const words = parse(fake.sent.at(-1)).heads.find((one) => one.startsWith("Subject: ")).slice(9).split(" ");
  expect(Math.max(...words.map(({ length }) => length))).toBeLessThanOrEqual(75);
});

test("nothing that is written can add a header or somebody else", async () => {
  await use(guri, SEND, { ...HELLO, subject: "Lunch\r\nBcc: eve@example.com\n\nhello" });
  expect(parse(fake.sent.at(-1)).heads).toContain("Subject: Lunch Bcc: eve@example.com hello");
  const { length } = fake.sent;
  for (const to of ["bo@example.com\r\nBcc: eve@example.com", "Bo <bo@example.com>", "bo", "", undefined]) expect(await use(guri, SEND, { ...HELLO, to })).toStartWith("Error: ");
  expect(await use(guri, SEND, { to: "bo@example.com", text: " " })).toContain("write its text");
  expect(fake.sent).toHaveLength(length);
});

test("an answer goes in the conversation of the other mail", async () => {
  fake.mails = [mailOf("a1", { subject: "Lunch", headers: [{ name: "References", value: "<a0@example.com>" }] })];
  await use(guri, SEND, { to: "bo@example.com", subject: "other", text: "yes", answers: "a1" });
  expect(fake.sent.at(-1).threadId).toBe("ta1");
  const { heads } = parse(fake.sent.at(-1));
  for (const head of ["Subject: Re: Lunch", "In-Reply-To: <a1@example.com>", "References: <a0@example.com> <a1@example.com>"]) expect(heads).toContain(head);
});

test("a draft is sent by its id and as it is", async () => {
  expect(await use(guri, SEND, { draft: "r1", text: "other" })).toContain("a draft is sent as it is");
  expect(await use(guri, SEND, { draft: "r1" })).toContain("The draft was sent from emilia@example.com");
  expect(parse(fake.sent.at(-1)).text).toBe("On Friday?");
  expect(await use(guri, SEND, { draft: "r1" })).toContain("there is nothing with that id");
});

test("a mail that may have been sent is not sent again", async () => {
  const { length } = fake.requests;
  fake.fails = () => new Response("", { status: 503 });
  expect(await use(guri, SEND, HELLO)).toContain("It may have been done: check it before you do it again");
  fake.fails = undefined;
  expect(fake.requests).toHaveLength(length + 1);
});
