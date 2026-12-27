/** A Google that is not Google: the same protocol, on a port of this computer, with accounts that do not exist. */
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createData } from "./setup.js";

export const CLIENT = "guri-test.apps.googleusercontent.com";
export const SECRET = "secret-of-the-client-for-tests";

const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const makeKey = () => generateKeyPairSync("rsa", { modulusLength: 2048 });

/**
 * @returns it answers as `account` to whoever comes. `claims` and `header` change what the next tokens say, `sign` how they are signed, and `asked` has what was asked for
 */
export function createGoogle() {
  const codes = new Map(); // what each one is for
  const pair = makeKey();
  const google = {
    account: { sub: "1001", email: "emi@example.com" }, claims: {}, header: {}, asked: [], denies: false, kid: "one", pair, stranger: makeKey(), keysRead: 0,
    /** What the person does in the browser: choose the account. @returns {string} where Google sends them back */
    choose(url) {
      const params = Object.fromEntries(new URL(url).searchParams);
      const code = `code-${crypto.randomUUID()}`;
      codes.set(code, { ...params, account: google.account });
      google.asked.push(params);
      const back = new URL(params.redirect_uri);
      for (const [name, value] of Object.entries({ state: params.state, ...(google.denies ? { error: "access_denied" } : { code, scope: "openid email" }) })) back.searchParams.set(name, value);
      return back.href;
    },
    sign: (text) => sign("RSA-SHA256", Buffer.from(text), google.pair.privateKey).toString("base64url"),
    token({ client_id, nonce, account }) {
      const now = Math.floor(Date.now() / 1_000);
      const text = `${encode({ alg: "RS256", kid: google.kid, typ: "JWT", ...google.header })}.${encode({ iss: google.url, aud: client_id, azp: client_id, iat: now, exp: now + 3_600, nonce, email_verified: true, ...account, ...google.claims })}`;
      return `${text}.${google.sign(text)}`;
    },
  };

  async function exchange(request) {
    const given = Object.fromEntries(new URLSearchParams(await request.text()));
    const known = codes.get(given.code);
    const wrong = (error) => Response.json({ error, error_description: `with ${given.client_secret}` }, { status: 400 });
    google.asked.push(given);
    if (given.client_id !== CLIENT || given.client_secret !== SECRET) return wrong("invalid_client");
    codes.delete(given.code);
    if (!known || known.client_id !== given.client_id || createHash("sha256").update(given.code_verifier ?? "").digest("base64url") !== known.code_challenge) return wrong("invalid_grant");
    if (known.redirect_uri !== given.redirect_uri) return wrong("redirect_uri_mismatch");
    return Response.json({ access_token: "not used", expires_in: 3_599, token_type: "Bearer", scope: known.scope, id_token: google.token(known) });
  }

  const server = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/.well-known/openid-configuration") return Response.json({ issuer: google.url, authorization_endpoint: `${google.url}/auth`, token_endpoint: `${google.url}/token`, jwks_uri: `${google.url}/keys` });
      if (pathname === "/keys") {
        google.keysRead++;
        return Response.json({ keys: [{ ...google.pair.publicKey.export({ format: "jwk" }), kid: google.kid, use: "sig", alg: "RS256" }] });
      }
      if (pathname === "/token") return exchange(request);
      if (pathname === "/auth") return new Response(`<!doctype html><title>Choose an account</title><a id="choose" href="${google.choose(request.url).replaceAll("&", "&amp;")}">${google.account.email}</a>`, { headers: { "content-type": "text/html" } });
      return new Response("", { status: 404 });
    },
  });
  google.url = `http://127.0.0.1:${server.port}`;
  google.close = () => server.stop(true);
  return google;
}

/** The data of a guri that believes that Google, or that has nothing of it if `more` is null. */
export function dataWith(google, more = {}, config = {}) {
  const dir = createData();
  writeFileSync(join(dir, "config.json"), JSON.stringify({ defaults: { bots: ["guri"] }, plugins: more ? { "oauth-google": { client_id: CLIENT, issuer: google.url, ...more } } : undefined, server: config }));
  return dir;
}
