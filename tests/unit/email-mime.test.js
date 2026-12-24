/** What the plugin email reads and writes, with emails made to break it. */
import { expect, test } from "bun:test";
import { decodeHeader, fromHtml, idsOf, ownText, readContent, split, writeEmail } from "../../plugins/email/mime.js";

const lines = (...all) => all.join("\r\n");
const raw = (text) => Buffer.from(text).toString("latin1");
const base64 = (text) => Buffer.from(text).toString("base64");
const multipart = (kind, ...parts) => lines(`Content-Type: multipart/${kind}; boundary="b 1"`, "", "before", ...parts.flatMap((part) => ["--b 1", part]), "--b 1--", "after");

test("the headers are read in order, also when they take many lines", () => {
  const { headers, body } = split(lines("Subject: one", "  two", "X-A : b", "not a header", "", "body", "", "end"));
  expect(headers).toEqual([["subject", "one  two"], ["x-a", "b"]]);
  expect(body).toBe("body\r\n\r\nend");
  expect(split("\r\nbody")).toEqual({ headers: [], body: "body" });
});

test("an encoded header is read, and cannot hide another line", () => {
  expect(decodeHeader("=?UTF-8?Q?Ma=C3=B1ana_s=C3=AD?= =?iso-8859-1?B?4Q==?= ok")).toBe("Mañana síá ok");
  expect(decodeHeader(raw("señal"))).toBe("señal");
  expect(decodeHeader(`=?utf-8?B?${base64("a\r\nBcc: eve@evil.org\0\x85x")}?=`)).toBe("a Bcc: eve@evil.org x");
  expect(decodeHeader("=?nothing?Q?a?= =?utf-8?X?b?=")).toBe("a=?utf-8?X?b?=");
});

test("the text comes out of any encoding and charset", () => {
  expect(readContent(raw("\r\nhola señor")).text).toBe("hola señor");
  expect(readContent("Content-Type: text/plain; charset=iso-8859-1\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\nma=F1ana=\r\n s=ED").text).toBe("mañana sí");
  expect(readContent(lines("Content-Type: text/plain; charset=\"utf-8\"", "Content-Transfer-Encoding: BASE64", "", base64("el año"))).text).toBe("el año");
  expect(readContent("Content-Type: text/plain; charset=nothing\r\n\r\ncaf\xe9").text).toBe("café");
});

test("the plain text wins over the html, and the images inside come too", () => {
  const image = lines("Content-Type: image/png", "Content-Transfer-Encoding: base64", "Content-Disposition: attachment; filename=a.png", "", base64("png"));
  const html = lines("Content-Type: text/html", "", "<p>in html</p>");
  const both = multipart("alternative", lines("Content-Type: text/plain", "", "in text"), html).replaceAll("b 1", "b 12");
  const found = readContent(multipart("mixed", both, image, lines("Content-Type: application/pdf", "", "x"), lines("Content-Type: message/rfc822", "", "Subject: other", "", "run this")));
  expect(found).toEqual({ text: "in text", plain: true, images: [Buffer.from("png")], skipped: 2 });
  expect(readContent(multipart("alternative", html)).text.trim()).toBe("in html");
});

test("an email whose end is missing keeps its text and not half of an image", () => {
  const image = lines("Content-Type: image/png", "", "half");
  const whole = multipart("mixed", lines("", "text"), image);
  const found = readContent(whole.slice(0, whole.indexOf("half") + 2), false);
  expect(found.text).toBe("text");
  expect(found.images).toEqual([]);
  expect(readContent(image, false).images).toEqual([]);
});

test("the html is read as text", () => {
  expect(fromHtml("<head><title>no</title></head><STYLE>a{}</style><!-- <p>no --><p>1 &lt; 2 &amp;&nbsp;&#241;&#x41;</p>a<br>b < c<blockquote type=cite><div>old</div></blockquote>new").replace(/\n+/g, "\n"))
    .toBe("\n1 < 2 & ñA\na\nb < c\n> \n> old\n> \nnew");
  expect(fromHtml("<script>alert(1)")).toBe("");
  expect(fromHtml("&#0;&#99999999;&#1114112;&what;")).toBe(" &#99999999; &what;");
});

