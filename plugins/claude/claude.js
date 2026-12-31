/**
 * Claude as a provider, whose models any bot can have, through its API and with the key of this guri. And the agent @claude, which is
 * Claude Code with the account that the person who asks connected: the token that `claude setup-token` gives them. It never uses the
 * login that this computer has: that would share the account of one person with the others. `Ask` in types.js says what each function gets and returns.
 */
import { Fatal, cut, indented } from "guri";

const API_URL = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2026-10-21";
const API_BETAS = "server-side-fallback-2026-07-01,thinking-binding-controls-2026-08-01";
const API_MODELS = { opus: "claude-opus-5-6", sonnet: "claude-sonnet-5-6", haiku: "claude-haiku-5-5", fable: "claude-fable-5-2" };

/** @type {import("guri").Ask} */
export async function askApi({ seconds, ...input }, { signal } = {}) {
  const { url, headers, body } = requestApi(input);
  const response = await fetch(url, {
    method: "POST",
    signal: AbortSignal.any([AbortSignal.timeout(seconds * 1_000), signal].filter(Boolean)),
    timeout: false, // Bun cuts at five minutes by default, and a long answer can take more
    headers, body,
  });
  return responseApi({ status: response.status, body: await response.text() });
}

/** The request of a step, which can also leave from the machine of an agent: it has the key in a header. */
export function requestApi({ key, model, system, messages, tools, effort, maxTokens }) {
  if (!key) throw new Fatal("the Claude API key is missing. Open the gateway again with --key, or with it in ANTHROPIC_API_KEY");
  return {
    url: API_URL,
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
  };
}

/** The step in what the API answered to requestApi(). */
export function responseApi({ status, body }) {
  let answer = {};
  try { answer = JSON.parse(body); } catch {}
  const { content, stop_reason: stop, error } = answer;
  const ok = status >= 200 && status < 300;
  if (ok && content) return { content, stop };

  if (status === 401) throw new Fatal("Claude rejected the key. Open the gateway again with --key to change it. On a server without a keychain, put another one in ANTHROPIC_API_KEY");
  const passing = error?.details?.error_code !== "enforced_spend_limit_reached" && (ok || status >= 500 || [408, 409, 429].includes(status));
  throw Object.assign(new (passing ? Error : Fatal)(`Claude answered ${status}: ${cut(error?.message ?? "something I do not understand", 300)}`), { crowded: passing && status === 429 });
}

/** The token in what a person pasted to connect their account. A terminal can cut it in lines. */
export function readAccount({ text }) {
  const token = text.replace(/\s+/g, "");
  if (!/^sk-ant-oat[\w-]{20,}$/.test(token)) throw new Fatal("that is not the token of claude setup-token. It starts with sk-ant-oat");
  return token;
}

const CODE_PROMPT = `You work from guri, a chat, and in each step you return text and calls. To use tools put them in calls: guri runs them and calls you again with the results. When you finish, leave calls empty and put the answer in text. These are the only tools, and the ones of Claude Code are not there:`;

/** The conversation as one message, because Claude Code only takes what a person writes. */
function toPrompt(messages) {
  const text = (value) => ({ type: "text", text: value });
  return messages.flatMap(({ role, content }) => (typeof content === "string" ? [text(content)] : content).flatMap((block) => {
    if (block.type === "image") return block;
    if (block.type === "text") return text(role === "assistant" ? `[you] ${indented(block.text)}` : block.text);
    if (block.type === "tool_use") return text(`[you used ${block.name}, ${block.id}] ${indented(JSON.stringify(block.input))}`);
    if (block.type === "tool_result") return text(`[result of ${block.tool_use_id}] ${indented(String(block.content))}`);
    return [];
  }));
}

function problemOf(text) {
  const problem = cut(text || "it did not answer", 300);
  if (/ 401 /.test(problem)) return Object.assign(new Fatal("Claude did not accept your account. Write to me again to connect it"), { badAccount: true });
  const [, limit] = /hit your ((?:.+? )?limit)/.exec(problem) ?? [];
  const resets = limit && resetsAt(problem); // without the hour, what Claude says is what there is to read
  return Object.assign(new Fatal(`Claude Code: ${problem}`), { crowded: / 429 /.test(problem) }, resets && { reached: `its ${limit}`, resets });
}

/** When a limit that "resets 1am (UTC)", or "resets Dec 29, 1:30pm (Europe/Madrid)", is over. */
export function resetsAt(text, now = Date.now()) {
  const [, month, day, hour, minute = 0, half, zone] = /resets (?:([A-Z][a-z]{2}) (\d{1,2}),? (?:at )?)?(\d{1,2})(?::(\d\d))?([ap]m) \(([^)]+)\)/.exec(text) ?? [];
  if (!zone) return undefined;
  try {
    const format = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });
    const clockThere = (at) => {
      const there = Object.fromEntries(format.formatToParts(at).map(({ type, value }) => [type, Number(value)]));
      return Date.UTC(there.year, there.month - 1, there.day, there.hour, there.minute);
    };
    const today = new Date(clockThere(now));
    const after = (later) => {
      const wall = Date.UTC(today.getUTCFullYear() + (month ? later : 0), month ? "JanFebMarAprMayJunJulAugSepOctNovDec".indexOf(month) / 3 : today.getUTCMonth(), month ? Number(day) : today.getUTCDate() + later, hour % 12 + (half === "pm" ? 12 : 0), Number(minute));
      return wall * 2 - clockThere(wall);
    };
    return after(0) > now ? after(0) : after(1);
  } catch {
    return undefined; // a zone that this computer does not know
  }
}

