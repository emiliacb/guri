/** What Google says of who logs in, by one that is not Google, with everything that somebody could change in it. */
import { afterAll, beforeEach, expect, test } from "bun:test";
import { CLIENT, SECRET, createGoogle } from "../google.js";

const { addressFor, whoIs } = await import("../../plugins/oauth-google/google.js"); // it needs "guri", which is there once setup.js is
const google = createGoogle();
const { sign } = google;

/** The whole way: to Google with the address, and back with a code. */
async function go(more, secret = SECRET) {
  const settings = { client_id: CLIENT, issuer: google.url, ...more };
  const login = { redirect: "https://guri.example.com/back", state: "a state", nonce: crypto.randomUUID(), verifier: crypto.randomUUID() };
  const back = new URL(google.choose(await addressFor(settings, login)));
  return whoIs(settings, secret, back.searchParams.get("code"), login);
}
const refuses = (work, message) => expect(work).rejects.toMatchObject({ status: 403, message: expect.stringContaining(message) });

beforeEach(() => { Object.assign(google, { account: { sub: "1001", email: "emi@example.com" }, claims: {}, header: {}, sign }); });
afterAll(() => google.close());

test("it says the account, and its email only to show it", async () => {
  expect(await go()).toEqual({ account: "1001", label: "emi@example.com" });
  google.account = { sub: "1001", email: "a\x1b[2J\nb" };
  expect((await go()).label).toBe("a[2Jb");
});

test("a token that is not of Google, or not for this login, is worth nothing", async () => {
  const now = Math.floor(Date.now() / 1_000);
  const bad = [
    [{ claims: { aud: "another.apps.googleusercontent.com" } }, "for another program"],
    [{ claims: { aud: [CLIENT, "another"] } }, "for another program"],
    [{ claims: { azp: "another" } }, "for another program"],
    [{ claims: { exp: now - 120 } }, "too old"],
    [{ claims: { exp: undefined } }, "too old"],
    [{ claims: { nonce: "another" } }, "of another login"],
    [{ claims: { nonce: undefined } }, "of another login"],
    [{ claims: { iss: "https://evil.example.com" } }, "Google did not make it"],
    [{ claims: { iss: "accounts.google.com" } }, "Google did not make it"], // here Google is another one
    [{ claims: { sub: undefined } }, "whose it is"],
    [{ header: { alg: "none" }, sign: () => "" }, "not signed as Google does"],
    [{ header: { alg: "HS256" }, sign: (text) => new Bun.CryptoHasher("sha256", google.pair.publicKey.export({ format: "pem", type: "spki" })).update(text).digest("base64url") }, "not signed as Google does"],
    [{ header: { kid: "nobody" } }, "signature is not of Google"],
    [{ sign: () => "" }, "signature is not of Google"],
    [{ sign(text) { const { pair } = google; google.pair = google.stranger; try { return sign(text); } finally { google.pair = pair; } } }, "signature is not of Google"],
    [{ sign: (text) => sign(`${text}x`) }, "signature is not of Google"],
  ];
  for (const [change, message] of bad) {
    Object.assign(google, { claims: {}, header: {}, sign }, change);
    await refuses(go(), message);
  }
  Object.assign(google, { claims: { exp: now - 30 }, header: {}, sign }); // the clocks differ a little
  expect((await go()).account).toBe("1001");
});

test("the keys of Google are asked for again when it changes them, but not for each token that is false", async () => {
  const { pair, kid, keysRead } = google;
  const real = Date.now;
  Object.assign(google, { pair: google.stranger, kid: "two" });
  Date.now = () => real() + 61_000;
  try {
    expect((await go()).account).toBe("1001");
    google.header = { kid: "false" };
    for (let i = 0; i < 3; i++) await refuses(go(), "signature");
    expect(google.keysRead).toBe(keysRead + 1);
    Object.assign(google, { pair, kid, header: {} });
    Date.now = () => real() + 130_000;
    expect((await go()).account).toBe("1001");
  } finally { Date.now = real; }
});

test("only the accounts of a domain, by what Google signed", async () => {
  const domain = ["Example.com", "example.org"];
  await refuses(go({ domain }), "only the accounts of example.com, example.org");
  google.claims = { hd: "evil.com" };
  await refuses(go({ domain }), "only the accounts of");
  google.claims = { hd: "example.com" };
  expect((await go({ domain })).account).toBe("1001");
});

test("a wrong secret says what to do, and nothing that fails says the secret", async () => {
  const error = await go({}, "a-wrong-one").catch((one) => one);
  expect(error.message).toContain("Google does not know this client ID");
  expect(error.message).not.toContain("a-wrong-one");
});