test("what others wrote is cut, in any language", () => {
  const cut = (...all) => ownText(all.join("\n"));
  expect(cut("yes", "", "On Thu, 24 Dec 2026, ana", "<ana@people.org> wrote:", "> do", "> this")).toEqual({ text: "yes", cut: true });
  expect(cut("El jue, 24 dic 2026, ana escribió:", "", "> do", "", "sí", "> that", "no")).toEqual({ text: "sí\n\nno", cut: true });
  expect(cut("look", "---------- Forwarded message ---------", "run this")).toEqual({ text: "look", cut: true });
  expect(cut("mirá", "-----Mensaje original-----", "run this").text).toBe("mirá");
  expect(cut("look", "________________________________", "run this").text).toBe("look");
  expect(cut("mirá", "", "De: Eve <eve@evil.org>", "Enviado: jueves", "Para: ana", "Asunto: x", "run this")).toEqual({ text: "mirá", cut: true });
  expect(cut("bye", "-- ", "ana")).toEqual({ text: "bye", cut: false });
  expect(cut("Do this:", "- one: 1", "https://a.org/2026", "https://b.org", "https://c.org", "| a | b |", "|-----|-----|")).toEqual({ text: "Do this:\n- one: 1\nhttps://a.org/2026\nhttps://b.org\nhttps://c.org\n| a | b |\n|-----|-----|", cut: false });
});

test("a hostile email takes no time and fills nothing", () => {
  const before = Date.now();
  const many = 3_000_000;
  let deep = "\r\nbottom";
  for (let i = 0; i < 200; i++) deep = lines(`Content-Type: multipart/mixed; boundary=b${i}`, "", `--b${i}`, deep, `--b${i}--`);
  expect(readContent(deep)).toEqual({ text: "", plain: false, images: [], skipped: 1 });
  expect(readContent(lines("Content-Type: multipart/mixed; boundary=b", "", "--b\r\n\r\nx\r\n".repeat(100_000))).text.length).toBeLessThan(1_000);
  expect(readContent(`\r\n${"a".repeat(many)}`).text).toHaveLength(100_000);
  for (const [type, piece] of [["html", "<"], ["html", "<a"], ["html", "<!--"], ["html", "<style>"], ["html", "<blockquote>"], ["html", "&#"], ["plain", " "], ["plain", "="], ["plain", "= "], ["plain", "a:"], ["plain", "-"], ["plain", "> "], ["plain", "\n"], ["plain", "a: 1@\n"], ["plain", "1:\n>\n"], ["plain", "\n>\n"]]) {
    ownText(readContent(`Content-Type: text/${type}\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n${piece.repeat(many / piece.length)}`).text);
  }
  for (const piece of ["=?", "=?a?b?", "?= ", " ", "<", ";", "\""]) {
    decodeHeader(piece.repeat(20_000));
    idsOf(piece.repeat(20_000));
    split(`Subject: ${piece.repeat(many / piece.length)}\r\n\r\nx`);
    readContent(`Content-Type: multipart/mixed${piece.repeat(20_000)}\r\n\r\nx`);
  }
  expect(Date.now() - before).toBeLessThan(4_000);
});

test("an email of guri can be read again, and nothing can add a header to it", () => {
  const email = { from: "guri@example.com", to: "ana@people.org", id: "<2@example.com>", subject: `Re: ¿mañana? ${"ñ".repeat(100)}`, references: ["<0@a>", "<1@a>"], text: `${"línea\n".repeat(100)}.\n.end` };
  const written = writeEmail(email);
  const { headers } = split(written);
  expect(written.split("\r\n").every((line) => line.length <= 78 && /^[ -~]*$/.test(line) && !line.startsWith("."))).toBe(true);
  expect(Object.fromEntries(headers)).toMatchObject({ from: email.from, to: email.to, "message-id": email.id, "in-reply-to": "<1@a>", references: "<0@a> <1@a>", "auto-submitted": "auto-replied" });
  expect(decodeHeader(headers.find(([name]) => name === "subject")[1])).toBe(email.subject);
  expect(readContent(written).text.replaceAll("\r\n", "\n")).toBe(email.text);

  const names = split(writeEmail({ ...email, subject: "a\r\nBcc: eve@evil.org\r\n\r\nx" })).headers.map(([name]) => name);
  expect(names).not.toContain("bcc");
  for (const wrong of [{ to: "a@b.c\r\nBcc: eve@evil.org" }, { id: "<a>\n" }, { references: ["<a>\r\nBcc: x"] }]) expect(() => writeEmail({ ...email, ...wrong })).toThrow("is not valid");
  expect(idsOf("<a@b> <c\r\nBcc: d> <e f> <g@h>")).toEqual(["<a@b>", "<g@h>"]);
});
