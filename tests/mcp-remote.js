/**
 * A fake MCP server on the network, with nothing of the SDK. It speaks the protocol from before 2026, with a session. What each test changes
 * is in `fake`: `first` answers the first question of the new protocol, `modern` speaks it, `oauth` asks for a login, which it gives itself, `sse` answers as a stream, `key` is what the header has to have, `flood` answers with too much, `hang` never, and `redirect` with another address.
 */
import { newPort } from "./setup.js";

const reply = (id, result, session) => Response.json({ jsonrpc: "2.0", id, result }, { headers: session ? { "mcp-session-id": session } : {} });
export const CACHED = { resultType: "complete", ttlMs: 60_000, cacheScope: "private" };
const TOOL = { name: "echo", description: "It says the same", inputSchema: { type: "object", properties: { said: { type: "string" } } } };

export function openRemote() {
  const fake = { requests: [], sessions: new Set(), closed: [], clients: [], tokens: new Set(), refreshes: [], codes: new Map() };
  const giveTokens = () => {
    const [access_token, refresh_token] = ["ACCESS", "REFRESH"].map((name) => `${name}-${crypto.randomUUID()}`);
    fake.tokens.add(access_token);
    fake.refresh = refresh_token;
    return Response.json({ access_token, refresh_token, token_type: "Bearer", expires_in: 3600 });
  };

  /** The server that gives the logins, with only what a client has to do right. */
  async function authorize(request, { pathname, searchParams, origin }) {
    if (pathname === "/.well-known/oauth-protected-resource/mcp") return Response.json({ resource: `${origin}/mcp`, authorization_servers: [origin] });
    if (pathname === "/.well-known/oauth-authorization-server") {
      return Response.json({ issuer: origin, authorization_endpoint: `${origin}/authorize`, token_endpoint: `${origin}/token`, registration_endpoint: fake.closedToOthers ? undefined : `${origin}/register`, response_types_supported: ["code"], code_challenge_methods_supported: ["S256"], authorization_response_iss_parameter_supported: true });
    }
    if (pathname === "/register" && !fake.closedToOthers) {
      const client = { ...await request.json(), client_id: `client-${fake.clients.length}`, client_secret: "CLIENT-SECRET" };
      fake.clients.push(client);
      return Response.json(client, { status: 201 });
    }
    if (pathname === "/authorize") {
      const code = crypto.randomUUID();
      fake.codes.set(code, searchParams.get("code_challenge"));
      const back = new URL(searchParams.get("redirect_uri"));
      for (const [name, value] of Object.entries({ code, state: searchParams.get("state"), iss: fake.issuer ?? origin })) back.searchParams.set(name, value);
      return new Response(null, { status: 302, headers: { location: back.href } });
    }
    if (pathname !== "/token") return new Response(null, { status: 404 });
    const body = new URLSearchParams(await request.text());
    if (body.get("grant_type") === "refresh_token") {
      fake.refreshes.push(body.get("refresh_token"));
      return body.get("refresh_token") === fake.refresh ? giveTokens() : Response.json({ error: "invalid_grant" }, { status: 400 });
    }
    const challenge = fake.codes.get(body.get("code"));
    fake.codes.delete(body.get("code"));
    const right = challenge && challenge === new Bun.CryptoHasher("sha256").update(body.get("code_verifier")).digest("base64url");
    return right ? giveTokens() : Response.json({ error: "invalid_grant" }, { status: 400 });
  }

  async function answer(request) {
    const url = new URL(request.url);
    const { pathname } = url;
    const session = request.headers.get("mcp-session-id");
    fake.requests.push({ method: request.method, pathname, headers: Object.fromEntries(request.headers) });
    if (fake.redirect) return new Response(null, { status: 307, headers: { location: fake.redirect } });
    if (fake.key && request.headers.get(fake.header ?? "authorization") !== fake.key) return new Response(`wrong key ${request.headers.get("authorization")}`, { status: 401 });
    if (pathname !== "/mcp") return authorize(request, url);
    if (fake.oauth && !fake.tokens.has(request.headers.get("authorization")?.replace("Bearer ", ""))) return new Response(null, { status: 401, headers: { "www-authenticate": `Bearer resource_metadata="${url.origin}/.well-known/oauth-protected-resource/mcp"` } });
    if (request.method === "DELETE") {
      fake.sessions.delete(session);
      fake.closed.push(session);
      return new Response(null, { status: 204 });
    }
    if (request.method !== "POST") return new Response(null, { status: 405 });
    const { id, method, params } = await request.json();
    if (method === "initialize") {
      const next = crypto.randomUUID();
      fake.sessions.add(next);
      return reply(id, { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fake", version: "1" } }, next);
    }
    if (method === "server/discover" && fake.first) return fake.first(id);
    if (fake.modern && method === "tools/list") return reply(id, { ...CACHED, tools: [TOOL] });
    if (fake.modern) return reply(id, { ...CACHED, content: [{ type: "text", text: `you said ${params.arguments.said}` }] });
    if (method === "server/discover") return Response.json({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } });
    if (!fake.sessions.has(session)) return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Session not found" } }, { status: 404 });
    if (id === undefined) return new Response(null, { status: 202 });
    if (method === "tools/list") return reply(id, { tools: [TOOL] });
    if (fake.hang) return new Promise(() => {});
    const result = { content: [{ type: "text", text: fake.flood ? "x".repeat(11 * 1024 * 1024) : `you said ${params.arguments.said}` }] };
    return fake.sse ? new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id, result })}\n\n`, { headers: { "content-type": "text/event-stream" } }) : reply(id, result);
  }

  const port = newPort();
  let server = Bun.serve({ hostname: "127.0.0.1", port, fetch: answer });
  return Object.assign(fake, {
    url: `http://127.0.0.1:${port}/mcp`,
    close: () => server.stop(true),
    open: () => { server = Bun.serve({ hostname: "127.0.0.1", port, fetch: answer }); },
  });
}
