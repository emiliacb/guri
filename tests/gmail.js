/**
 * A false Google on this computer: its page of access, its tokens, Gmail and Calendar, each with only what the plugin uses, and as strict as the real one
 * with the address, the codes and the scopes. While it is open every request to Google goes there, and one to any other place of Google fails.
 * What each test changes is in `fake`: `email` is the account that accepts, `leaves` the scopes that it leaves out, and `fails` answers instead of an API.
 */
import { newPort, provider, say } from "./setup.js";

export const CLIENT = { id: "123-abc.apps.googleusercontent.com", secret: "GOCSPX-THE-SECRET" };
const HOSTS = ["accounts.google.com", "oauth2.googleapis.com", "gmail.googleapis.com", "www.googleapis.com"];
const SCOPE = "https://www.googleapis.com/auth/";
const problem = (status, message, more) => Response.json({ error: { code: status, message, ...more } }, { status });
const wrong = (error, status = 400) => Response.json({ error, error_description: "SAID-BY-GOOGLE" }, { status });
const hashOf = (text) => new Bun.CryptoHasher("sha256").update(text).digest("base64url");

export function openGoogle(redirect) {
  const fake = { redirect, email: "emilia@example.com", leaves: [], asked: [], codes: new Map(), grants: new Map(), passes: new Map(), revoked: [], requests: [], mails: [], sent: [], drafts: [], events: [], zone: "America/Montevideo" };
  const nameOf = (what) => `${what}-${crypto.randomUUID()}`;

  /** The page of access, as somebody who accepts all but what `leaves` says. */
  function accept(query) {
    const given = Object.fromEntries(query);
    fake.asked.push(given);
    if (given.client_id !== CLIENT.id || given.redirect_uri !== fake.redirect) return new Response("redirect_uri_mismatch", { status: 400 });
    if (given.response_type !== "code" || given.code_challenge_method !== "S256") return new Response("invalid_request", { status: 400 });
    const back = new URL(given.redirect_uri);
    back.searchParams.set("state", given.state);
    if (fake.refuses) back.searchParams.set("error", "access_denied");
    else {
      const code = nameOf("CODE");
      fake.codes.set(code, { ...given, email: fake.email, scopes: given.scope.split(" ").filter((scope) => !fake.leaves.includes(scope.replace(SCOPE, ""))) });
      back.searchParams.set("code", code);
    }
    return new Response(null, { status: 302, headers: { location: back.href } });
  }

  function pass(refresh, { email, scopes }) {
    const token = nameOf("ACCESS");
    fake.passes.set(token, { refresh, email, scopes });
    return { access_token: token, expires_in: fake.seconds ?? 3599, token_type: "Bearer", scope: scopes.join(" ") };
  }

  function giveTokens(body) {
    if (body.client_id !== CLIENT.id || body.client_secret !== CLIENT.secret) return wrong("invalid_client", 401);
    if (body.grant_type === "refresh_token") {
      const grant = fake.grants.get(body.refresh_token);
      return grant ? Response.json(pass(body.refresh_token, grant)) : wrong("invalid_grant");
    }
    const asked = fake.codes.get(body.code);
    fake.codes.delete(body.code);
    if (!asked || body.redirect_uri !== asked.redirect_uri || hashOf(body.code_verifier) !== asked.code_challenge) return wrong("invalid_grant");
    const refresh = nameOf("REFRESH");
    const grant = { email: asked.email, scopes: asked.scopes };
    fake.grants.set(refresh, grant);
    const idToken = ["{}", JSON.stringify({ email: asked.email }), "x"].map((part) => Buffer.from(part).toString("base64url")).join(".");
    return Response.json({ ...pass(refresh, grant), id_token: idToken, ...(asked.access_type === "offline" && asked.prompt.includes("consent") && { refresh_token: refresh }) });
  }

  /** It ends all that the account gave, and not only one token. */
  function end(token) {
    if (fake.deaf) return new Response(null, { status: 503 });
    const { email } = fake.grants.get(token) ?? {};
    if (!email) return wrong("invalid_token");
    fake.revoked.push(email);
    for (const tokens of [fake.grants, fake.passes]) for (const [name, one] of tokens) if (one.email === email) tokens.delete(name);
    return Response.json({});
  }

  const without = ({ scopes }, ...names) => names.some((name) => scopes.includes(SCOPE + name)) ? undefined : problem(403, "Request had insufficient authentication scopes.");

  function gmail(method, path, query, body, pass) {
    const [, list, id] = path.split("/");
    if (method === "GET" && list === "messages") {
      if (without(pass, "gmail.readonly")) return without(pass, "gmail.readonly");
      const mine = fake.mails.filter(({ of = "emilia@example.com" }) => of === pass.email);
      const found = mine.find((mail) => mail.id === id);
      if (id) return found ? Response.json(query.get("format") === "metadata" ? { ...found, payload: { headers: found.payload.headers.filter(({ name }) => query.getAll("metadataHeaders").includes(name)) } } : found) : problem(404, "Requested entity was not found.");
      const matching = mine.filter(({ snippet }) => snippet.includes(query.get("q") ?? ""));
      const start = Number(query.get("pageToken") ?? 0);
      const end = start + Number(query.get("maxResults"));
      return Response.json({ messages: matching.slice(start, end).map((mail) => ({ id: mail.id, threadId: mail.threadId })), nextPageToken: matching[end] && String(end), resultSizeEstimate: matching.length });
    }
    if (method === "POST" && path === "/drafts") {
      if (without(pass, "gmail.compose")) return without(pass, "gmail.compose");
      const draft = { id: `r${fake.drafts.length + 1}`, of: pass.email, threadId: body.message.threadId, mail: Buffer.from(body.message.raw, "base64url").toString() };
      fake.drafts.push(draft);
      return Response.json({ id: draft.id, message: { id: "x" } });
    }
    if (method === "POST" && path === "/drafts/send") {
      const draft = fake.drafts.find((one) => one.id === body.id && one.of === pass.email);
      if (without(pass, "gmail.compose") ?? !draft) return without(pass, "gmail.compose") ?? problem(404, "Requested entity was not found.");
      fake.drafts.splice(fake.drafts.indexOf(draft), 1);
      fake.sent.push(draft);
      return Response.json({ id: "sent", threadId: "x" });
    }
    if (method === "POST" && path === "/messages/send") {
      if (without(pass, "gmail.send", "gmail.compose")) return without(pass, "gmail.send", "gmail.compose");
      fake.sent.push({ of: pass.email, threadId: body.threadId, mail: Buffer.from(body.raw, "base64url").toString() });
      return Response.json({ id: `s${fake.sent.length}`, threadId: "x" });
    }
    return problem(404, "Not Found");
  }

  const instant = ({ date, dateTime }) => Date.parse(date ?? dateTime);

  /** Only with what the plugin uses. The hours of the events of the tests have their offset. */
  function calendar(method, id, query, body, pass) {
    const no = method === "GET" ? without(pass, "calendar.events.owned", "calendar.events.owned.readonly") : without(pass, "calendar.events.owned");
    if (no) return no;
    const found = fake.events.find((one) => one.id === id);
    if (id && !found) return problem(404, "Not Found");
    if (method === "GET" && id) return Response.json(found);
    if (method === "GET") {
      if (query.get("fields") === "timeZone") return Response.json({ timeZone: fake.zone });
      const [min, max] = ["timeMin", "timeMax"].map((name) => query.get(name));
      if (![min, max].every((time) => /(Z|[+-]\d\d:\d\d)$/.test(time))) return problem(400, "Bad Request");
      return Response.json({ timeZone: fake.zone, items: fake.events.filter((one) => instant(one.end) > Date.parse(min) && instant(one.start) < Date.parse(max)) });
    }
    if (!["all", "none"].includes(query.get("sendUpdates"))) return problem(400, "Bad Request");
    const event = found ?? { id: `v${fake.events.length + 1}`, status: "confirmed" };
    const changes = Object.fromEntries(Object.entries(body).map(([name, value]) => [name, value?.date === null ? { dateTime: value.dateTime, timeZone: value.timeZone } : value?.dateTime === null ? { date: value.date } : value]));
    if (!found) fake.events.push(event);
    return Response.json(Object.assign(event, changes));
  }

  async function answer(request) {
    const url = new URL(request.url);
    const [, host, ...rest] = url.pathname.split("/");
    const path = `/${rest.join("/")}`;
    if (host === "accounts.google.com" && path === "/o/oauth2/v2/auth") return accept(url.searchParams);
    if (host === "oauth2.googleapis.com" && request.method === "POST") {
      const body = Object.fromEntries(new URLSearchParams(await request.text()));
      return path === "/token" ? giveTokens(body) : path === "/revoke" ? end(body.token) : problem(404, "Not Found");
    }
    const found = fake.passes.get(request.headers.get("authorization")?.replace("Bearer ", ""));
    const body = request.method === "GET" ? undefined : await request.json();
    fake.requests.push({ method: request.method, path, query: Object.fromEntries(url.searchParams), body });
    if (!found) return problem(401, "Invalid Credentials");
    if (fake.fails) return fake.fails();
    if (host === "gmail.googleapis.com") return gmail(request.method, path.replace("/gmail/v1/users/me", ""), url.searchParams, body, found);
    if (host === "www.googleapis.com" && path.startsWith("/calendar/v3/calendars/primary/events")) return calendar(request.method, path.split("/")[6], url.searchParams, body, found);
    return problem(404, "Not Found");
  }

  const port = newPort();
  const server = Bun.serve({ hostname: "127.0.0.1", port, fetch: answer });
  const real = globalThis.fetch;
  globalThis.fetch = (address, options) => {
    const url = new URL(address instanceof Request ? address.url : address);
    if (!/(^|\.)google(apis)?\.com$/.test(url.hostname)) return real(address, options);
    if (!HOSTS.includes(url.hostname)) throw new Error(`a test asked ${url.host}`);
    return real(`http://127.0.0.1:${port}/${url.hostname}${url.pathname}${url.search}`, options);
  };
  return Object.assign(fake, { close() {
    globalThis.fetch = real;
    server.stop(true);
  } });
}

