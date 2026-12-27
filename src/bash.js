/**
 * What a command of a bot is for the host that runs it. textOf() in loop.js says what the bot reads of it.
 * @param {import("./guri.js").Guri} guri
 * @returns {Promise<import("./loop.js").Command>}
 */
export async function commandOf(guri, command, who) {
  const path = guri.channelPath(who.channel);
  const { env, secrets: hide } = await guri.call("bash/env", {}, who);
  return { command: ["/bin/bash", "-c", `exec 2>&1\n${command}`], env, seconds: guri.setting("bash_seconds", path), maxChars: guri.setting("bash_chars", path), hide };
}
