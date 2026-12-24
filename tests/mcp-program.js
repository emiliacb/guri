/**
 * A fake MCP server that is a program, with nothing of the SDK. Its first argument is how it behaves, and the second one a file where it
 * writes its number and the one of each child. It speaks the protocol from before 2026, unless it is `new`.
 */
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const [, , how = "good", file] = process.argv;
const write = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const isNew = how === "new";
const text = (value) => ({ resultType: isNew ? "complete" : undefined, content: [{ type: "text", text: value }] });
const CACHED = { resultType: "complete", ttlMs: 60_000, cacheScope: "private" };
const tool = (name, description, properties = {}) => ({ name, description, inputSchema: { type: "object", properties } });
const many = Array.from({ length: 200 }, (_, i) => tool(`tool_${i}`, `Does the thing ${i}. ${"More words. ".repeat(40)}`));

if (file) appendFileSync(file, `${process.pid}\n`);
if (how === "deaf") for (const signal of ["SIGTERM", "SIGHUP"]) process.on(signal, () => {});
if (how === "parent") appendFileSync(file, `${Bun.spawn(["sleep", "600"], { stdio: ["ignore", "inherit", "inherit"] }).pid}\n`);
if (how === "broken") {
  console.error("there is no database");
  process.exit(3);
}
if (how === "noisy") process.stdout.write("hello, I am starting\n{\"what\": 1}\n");

const TOTAL = { type: "object", properties: { total: { type: "number" } }, required: ["total"] };
const TOOLS = {
  echo: ({ said }) => text(`you said ${said}`),
  env: () => text(JSON.stringify(process.env)),
  fail: () => ({ ...text("no such city"), isError: true }),
  big: () => text("x".repeat(100_000)),
  flood: () => text("x".repeat(11 * 1024 * 1024)),
  mixed: () => ({ content: [{ type: "text", text: "a cat" }, { type: "image", mimeType: "image/png", data: "AAAA" }, { type: "resource", resource: { uri: "file:///a", text: "inside" } }] }),
  numbers: () => ({ ...(isNew && CACHED), content: [], structuredContent: { total: 3 } }),
  hang: () => undefined,
  die: () => {
    console.error("out of memory");
    process.exit(1);
  },
};
const METHODS = {
  initialize: ({ protocolVersion }) => ({ protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fake", version: "1" } }),
  "tools/list": () => ({ ...(isNew && CACHED), tools: how === "many" ? many : Object.keys(TOOLS).map((name) => ({ ...tool(name, `It is for ${name}`, name === "echo" ? { said: { type: "string" } } : {}), ...(name === "numbers" && { outputSchema: TOTAL }) })) }),
  "tools/call": ({ name, arguments: input }) => TOOLS[name](input),
};
if (isNew) {
  delete METHODS.initialize;
  METHODS["server/discover"] = () => ({ ...CACHED, supportedVersions: ["2026-07-28"], capabilities: { tools: {} } });
}

createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined || how === "silent") return;
  if (method === "server/discover" && how === "shy") return;
  if (method === "server/discover" && how === "strict") process.exit(1);
  if (!METHODS[method]) return write({ id, error: { code: -32601, message: "Method not found" } });
  const result = METHODS[method](params);
  if (result) write({ id, result });
}).on("close", () => { if (how !== "deaf") process.exit(0); });
if (how === "deaf") setInterval(() => {}, 1_000);
