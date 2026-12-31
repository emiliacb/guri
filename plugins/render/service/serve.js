/**
 * What answers in the service. Its address is public, so only who has the token gets anything, and the service has just the hash of it.
 * POST /run/<number> runs a program in the computer of an agent. It writes spaces while it runs, so nothing on the way cuts a connection that is silent, and one JSON at the end.
 * DELETE /run/<number> stops it.
 */
import { spawn } from "node:child_process";
import { createHash, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

const BEAT_MS = 15_000;
const MOST_CHARS = 10_000_000;
const KILLED = 137;
/** What a program needs before it: what it writes is only for its user, and if there is no memory left it ends, not the server. */
const FIRST = ["/bin/sh", "-c", 'umask 077; echo 1000 2>/dev/null > /proc/self/oom_score_adj; exec "$@"', "sh"];

/**
 * @param {{ hash: string, enter: (id: string) => Promise<{ uid?: number, home: string, env: Record<string, string>, under: { command: string[], env: Record<string, string> } }> }} options
 * `enter` opens the computer of an agent, and `under` is how nono runs there. It throws if nothing can be kept apart, with `passing` if it can be tried again
 */
export function serve({ hash, enter }) {
  const running = new Map(); // what stops each one
  const isGateway = ({ headers }) => timingSafeEqual(createHash("sha256").update(headers.authorization ?? "").digest(), Buffer.from(hash, "hex"));

  async function run(number, response, { id, command, env, input, seconds, maxChars, own }) {
    let place;
    try { place = await enter(id); } catch ({ message, passing }) { return { refused: message, passing }; }
    if (response.destroyed) return {};
    const { uid, home, under } = place;
    const [name, ...args] = [...FIRST, ...(own ? [] : under.command), ...command];
    // The home of nono is not the one of the agent: `under` changes it back for the command.
    const given = own ? { ...place.env, ...env } : { ...under.env, ...env, HOME: under.env.HOME, XDG_CONFIG_HOME: under.env.XDG_CONFIG_HOME };
    return new Promise((done) => {
      const ran = { output: "", errors: "" };
      const program = spawn(name, args, { uid, gid: uid, cwd: home, env: given, stdio: "pipe", detached: true });
      const end = (how) => {
        clearTimeout(late);
        running.delete(number);
        done({ ...ran, ...how });
      };
      const kill = (how) => {
        try { process.kill(-program.pid, "SIGKILL"); } catch {} // it can have ended
        end(how);
      };
      const late = setTimeout(() => kill({ stopped: seconds }), seconds * 1_000);
      running.set(number, () => kill({ code: KILLED }));
      program.stdin.on("error", () => {}).end(input);
      for (const [from, to] of [["stdout", "output"], ["stderr", "errors"]]) program[from].setEncoding("utf8").on("data", (text) => { ran[to] = (ran[to] + text).slice(-(maxChars ?? MOST_CHARS)); });
      program.on("error", ({ message }) => end({ code: 127, errors: message })).on("close", (code) => end({ code: code ?? KILLED }));
    });
  }

  return createServer(async (request, response) => {
    const reply = (status, body) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    try {
      if (!isGateway(request)) return void reply(request.url === "/" ? 200 : 404, {}); // Render looks at / to know if it is on
      const [, what, number] = request.url.split("/");
      if (request.method === "GET") return void reply(200, { guri: true });
      if (request.method === "DELETE") {
        running.get(number)?.();
        return void reply(200, {});
      }
      if (what !== "run") return void reply(404, {});
      const parts = [];
      for await (const part of request) parts.push(part);
      const program = JSON.parse(Buffer.concat(parts).toString());
      response.writeHead(200, { "content-type": "application/json", "cache-control": "no-transform" }).write(" ");
      const beat = setInterval(() => response.write(" "), BEAT_MS);
      response.on("close", () => {
        clearInterval(beat);
        running.get(number)?.();
      });
      response.end(JSON.stringify(await run(number, response, program)));
    } catch { response.destroy(); } // who asks finds an answer without its end
  });
}
