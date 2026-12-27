/** The requests to the API of boat.dev: https://docs.boat.dev/openapi/boat-v1.yaml */
import { Fatal, cut } from "guri";

/** What "plugins.boat" can change in config.json. */
const SETTINGS = { url: "https://boat.dev/api/v1", type: "small", idle_seconds: 1_800 };
const REQUEST_MS = 60_000;
const LATE_MS = 1_000; // what the news of the start of a command can take
const PASSING = ["machine_not_running", "sandbox_not_ready", "sandbox_stopping", "sandbox_resuming"]; // nothing was done, and it can be once the machine is there

export const SPARE_SECONDS = 10;
export const KILLED = 137; // how a program ends when it is stopped by force
export const DASHBOARD = "https://boat.dev/dashboard";
/** What a person is told of the errors of boat that they can do something about, by their code. */
export const REASONS = {
  billing_required: `there is no money left in Boat. Whoever has the account has to add some at ${DASHBOARD}`,
  trial_compute_limit_reached: `the trial of Boat ended. Whoever has the account has to choose a plan at ${DASHBOARD}`,
  limit_reached: "too many computers are on at the same time for the plan of Boat",
  rate_limited: "the starts of the plan of Boat are used up for now",
  kept: "the last starts of the day in Boat are only for what a person just wrote",
};

export const settingsOf = ({ settings }) => ({ ...SETTINGS, ...settings });

/** @returns {Error} with `passing` if nothing was done and it can be sent again, after `wait` milliseconds */
function problem({ status, code, message, retryable, after }) {
  if (status === 401) return new Fatal("Boat rejected the API key. Open the gateway again with --key to change it");
  const passing = Boolean(retryable) || (status === 429 && code !== "trial_compute_limit_reached") || PASSING.includes(code); // 429: too many machines, or too many starts for the plan
  const text = `Boat: ${cut(String(message ?? "something I do not understand"), 300)} (${code ?? status})`;
  return Object.assign(new (passing || status >= 500 ? Error : Fatal)(text), { status, code, passing, reason: REASONS[code], wait: after ? after * 1_000 : undefined });
}

/** @returns {Promise<Response>} one that is not an error */
export async function send(who, method, path, body, { headers = {}, ms = REQUEST_MS } = {}) {
  if (!who.key) throw new Fatal("the Boat API key is missing. Open the gateway again with --key, or with it in BOAT_API_KEY");
  const response = await fetch(settingsOf(who).url + path, {
    method,
    redirect: "error", // the key is only for boat
    timeout: false, // Bun cuts at five minutes by default
    signal: AbortSignal.any([AbortSignal.timeout(ms)]), // with the one of timeout() alone, Bun can leave the answer without an end
    headers: { authorization: `Bearer ${who.key}`, "content-type": "application/json", ...headers },
    body: body && JSON.stringify(body),
  }).catch((error) => { throw Object.assign(new Error(`Boat does not answer: ${error.message}`), { lost: true, reason: "Boat does not answer" }); });
  if (response.ok) return response;

  const { error = {} } = await response.json().catch(() => ({}));
  throw problem({ status: response.status, code: error.code, message: error.message, retryable: error.details?.retryable, after: Number(response.headers.get("retry-after")) });
}

export const ask = async (...request) => (await send(...request)).json();

/** What boat says while something runs, which comes in lines. */
export async function* linesOf(response) {
  let rest = "";
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop();
    for (const line of lines.filter(Boolean)) yield JSON.parse(line);
  }
}

/** Runs a command in a machine and waits for it. */
export async function execute(who, id, { command, env, input, seconds, maxChars = Infinity }) {
  const body = { command, env, stdin: input, timeoutSeconds: seconds + SPARE_SECONDS, stream: true };
  const response = await send(who, "POST", `/sandboxes/${id}/commands`, body, { ms: (seconds + SPARE_SECONDS) * 1_000 + 2 * REQUEST_MS });
  const ran = { output: "", errors: "" };
  let began = Date.now();

  for await (const { type, data, exitCode, error, message, retryable } of linesOf(response)) {
    if (type === "started") began = Date.now();
    if (type === "stdout") ran.output = (ran.output + data).slice(-maxChars);
    if (type === "stderr") ran.errors = (ran.errors + data).slice(-maxChars);
    if (type === "error") throw problem({ code: error, message, retryable });
    if (type === "exit") return (exitCode ?? KILLED) === KILLED && Date.now() - began >= seconds * 1_000 - LATE_MS ? { ...ran, stopped: seconds } : { ...ran, code: exitCode ?? KILLED };
  }
  throw new Error("Boat cut the connection before the command ended. It may have been done: check it before you do it again");
}

/** Ends a program with its children, by the `mark` in its arguments. Boat goes on with a command that nobody listens to, and its API only stops the ones that it runs in the background. */
export async function kill(who, id, mark) {
  const groups = `ps -ewwo pgid=,args= | awk '/^ *[0-9]+ \\/bin\\/bash -c "[$]@".* ${mark} / { print $1 }'`;
  await execute(who, id, { command: `for group in $(${groups}); do kill -KILL -- "-$group"; done`, seconds: SPARE_SECONDS });
}
