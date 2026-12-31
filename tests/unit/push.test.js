/** What the gateway sends to the push service of a browser. Nothing here goes out: fetch is false. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { createECDH } from "node:crypto";
import { statSync } from "node:fs";
import { join } from "node:path";
import { Fatal } from "../../src/guri.js";
import { newFolder } from "../folders.js";
import { createReader } from "../push.js";
import "../setup.js";

const { encrypt, key, tell } = await import("../../plugins/wui/push.js"); // it needs "guri", which is there once setup.js is

const CHROME = "https://fcm.googleapis.com/fcm/send/secret-address";
const reader = createReader();
const { fetch } = globalThis;
let sent;
let answers;
let who;
beforeEach(() => {
  who = { dir: newFolder(), signal: new AbortController().signal };
  sent = [];
  answers = () => new Response(null, { status: 201 });
  globalThis.fetch = async (url, options) => { sent.push({ url, ...options }); return answers(); };
});
afterEach(() => { globalThis.fetch = fetch; });
const tellAt = (endpoint, more) => tell({ to: { endpoint, keys: reader.keys }, title: "ana wrote in #sales", name: "#sales", channel: 4, message: 9, ...more }, who);

test("it encrypts as the example of RFC 8291", () => {
  const mine = createECDH("prime256v1");
  mine.setPrivateKey(Buffer.from("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", "base64url"));
  const keys = { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" };
  const text = "When I grow up, I want to be a watermelon";
  const body = encrypt(text, keys, Buffer.from("DGv6ra1nlYgDCS1FRnbzlw", "base64url"), mine);
  expect(body.toString("base64url")).toBe("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
  expect(createReader("q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94").read(body)).toBe(text);
});

test("the browser reads who and where, and the service only an address and the signature of this gateway", async () => {
  expect(await tellAt(CHROME)).toEqual({});
  const [{ url, method, headers, body, redirect }] = sent;
  expect([url, method, redirect, headers["content-encoding"]]).toEqual([CHROME, "POST", "manual", "aes128gcm"]);
  expect(JSON.parse(reader.read(body))).toEqual({ title: "ana wrote in #sales", tag: "guri-4", renotify: true, icon: "/plugins/wui/icon.png", data: { address: "channels/sales", channel: 4, message: 9 } });
  expect(JSON.stringify(headers) + Buffer.from(body).toString("latin1")).not.toContain("sales");

  const [, claims, signature, from] = headers.authorization.match(/^vapid t=(\S+\.\S+)\.(\S+), k=(\S+)$/);
  expect(from).toBe(key({}, who).key);
  const publicKey = await crypto.subtle.importKey("raw", Buffer.from(from, "base64url"), { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"]);
  expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, publicKey, Buffer.from(signature, "base64url"), Buffer.from(claims))).toBe(true);
  const { aud, exp, sub } = JSON.parse(Buffer.from(claims.split(".")[1], "base64url"));
  expect([aud, sub.startsWith("https://"), exp > Date.now() / 1_000, exp < Date.now() / 1_000 + 24 * 3600]).toEqual(["https://fcm.googleapis.com", true, true, true]);
  expect(statSync(join(who.dir, "push.json")).mode & 0o777).toBe(0o600);
});

test("a name that is too long for a service goes without its address", async () => {
  await tellAt(CHROME, { name: `#${"語".repeat(1_000)}` });
  expect(sent[0].body.length).toBeLessThan(4_096);
  expect(JSON.parse(reader.read(sent[0].body)).data).toEqual({ address: "", channel: 4, message: 9 });
});

test("only the services of the browsers are called, whatever address a browser gives", async () => {
  for (const endpoint of [
    "http://fcm.googleapis.com/a", "https://127.0.0.1/a", "https://10.0.0.1/a", "https://localhost/a", "https://[::1]/a", "https://169.254.169.254/latest", "https://fcm.googleapis.com:8443/a",
    "https://fcm.googleapis.com.evil.com/a", "https://evil.com/fcm.googleapis.com", "https://fcm.googleapis.com@evil.com/a", "https://me@fcm.googleapis.com/a", "https://evilpush.apple.com/a",
    "https://fcm.google.com/a", "file:///etc/passwd", "nothing", undefined, 7,
  ]) expect([endpoint, await tellAt(endpoint)]).toEqual([endpoint, { gone: true }]);
  expect(await tell({ title: "a" }, who)).toEqual({ gone: true });
  expect(await tell({ to: { endpoint: CHROME, keys: { p256dh: "AAAA", auth: "AAAA" } }, title: "a" }, who)).toEqual({ gone: true });
  expect(await tellAt(CHROME, { title: undefined })).toEqual({}); // it only asks if it could
  expect(sent).toEqual([]);
  for (const endpoint of [CHROME, "https://jmt17.google.com/fcm/send/a", "https://updates.push.services.mozilla.com/wpush/v2/a", "https://web.push.apple.com/a", "https://wns2-by3p.notify.windows.com/w/a"]) expect([endpoint, await tellAt(endpoint)]).toEqual([endpoint, {}]);
  expect(sent).toHaveLength(5);
});

test("what the service answers says if it is over, if it is tried again, and nothing of the address", async () => {
  const outcome = (answer) => {
    answers = answer;
    return tellAt(CHROME).catch((error) => [error instanceof Fatal, error.message]);
  };
  const status = (status) => outcome(() => new Response(null, { status, headers: { location: "https://10.0.0.1/" } }));
  expect([await status(404), await status(410)]).toEqual([{ gone: true }, { gone: true }]);
  for (const [code, isFatal] of [[302, true], [400, true], [403, true], [413, true], [429, false], [500, false], [503, false]]) expect(await status(code)).toEqual([isFatal, `its push service answered ${code}`]);
  expect(await outcome(() => { throw new Error(`could not reach ${CHROME}`); })).toEqual([false, "its push service does not answer"]);
});
