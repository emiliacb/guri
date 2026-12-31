/**
 * An MCP server on the gateway, so another AI talks here as the person who let it in: https://modelcontextprotocol.io/specification/2026-07-28
 * Nothing is kept between two requests. The token of each one is of a session that only reaches this plugin, as login.js gets it.
 */
import { Fatal } from "guri";
import { TOOLS } from "./tools.js";

export { address, allow, authorize, resource, server, token } from "./login.js";

const NOW = "2026-07-28";
const BEFORE = "2025-11-25"; // it begins with initialize, and some connections of Claude only know that
const BEAT_MS = 10_000; // a client, or a proxy in the middle, closes what says nothing
const NAME = { name: "guri", version: "1" };
const ABOUT = "guri is where a person works with their agents. You act as that person: what you write is seen in their name, and says that it came through you.";
const CAN = { capabilities: { tools: {} }, instructions: ABOUT };
const FRESH = { ttlMs: 0, cacheScope: "private" };

const METHODS = {
  initialize: () => ({ protocolVersion: BEFORE, serverInfo: NAME, ...CAN }),
  ping: () => ({}),
  "server/discover": () => ({ supportedVersions: [NOW], ...CAN, ...FRESH }),
  "tools/list": () => ({ ...FRESH, tools: Object.entries(TOOLS).map(([name, { help, params, reads }]) => ({
    name, description: help, annotations: reads && { readOnlyHint: true }, // without it a client takes a tool as one that can destroy, and an agent that is asked can
    inputSchema: { type: "object", properties: Object.fromEntries(Object.entries(params).map(([one, description]) => [one.replace("?", ""), { type: "string", description }])), required: Object.keys(params).filter((one) => !one.endsWith("?")) },
  })) }),
};

/** What went wrong in guri is for the AI to read, and not an error of the protocol. */
async function use({ name, arguments: input = {} }, who) {
  try {
    const missing = Object.keys(TOOLS[name].params).find((one) => !one.endsWith("?") && !input[one]);
    if (missing) throw new Fatal(`"${missing}" is missing`);
    return { content: [{ type: "text", text: await TOOLS[name].run(input, who) }] };
  } catch ({ message }) { return { content: [{ type: "text", text: message }], isError: true }; }
}

/** An answer that can take minutes. When who asked goes away only the wait ends. */
function slowly(work) {
  const gone = new AbortController();
  const encoder = new TextEncoder();
  let beat;
  return new Response(new ReadableStream({
    start(to) {
      const say = (text) => to.enqueue(encoder.encode(text));
      say(": working\n\n");
      beat = setInterval(say, BEAT_MS, ": still here\n\n");
      void work(gone.signal).then((output) => {
        clearInterval(beat);
        if (gone.signal.aborted) return;
        say(`event: message\ndata: ${JSON.stringify(output)}\n\n`);
        to.close();
      });
    },
    cancel() {
      clearInterval(beat);
      gone.abort();
    },
  }), { headers: { "content-type": "text/event-stream", "x-accel-buffering": "no" } });
}

/** POST /mcp */
export function answer({ id, method, params = {} }, { call }) {
  const version = params._meta?.["io.modelcontextprotocol/protocolVersion"] ?? BEFORE;
  const done = (result) => ({ jsonrpc: "2.0", id, result: { resultType: "complete", ...result, _meta: { "io.modelcontextprotocol/serverInfo": NAME } } });
  const wrong = (code, message, status, data) => Response.json({ jsonrpc: "2.0", id, error: { code, message, data } }, { status });
  if (id === undefined) return new Response(null, { status: 202 });
  if (![NOW, BEFORE].includes(version)) return wrong(-32022, "Unsupported protocol version", 400, { supported: [NOW], requested: version });
  if (method === "tools/call") return Object.hasOwn(TOOLS, params.name) ? slowly(async (gone) => done(await use(params, { call, gone }))) : wrong(-32602, `there is no tool ${params.name}`, 400);
  return Object.hasOwn(METHODS, method) ? done(METHODS[method]()) : wrong(-32601, "Method not found", 404);
}

/** GET /mcp */
export const noStream = () => new Response(null, { status: 405, headers: { allow: "POST" } });
