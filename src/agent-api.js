/** The API of the gateway as the program of a turn reaches it from its machine: the same paths, run by server.js as the bot of the turn. */
import { Fatal } from "./db.js";
import { answer } from "./server.js";

const MOST_CHARS = 1_000_000; // the answer goes into the machine as the input of a program, which a host limits

/** What a bot can use, however it asks: the one place that says it. */
export const botReaches = ({ path, by = "" }) => by.split(" ").includes("bot") && path !== "path/call";

/** Goes in the prompt of a turn that has the address. */
export const NOTE = `guri has an HTTP API, for all that you do in guri. In bash: curl -s -H "Authorization: Bearer $GURI_TOKEN" $GURI_URL/paths lists what you can ask and what each takes (?under=wiki for one part). A GET takes its input in the query, the others as a JSON body (-d). Where something names "call" or a tool that you do not have, it is here: GET /messages?channel= reads and ?q= looks for words in old messages; POST /messages {channel, text}; GET /channels; POST /channels {channel, goal, text} opens a chat; chat/done {result}, chat/failed {why}, chat/ask {questions} and chat/wait {until} are POST /chat/done and so on; clear, compact, quit, model and color are POST /agent/forget, /agent/compact, /session/quit, /agent/model and /agent/color; agent and profile are POST /agents and PATCH /agents/:name; config is GET /config.`;

export const refused = (status, error) => ({ status, body: JSON.stringify({ error }) });

/**
 * @param {import("./guri.js").Guri} guri
 * @param {{ method: string, path: string, body?: string }} asked by a program, which says nothing of who it is
 * @param {import("./guri.js").Who} who the one of the turn
 * @returns {Promise<{ status: number, body: string, after: Record<string, any> }>} `after` has what applies when the answer of the turn ends
 */
export async function request(guri, { method, path, body }, who) {
  const after = {};
  if (!String(path).startsWith("/")) return { ...refused(400, "the address has to begin with /"), after };
  if (body?.length > MOST_CHARS) return { ...refused(413, "that is too long"), after }; // the machine checks it too, and cannot be trusted to
  const bare = method === "GET" || method === "HEAD";
  const response = await answer(guri, new Request(`http://guri${path}`, { method, body: bare ? undefined : body }), (_, found) => {
    if (!botReaches(found) || found.path === "bash/run") throw new Fatal(`there is no ${found.path}`, 404);
    return {
      who,
      async run(input, asker) {
        const result = await found.run(input, asker);
        for (const name of ["start", "join", "quit", "end"]) if (result?.[name] !== undefined) after[name] = result[name];
        return result;
      },
    };
  });
  const text = guri.clean(await response.text());
  if (text.length > MOST_CHARS) return { ...refused(413, "the answer is too long: ask for less"), after };
  return { status: response.status, body: text, after };
}
