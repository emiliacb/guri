/**
 * What a command of a bot is for the host that runs it. textOf() in loop.js says what the bot reads of it.
 * @param {import("./guri.js").Guri} guri
 * @returns {Promise<import("./loop.js").Command>}
 */
export async function commandOf(guri, command, who) {
  const path = guri.channelPath(who.channel);
  const { env, secrets: hide } = await guri.call("bash/env", {}, who);
  // Not as an argument, which `ps` shows to everybody in the machine.
  return { command: ["/bin/bash", "-c", 'exec 2>&1\neval "unset GURI_COMMAND\n$GURI_COMMAND"'], env: { ...env, GURI_COMMAND: command }, seconds: guri.setting("bash_seconds", path), maxChars: guri.setting("bash_chars", path), hide };
}
