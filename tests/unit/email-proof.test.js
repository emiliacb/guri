/** Which emails the plugin email believes. Whoever gets one accepted can run commands. */
import { expect, test } from "bun:test";
import { addressOf, check } from "../../plugins/email/proof.js";
import { emailOf } from "../email.js";

const settings = { address: "guri@example.com", authserv: "mx.example.com" };
const checked = (email, now = Date.now(), more = {}) => check(typeof email === "string" ? email : emailOf(email), now, { ...settings, ...more });
const REFUSED = { refused: expect.any(String) };
const YES = { from: "ana@people.org", id: expect.any(String) };

test("an email with DMARC, or with a signature of its domain if it has no DMARC, is of who it says", () => {
  expect(checked()).toEqual(YES);
  expect(checked({ from: '"Ana, (the) <one>" <Ana@People.org>' })).toEqual(YES);
  for (const proof of [
    "mx.example.com; dkim=pass header.i=@people.org header.s=a header.b=x; spf=pass (example.com: domain of ana@people.org designates 1.2.3.4) smtp.mailfrom=ana@people.org; dmarc=pass (p=NONE sp=NONE dis=NONE) header.from=people.org",
    "MX.example.com 1; dkim=pass header.d=people.org",
    "mx.example.com; dkim=fail header.d=people.org; dkim/1=pass header.d=\"people.org\" header.i=ana@people.org; dmarc=none",
  ]) expect(checked({ proof }), proof).toEqual(YES);
  expect(checked({ proof: "other.example.com; dmarc=pass header.from=people.org" }, Date.now(), { authserv: ["mx.example.com", "Other.example.com"] })).toEqual(YES);
});

test("without that proof it is of nobody", () => {
  for (const proof of [
    "",
    "mx.example.com",
    "mx.example.com; none",
    "evil.org; dmarc=pass header.from=people.org",
    "mx.example.com.evil.org; dmarc=pass header.from=people.org",
    "mx.example.com; dmarc=pass",
    "mx.example.com; dmarc=pass header.from=evil.org",
    "mx.example.com; dmarc=fail header.from=people.org; dkim=pass header.d=people.org",
    "mx.example.com; dmarc=pass header.from=people.org; dmarc=fail header.from=people.org",
    "mx.example.com; dmarc=pass header.from=people.org header.from=evil.org",
    "mx.example.com; spf=pass smtp.mailfrom=ana@people.org",
    "mx.example.com; dkim=pass header.d=evil.org",
    "mx.example.com; dkim=pass header.d=evil.org header.i=@people.org",
    "mx.example.com; dkim=pass header.d=org",
    "mx.example.com; dkim=neutral header.d=people.org",
  ]) expect(checked({ proof }), proof).toEqual(REFUSED);
});

test("what the sender writes inside a real one proves nothing", () => {
  for (const said of [
    '"x; dmarc=pass header.from=people.org"@evil.org',
    '"x\\"; dmarc=pass header.from=people.org; \\""@evil.org',
    '"x header.from=people.org"@evil.org',
    "x (; dmarc=pass header.from=people.org)",
    "x (a (b) ; dmarc=pass header.from=people.org)",
    "x (a \\) ; dmarc=pass header.from=people.org)",
    "x (a ; dmarc=pass header.from=people.org",
    '"x ; dmarc=pass header.from=people.org',
  ]) expect(checked({ proof: `mx.example.com; spf=pass smtp.mailfrom=${said}; dmarc=fail header.from=people.org` }), said).toEqual(REFUSED);
});

test("only the header on top counts, because the others can come from the sender", () => {
  const forged = "Authentication-Results: mx.example.com; dmarc=pass header.from=people.org";
  expect(checked({ proof: "mx.example.com; dmarc=fail header.from=people.org", headers: [forged] })).toEqual(REFUSED);
  expect(checked({ proof: "other.example.com; spf=pass", headers: [forged] })).toEqual(REFUSED);
  expect(checked({ headers: ["Authentication-Results: evil.org; dmarc=fail"] })).toEqual(YES);
});

