/**
 * Claude, in the two ways that a bot can use it: through its API, or through Claude Code, with the account that the
 * person who asks connected: the token that `claude setup-token` gives them. It never uses the login that this computer has: that would share the account of one person with the others. `Ask` in guri.js says what each function gets and returns.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Fatal, cut } from "guri";

const API_URL = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2026-10-21";
const API_BETAS = "server-side-fallback-2026-07-01,thinking-binding-controls-2026-08-01";
const API_MODELS = { opus: "claude-opus-5-6", sonnet: "claude-sonnet-5-6", haiku: "claude-haiku-5-5", fable: "claude-fable-5-2" };

/** What the gateway has to ask for and keep in the keychain. */
export const key = { name: "anthropic-api-key", title: "Claude API key", url: "https://platform.claude.com/settings/keys" };

/** @type {import("guri").Ask} */
export async function askApi({ key, model, system, messages, tools, effort, maxTokens, seconds }) {
  if (!key) throw new Fatal("the Claude API key is missing. Open the gateway again with --key");
  const response = await fetch(API_URL, {
    method: "POST",
    signal: AbortSignal.timeout(seconds * 1_000),
    timeout: false, // Bun cuts at five minutes by default, and a long answer can take more
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": API_VERSION, "anthropic-beta": API_BETAS },
    body: JSON.stringify({
      model: API_MODELS[model],
      max_tokens: maxTokens,
      // If the history did change, lose the thinking instead of failing the request.
      thinking: { type: "adaptive", block_binding: { prefix_mismatch_behavior: "drop_block" } },
      output_config: { effort },
      cache_control: { type: "ephemeral" },
      fallbacks: model === "haiku" ? undefined : "default", // the API has no replacement model for haiku when it refuses
      system, messages, tools,
    }),
  });
  const { content, stop_reason: stop, error } = await response.json().catch(() => ({}));
  if (response.ok && content) return { content, stop };

  if (response.status === 401) throw new Fatal("Claude rejected the key. Open the gateway again with --key to change it");
  const passing = error?.details?.error_code !== "enforced_spend_limit_reached" && (response.ok || response.status >= 500 || [408, 409, 429].includes(response.status));
  throw new (passing ? Error : Fatal)(`Claude answered ${response.status}: ${cut(error?.message ?? "something I do not understand", 300)}`);
}

/** The bot to add the first time. */
export const agent = { name: "claude", model: "claude-code", color: "#d97757" };

/** The token in what a person pasted to connect their account. A terminal can cut it in lines. */
export function readAccount(text) {
  const token = text.replace(/\s+/g, "");
  if (!/^sk-ant-oat[\w-]{20,}$/.test(token)) throw new Fatal("that is not the token of claude setup-token. It starts with sk-ant-oat");
  return token;
}

const CODE_PROMPT = `Trabajás desde guri, un chat, y en cada paso devolvés text y calls. Para usar herramientas ponelas en calls: guri las corre y te vuelve a llamar con los resultados. Cuando termines, dejá calls vacío y poné la respuesta en text. Las únicas herramientas son estas, y las de Claude Code no están:`;

/** The conversation as one message, because Claude Code only takes what a person writes. */
function toPrompt(messages) {
  const text = (value) => ({ type: "text", text: value });
  return messages.flatMap(({ role, content }) => (typeof content === "string" ? [text(content)] : content).flatMap((block) => {
    if (block.type === "image") return block;
    if (block.type === "text") return text(role === "assistant" ? `[vos] ${block.text}` : block.text);
    if (block.type === "tool_use") return text(`[vos usaste ${block.name}, ${block.id}] ${JSON.stringify(block.input)}`);
    if (block.type === "tool_result") return text(`[resultado de ${block.tool_use_id}] ${block.content}`);
    return [];
  }));
}

/** @type {import("guri").Ask} */
export async function askCode({ account, system, messages, tools, effort, seconds }) {
  if (!Bun.which("claude")) throw new Fatal("Claude Code is not installed where the gateway runs");
  const calls = { type: "array", items: { type: "object", properties: { name: { enum: tools.map(({ name }) => name) }, input: { type: "object" } }, required: ["name", "input"] } };
  const schema = { type: "object", properties: { text: { type: "string" }, calls }, required: ["text", "calls"] };
  const { USER, TMPDIR, LANG, PATH } = process.env; // and nothing else: with a key around it would use it
  const home = mkdtempSync(join(tmpdir(), "guri-claude-")); // an empty one, so there is no login to find in the real one or in the keychain
  const proc = Bun.spawn([
    "claude", "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--json-schema", JSON.stringify(schema), "--effort", effort,
    "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence",
    "--append-system-prompt", `${system}\n\n${CODE_PROMPT}\n${JSON.stringify(tools)}`,
  ], {
    cwd: home, env: { HOME: home, CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_OAUTH_TOKEN: account, USER, TMPDIR, LANG, PATH }, stdout: "pipe", stderr: "pipe", timeout: seconds * 1_000,
    stdin: new Blob([JSON.stringify({ type: "user", message: { role: "user", content: toPrompt(messages) } }), "\n"]),
  });
  const [output, errors] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  await proc.exited;
  rmSync(home, { recursive: true, force: true });

  const last = output.trim().split("\n").at(-1);
  const { is_error: failed, result, structured_output: step } = last.startsWith("{") ? JSON.parse(last) : {};
  if (failed || !step) {
    const problem = cut(errors.trim() || result || "it did not answer", 300);
    if (/ 401 /.test(problem)) throw Object.assign(new Fatal("Claude did not accept your account. Write to me again to connect it"), { badAccount: true });
    throw new Fatal(`Claude Code: ${problem}`);
  }
  const used = step.calls.map(({ name, input }) => ({ type: "tool_use", id: `call_${crypto.randomUUID().slice(0, 8)}`, name, input }));
  return { content: [...(step.text ? [{ type: "text", text: step.text }] : []), ...used], stop: used.length ? "tool_use" : "end_turn" };
}
