/** The gateway that a screen opens for itself, with `--gateway`, where nobody has a terminal to leave one open in. */
import { join } from "node:path";
import { connect } from "./client.js";
import { Fatal } from "./db.js";
import { SOCKET } from "./server.js";

/**
 * Opens the one of a folder, unless it is open already. It closes with this process.
 * @param {string} dir
 * @param {string[]} [guri] the command that is guri
 * @returns {Promise<string | undefined>} the code for who comes first, if it has no owner yet
 */
export async function openOwn(dir, guri = [process.execPath, ...(typeof FILES === "undefined" ? [join(import.meta.dir, "main.js")] : [])]) {
  if (await connect({ unix: join(dir, SOCKET) }).call("GET /health").then(() => true, () => false)) return undefined;
  const gateway = Bun.spawn([...guri, "gateway", "--dir", dir], { stdin: "ignore", stdout: "pipe", stderr: "inherit" });
  process.on("exit", () => gateway.kill());
  const { promise, resolve, reject } = Promise.withResolvers();
  void (async () => {
    const decoder = new TextDecoder();
    let said = "";
    // To the end, or what it says later would have nowhere to go.
    for await (const chunk of gateway.stdout) {
      said += decoder.decode(chunk, { stream: true });
      if (said.includes("The gateway is running")) resolve(/(?:#invite=|the code )([\w-]{43})/.exec(said)?.[1]);
    }
    reject(new Fatal("the gateway could not open"));
  })();
  return promise;
}
