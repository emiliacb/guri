/** The commands of the bots: what the tool bash runs, and what the bot reads of it. */

/**
 * @param {import("./guri.js").Guri} guri
 * @returns {Promise<{ program: import("./gateway.js").Program, said: (ran: import("./gateway.js").Ran) => string }>} what a host has to run, and what the bot reads of it, without the secrets
 */
export async function commandOf(guri, command, who) {
  const path = guri.channelPath(who.channel);
  const maxChars = guri.setting("bash_chars", path);
  const { env, secrets } = await guri.call("bash/env", {}, who);
  return {
    program: { command: ["/bin/bash", "-c", `exec 2>&1\n${command}`], env, seconds: guri.setting("bash_seconds", path), maxChars },
    said({ output, code, stopped }) {
      const ending = stopped ? `[stopped after ${stopped} s]` : code ? `[ended with code ${code}]` : "";
      const clean = secrets.reduce((rest, secret) => rest.replaceAll(secret, "[a secret]"), output); // the messages keep it, and the provider reads it
      const text = output.length === maxChars ? `[long output: this is only the end]\n${clean}` : clean;
      return [text.trimEnd(), ending].filter(Boolean).join("\n") || "(no output)";
    },
  };
}