/** A mail as Gmail has it. @param {Record<string, any>} more like its `parts`, or `of`, whose it is */
export function mailOf(id, { from = "Bo <bo@example.com>", subject = "Hello", text = "How are you?", headers = [], parts, ...more } = {}) {
  const dataOf = (written) => ({ data: Buffer.from(written).toString("base64url") });
  const all = [{ name: "From", value: from }, { name: "To", value: "emilia@example.com" }, { name: "Subject", value: subject }, { name: "Message-ID", value: `<${id}@example.com>` }, ...headers];
  const payload = parts ? { mimeType: "multipart/mixed", headers: all, body: {}, parts: parts.map(({ type, written, filename = "", charset = "utf-8" }) => ({ mimeType: type, filename, headers: [{ name: "Content-Type", value: `${type}; charset="${charset}"` }], body: filename ? { attachmentId: "x", size: 5 } : dataOf(written) })) } : { mimeType: "text/plain", filename: "", headers: all, body: dataOf(text) };
  return { id, threadId: `t${id}`, labelIds: ["INBOX", "UNREAD"], internalDate: String(Date.UTC(2027, 0, 5, 15)), snippet: text.slice(0, 100), payload, ...more };
}

/** A gateway that has the client of the false Google. */
export function useGoogle(guri) {
  guri.saveConfig(guri.config = { ...guri.config, plugins: { google: { client_id: CLIENT.id } } });
  guri.opened = guri.config;
  guri.keys["gmail-client-secret"] = CLIENT.secret;
  guri.readPaths();
  return openGoogle(`${guri.url}/google/callback`);
}

export const visit = async (url) => {
  const response = await fetch(url, { redirect: "manual" });
  return { status: response.status, to: response.headers.get("location"), text: await response.text(), policy: response.headers.get("content-security-policy") };
};
/** Follows a link as a browser does, up to the page that asks. */
export const goThrough = async (link) => visit((await visit((await visit(link)).to)).to);
export const yesIn = (link, { text }) => new URL(link).origin + text.match(/href="(.+?)"/)[1];

/** Connects the account of who asks, all the way. @returns what the last page says */
export async function connect(who, gives) {
  const { copy: link } = await who.ask("POST /google/account", gives);
  return visit(yesIn(link, await goThrough(link)));
}

/** What an agent gets when it uses a path, asked by a person in a channel. */
export async function use(guri, path, input = {}, channel = "@guri", person = "emilia") {
  provider.answers = [[["call", { path, input: JSON.stringify(input) }]], "done"];
  await say(guri, "@guri do it", channel, person);
  return provider.requests.at(-1).messages.at(-1).content[0].content;
}