const inputOf = (messages) => `${JSON.stringify({ type: "user", message: { role: "user", content: toPrompt(messages) } })}\n`;

/** @type {import("guri").Ask} */
export async function askCode({ account, system, messages, tools, effort, seconds }, { call }) {
  const calls = { type: "array", items: { type: "object", properties: { name: { enum: tools.map(({ name }) => name) }, input: { type: "object" } }, required: ["name", "input"] } };
  const schema = { type: "object", properties: { text: { type: "string" }, calls }, required: ["text", "calls"] };
  const { output, errors } = await call("program/run", {
    command: [
      "claude", "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--json-schema", JSON.stringify(schema), "--effort", effort,
      "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence",
      "--append-system-prompt", `${system}\n\n${CODE_PROMPT}\n${JSON.stringify(tools)}`,
    ],
    input: inputOf(messages),
    env: { CLAUDE_CODE_OAUTH_TOKEN: account, DISABLE_AUTOUPDATER: "1" },
    maxChars: 1_000_000, // only the last line is read
    home: ["HOME", "CLAUDE_CONFIG_DIR"], // empty, so there is no login to find in the real one or in the keychain, or another key to use
    seconds,
  });

  const last = output.trim().split("\n").at(-1);
  const { is_error: failed, result, structured_output: step } = last.startsWith("{") ? JSON.parse(last) : {};
  if (failed || !step) throw problemOf(errors.trim() || result);
  const used = step.calls.map(({ name, input }) => ({ type: "tool_use", id: `call_${crypto.randomUUID().slice(0, 8)}`, name, input }));
  return { content: [...(step.text ? [{ type: "text", text: step.text }] : []), ...used], stop: used.length ? "tool_use" : "end_turn" };
}

const WHOLE_PROMPT = `You work from guri, a chat, with your own tools. To run a command use your own Bash. The person reads only the last text that you write.`;

/** A whole turn of Claude Code in the machine of the agent. @type {import("guri").Whole} */
export function runCode({ account, system, messages, effort, commandSeconds }) {
  return {
    program: {
      command: [
        "claude", "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--effort", effort,
        "--permission-mode", "bypassPermissions", "--tools", "Bash,Read,Edit,Write,WebFetch,WebSearch", // what asks, waits or opens agents is of guri
        "--strict-mcp-config", "--disable-slash-commands", "--setting-sources", "", "--no-session-persistence",
        "--append-system-prompt", `${system}\n\n${WHOLE_PROMPT}`,
      ],
      input: inputOf(messages),
      env: { CLAUDE_CODE_OAUTH_TOKEN: account, DISABLE_AUTOUPDATER: "1", BASH_DEFAULT_TIMEOUT_MS: String(commandSeconds * 1_000), BASH_MAX_TIMEOUT_MS: String(commandSeconds * 1_000), CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" }, // the last one stops what does not go to ANTHROPIC_BASE_URL
      hide: [account],
      only: ["assistant", "user", "result"],
      // Where the machine can, the program gets a substitute of the account, and this is what puts the real one in its requests.
      credential: { env: "CLAUDE_CODE_OAUTH_TOKEN", base: "ANTHROPIC_BASE_URL", upstream: "https://api.anthropic.com", header: "Authorization", format: "Bearer {}", paths: ["/v1/messages", "/v1/messages/**"] }, // nothing of the account of its owner
    },
  };
}

/** What a line of that program says. `said` is the text of the step so far, which the next line gets back. */
export function readCode({ line: { type, message, parent_tool_use_id: inner, is_error: failed, result }, said = [] }) {
  if (type === "result") {
    if (failed) throw problemOf(result);
    return { end: result ?? "" };
  }
  if (inner || !Array.isArray(message.content)) return { said }; // of an agent that it opened
  if (type === "user") {
    const results = message.content.filter((block) => block.type === "tool_result").map(({ tool_use_id: id, content, is_error }) => ({ id, failed: is_error, text: typeof content === "string" ? content : (content ?? []).map((block) => block.text ?? `[${block.type}]`).join("\n") }));
    return { said, results };
  }
  const texts = [...said, ...message.content.filter((block) => block.type === "text").map(({ text }) => ({ type: "text", text }))];
  const uses = message.content.filter((block) => block.type === "tool_use").map(({ id, name, input }) => ({ type: "tool_use", id, name, input }));
  return uses.length ? { said: [], blocks: [...texts, ...uses] } : { said: texts };
}
