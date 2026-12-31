/**
 * How another AI gets the token of a person, with OAuth 2.1: it sends them to a page of here, where they write their password, and that page sends the
 * browser back with a code, which only who began can change for the token. The AI says who it is with the address of a document that it publishes:
 * https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration
 */
import { createHash, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { Fatal, page } from "guri";

const CODE_MS = 60_000;
const READ_MS = 5_000;
const MAX_DOCUMENT = 64_000; // characters
const HERE = ["127.0.0.1", "localhost", "[::1]"];
const FIELDS = ["client_id", "redirect_uri", "response_type", "code_challenge", "code_challenge_method", "state"];

/** @type {Map<string, { token: string, client: string, redirect: string, challenge: string, until: number }>} what each code gives */
const codes = new Map();

export const resource = (_, { url }) => ({ resource: `${url}/mcp`, authorization_servers: [url] });
export const server = (_, { url }) => ({
  issuer: url, authorization_endpoint: `${url}/mcp/authorize`, token_endpoint: `${url}/mcp/token`,
  response_types_supported: ["code"], grant_types_supported: ["authorization_code"], code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"],
  client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true,
});

/** GET /mcp/address, which is the option of the settings and what its button does. */
export function address(_, { url }) {
  if (!url) return { options: [{ name: "address", type: "text", title: "Address", value: "None", help: "This guri only answers on its file. Write where it listens in Advanced of the settings" }] };
  const mine = `${url}/mcp`;
  const near = url.startsWith("https:") ? "" : ". Without https, only a program of this computer can use it";
  return {
    text: `Copied: ${mine}`, copy: mine,
    options: [{ name: "address", type: "action", title: "Address", help: `${mine}. In Claude, add it as a custom connector. In Claude Code: claude mcp add --transport http guri ${mine}${near}. Each AI that you let in is one of your Open sessions, where you log it out`, label: "Copy it", change: { path: "GET /mcp/address" } }],
  };
}

/** A program on the computer of the person listens on any port. */
function placeOf(address) {
  const place = URL.parse(address);
  if (place?.protocol === "http:" && HERE.includes(place.hostname)) place.port = "";
  else if (place?.protocol !== "https:") return undefined;
  return place;
}

/** Only by https and from a name. In the network of the gateway, one with a certificate for its name can get this GET, and nobody sees what it said. */
async function documentOf(client) {
  const from = URL.parse(client);
  if (from?.protocol !== "https:" || !from.hostname.includes(".") || isIP(from.hostname)) throw new Fatal("That AI does not say who it is in the way that guri knows.", 400);
  try {
    const response = await fetch(from, { redirect: "error", signal: AbortSignal.timeout(READ_MS) });
    let text = "";
    for await (const part of response.body.pipeThrough(new TextDecoderStream())) if ((text += part).length > MAX_DOCUMENT) throw new Error("too long");
    const document = JSON.parse(text);
    if (response.ok && document.client_id === client && Array.isArray(document.redirect_uris)) return document;
  } catch {}
  throw new Fatal(`${from.hostname} does not say who that AI is. Try again in a moment.`, 400);
}

/** Who asks. `host` is who gets the access: the name is only what it says of itself. */
async function clientOf({ client_id: client, redirect_uri: redirect, response_type: type, code_challenge: challenge, code_challenge_method: method }) {
  const { client_name: name, redirect_uris: known } = await documentOf(String(client));
  const place = placeOf(redirect);
  if (!place || !known.some((one) => placeOf(one)?.href === place.href)) throw new Fatal("That AI asks to be answered in a place that is not its own. Do not go on.", 400);
  if (type !== "code" || method !== "S256" || !challenge) throw new Fatal("That AI asks for access in a way that guri does not know.", 400);
  return { name: String(name ?? "An AI").replace(/[^\p{L}\p{N} ._-]/gu, "").trim().slice(0, 40) || "An AI", host: place.hostname };
}

const form = (input, { name, host }, wrong) => page(`${Bun.escapeHTML(name)} wants to act as you`, `<p>The access goes to <strong>${Bun.escapeHTML(host)}</strong>${HERE.includes(host) ? ", a program on the computer of this browser" : ""}. Go on only if you began this there.</p>
<p>It will read what you read, write in your name and give tasks to your agents, which can run commands. You can log it out in Open sessions of the settings.</p>
<form method="post" action="/mcp/authorize">${FIELDS.map((field) => `<input type="hidden" name="${field}" value="${Bun.escapeHTML(input[field] ?? "")}">`).join("")}
<p><label>Username<br><input name="name" autocomplete="username" autocapitalize="none" required value="${Bun.escapeHTML(input.name ?? "")}"></label></p>
<p><label>Password<br><input name="password" type="password" autocomplete="current-password" required></label></p>
${wrong ? `<p role="alert"><strong>${Bun.escapeHTML(wrong.message)}</strong></p>` : ""}<button>Let it in</button></form>`, { status: wrong?.status, action: "'self'" });
const refused = ({ message, status = 400 }) => page("It cannot connect", `<p>${Bun.escapeHTML(message)}</p>`, { status });

/** GET /mcp/authorize */
export const authorize = (input) => clientOf(input).then((client) => form(input, client), refused);

/** POST /mcp/authorize. It is a page and not a redirect, which the policy of a form would stop. */
export async function allow(input, { call, url }) {
  let client;
  try { client = await clientOf(input); } catch (error) { return refused(error); }
  try {
    const { token } = await call("login/grant", { name: input.name, password: input.password, device: `${client.name} (${client.host})` });
    for (const [code, { until }] of codes) if (until < Date.now()) codes.delete(code);
    const code = randomBytes(32).toString("base64url");
    codes.set(code, { token, client: input.client_id, redirect: input.redirect_uri, challenge: input.code_challenge, until: Date.now() + CODE_MS });
    const back = new URL(input.redirect_uri);
    for (const [name, value] of Object.entries({ code, state: input.state, iss: url })) if (value) back.searchParams.set(name, value);
    const place = Bun.escapeHTML(back.href);
    return page(`${Bun.escapeHTML(client.name)} is in`, `<meta http-equiv="refresh" content="0;url=${place}"><p><a href="${place}">Go back to it</a></p>`);
  } catch (error) { return form(input, client, error); }
}

/** POST /mcp/token */
export function token({ grant_type: type, code, code_verifier: verifier, client_id: client, redirect_uri: redirect }) {
  const no = (error) => Response.json({ error }, { status: 400 });
  if (type !== "authorization_code") return no("unsupported_grant_type");
  const given = codes.get(code);
  codes.delete(code); // right or wrong, it was used
  const isRight = given?.until > Date.now() && given.client === client && [undefined, given.redirect].includes(redirect) && given.challenge === createHash("sha256").update(String(verifier)).digest("base64url");
  return isRight ? { access_token: given.token, token_type: "Bearer" } : no("invalid_grant");
}
