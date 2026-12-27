/**
 * The loop of a turn: run the commands of the bot, one after another, until it answers. The gateway does the rest between two of them, the steps of
 * the model and the other tools, and saves all of it before it says what is next.
 *
 * It does not know where it runs, so it cannot use anything of guri or of Bun: work.js has the other end.
 * @param {(done?: { id: string, text: string, failed?: boolean }) => Promise<{ id: string, program: Command } | undefined>} ask the gateway what is next, with how the last one ended
 * @param {(program: Command) => Promise<import("./gateway.js").Ran>} run a command of the bot, here
 */
export async function loop(ask, run) {
  for (let next = await ask(); next; ) {
    const { id, program } = next;
    const done = await run(program).then((ran) => ({ text: textOf(ran, program) }), ({ message }) => ({ text: `Error: ${message}`, failed: true }));
    next = await ask({ id, ...done });
  }
}

/** @typedef {import("./gateway.js").Program & { hide: string[] }} Command `hide` has the secrets that must not be in what it prints */

/** What a bot reads of a command that ran. */
export function textOf({ output, code, stopped }, { maxChars, hide }) {
  const ending = stopped ? `[stopped after ${stopped} s]` : code ? `[ended with code ${code}]` : "";
  const clean = hide.reduce((rest, secret) => rest.replaceAll(secret, "[a secret]"), output); // the messages keep it, and the provider reads it
  const text = output.length === maxChars ? `[long output: this is only the end]\n${clean}` : clean;
  return [text.trimEnd(), ending].filter(Boolean).join("\n") || "(no output)";
}