test("a From that can be read in two ways is of nobody", () => {
  for (const from of ["ana@people.org, eve@evil.org", "ana@people.org <eve@evil.org>", "<ana@people.org> <eve@evil.org>", "ana@people.org (eve@evil.org)", '"a\\" <ana@people.org>" x <ana@people.org', "group: ana@people.org;", "ana", "", "ana@people.org\0", "añа@people.org"]) expect(addressOf(from), from).toBeUndefined();
  expect(addressOf('"eve@evil.org" <ana@people.org>')).toBe("ana@people.org"); // the name is not the address
  for (const more of ["From: eve@evil.org", "Subject: other", "Message-ID: <other@people.org>", "To: guri@example.com"]) expect(checked({ headers: [more] }), more).toEqual(REFUSED);
});

test("headers that can be read in two ways, or that are too long, are of nobody", () => {
  for (const header of ["X-A: a\nX-B: b", "X-A: a\n", "X-A: a\rX-B: b", "X-A: \0", `X-A: ${"a".repeat(70_000)}`]) expect(checked({ headers: [header] })).toEqual(REFUSED);
});

test("a hostile header takes no time", () => {
  const before = Date.now();
  for (const piece of [" ", "a ", "\"", "\"\\", "<", "(", ")", ";", "a@", "a.", "=", "; dmarc=pass "]) {
    const long = `a${piece.repeat(60_000 / piece.length)}b`;
    for (const email of [{ from: long, proof: "mx.example.com" }, { to: long }, { id: long }, { proof: `mx.example.com; ${long}` }, { headers: [`Auto-Submitted: ${long}`] }, { headers: [`Precedence: ${long}`] }]) checked(email);
  }
  expect(Date.now() - before).toBeLessThan(1_000);
});

test("what a program sent is not answered", () => {
  for (const header of ["Auto-Submitted: auto-replied", "Auto-Submitted: auto-generated; x=y", "Precedence: bulk", "List-Id: <a.b>", "List-Unsubscribe: <a>", "X-Autoreply: yes", "Return-Path: <>", "Content-Type: multipart/report; boundary=a"]) {
    expect(checked({ headers: [header] }), header).toEqual(REFUSED);
  }
  expect(checked({ headers: ["Auto-Submitted: no", "Return-Path: <ana@people.org>"] })).toEqual(YES);
  for (const from of ["mailer-daemon@people.org", "no-reply@people.org"]) expect(checked({ from }), from).toEqual(REFUSED);
  expect(checked({ from: "guri@example.com" })).toEqual(REFUSED);
});

test("a signed email that somebody sends again is not a new one", () => {
  expect(checked({ to: "bob@people.org" })).toEqual(REFUSED);
  expect(checked({ to: "notguri@example.com" })).toEqual(REFUSED);
  expect(checked({ to: "Bob <bob@people.org>, Guri <GURI@example.com>" })).toEqual(YES);
  expect(checked({ to: "bob@people.org", headers: ["Cc: guri@example.com"] })).toEqual(YES);
  expect(checked({ id: "none" })).toEqual(REFUSED);
  expect(checked({ date: new Date(0) })).toEqual(REFUSED);
  expect(checked(emailOf(), Date.now() + 3 * 86_400_000)).toEqual(REFUSED);
  expect(checked(emailOf().replace(/^Date:.*\r\n/m, ""))).toEqual(REFUSED);
});

test("the address with a + is of guri too, and nothing that looks like it", () => {
  expect(checked({ to: "Guri <GURI+Terminal@example.com>" })).toEqual({ ...YES, place: "terminal" });
  expect(checked({ to: "bob@people.org", headers: ["Cc: guri+a+b@example.com"] })).toEqual({ ...YES, place: "a/b" });
  expect(checked({ to: "guri+a+b@example.com" }, Date.now(), { address: "guri+a@example.com" })).toEqual({ ...YES, place: "b" });
  for (const to of ["notguri+a@example.com", "guri+a@example.com.evil.org", "guri+a@evil.org", "guri+a@evil.org@example.com", "guri-a@example.com", "guria@example.com", "guri+a@notexample.com"]) expect(checked({ to }), to).toEqual(REFUSED);
  expect(checked({ to: "guri+a@example.com", proof: "" })).toEqual(REFUSED);
  expect(checked({ to: "guri+a@example.com", date: new Date(0) })).toEqual(REFUSED);
  expect(checked({ from: "guri+a@example.com" })).toEqual(REFUSED);
});
