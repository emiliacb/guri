/** The gateway that the app to download opens for itself, with `--gateway`: nobody has a terminal there to leave one open in. */
import { join } from "node:path";
import { connect } from "./client.js";
import { Fatal } from "./db.js";
import { SOCKET } from "./server.js";

/**
 * Opens the one of a folder, unless it is open already. It closes with this process.
 * @param {string} dir
 * @returns {Promise<string | undefined>} the code for who comes first, if it has no owner yet
 */
export async function openOwn(dir) {
  if (await connect({ unix: join(dir, SOCKET) }).call("GET /health").then(() => true, () => false)) return undefined;
  const gateway = Bun.spawn([process.execPath, ...(typeof FILES === "undefined" ? [join(import.meta.dir, "main.js")] : []), "gateway", "--dir", dir], { stdin: "ignore", stdout: "pipe", stderr: "inherit" });
  process.on("exit", () => gateway.kill());
  const { promise, resolve, reject } = Promise.withResolvers();
  void (async () => {
    const decoder = new TextDecoder();
    let said = "";
    let isOpen = false;
    // To the end, or what it says later would have nowhere to go.
    for await (const chunk of gateway.stdout) {
      if (isOpen) continue;
      said += decoder.decode(chunk, { stream: true });
      isOpen = said.includes("The gateway is running");
      if (isOpen) resolve(/(?:#invite=|the code )([\w-]{43})/.exec(said)?.[1]);
    }
    reject(new Fatal("the gateway could not open"));
  })();
  return promise;
}
